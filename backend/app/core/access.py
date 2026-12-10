"""Family and member authorization shared by resource handlers."""
from uuid import UUID

from sqlalchemy import and_, insert, or_, select

from app.core.security import ApiError, utc_now
from app.models.family import SCOPES, audit_logs, families, family_members, grants, member_roles


def active_memberships():
    return and_(family_members.c.removed_at.is_(None), family_members.c.accepted_at.is_not(None),
                family_members.c.user_id.is_not(None))


def audit(db, request, actor, family_id, member_id, action, resource_type, resource_id=None):
    db.execute(insert(audit_logs).values(
        family_id=family_id, member_id=member_id, actor_user_id=actor.id,
        action=action, resource_type=resource_type, resource_id=resource_id or member_id or family_id,
        outcome="allowed", request_id=UUID(request.state.request_id),
    ))


def require_normal_user(actor):
    if actor.is_demo_admin:
        raise ApiError(20002)


def lock_family(db, family_id, *, write=False):
    query = select(families).where(families.c.id == family_id)
    family = db.execute(query.with_for_update(read=not write, key_share=write)).first()
    if family is None:
        raise ApiError(20002)
    return family


def require_family_access(db, actor, family_id, *, manage=False, write=False):
    require_normal_user(actor)
    membership = (select(family_members.c.id).where(family_members.c.family_id == family_id,
                                                   family_members.c.user_id == actor.id, active_memberships()))
    if db.scalar(membership) is None:
        raise ApiError(20002)
    family = lock_family(db, family_id, write=manage or write)
    # Verify again after a concurrent member change or demo reset has committed.
    if (manage and family.created_by != actor.id) or db.scalar(membership) is None:
        raise ApiError(20002)
    return family


def active_grant_conditions(now):
    return and_(grants.c.revoked_at.is_(None), or_(grants.c.expires_at.is_(None), grants.c.expires_at > now))


def own_grants(db, actor, member_id):
    return db.execute(select(grants).where(grants.c.grantee_user_id == actor.id,
                                            grants.c.member_id == member_id)
                      .order_by(grants.c.created_at.desc(), grants.c.id.desc()).with_for_update(read=True)).all()


def require_member_access(db, actor, member_id, scope, *, family_id=None, write=False, allow_missing_scope=False):
    """Check consent and read in the same transaction under the family row lock."""
    require_normal_user(actor)
    if scope not in {*SCOPES, "profile", "roster", "manage", "accept"}:
        raise ValueError("Unknown member scope")
    query = (select(family_members, member_roles.c.role)
             .join(member_roles, member_roles.c.member_id == family_members.c.id)
             .where(family_members.c.id == member_id, family_members.c.removed_at.is_(None)))
    if family_id is not None:
        query = query.where(family_members.c.family_id == family_id)
    if scope == "manage":
        require_family_access(db, actor, family_id, manage=True)
    elif scope == "accept":
        query = query.where(family_members.c.user_id == actor.id)
    elif scope != "roster":
        query = query.where(active_memberships())
    initial = db.execute(query).first()
    if initial is None:
        raise ApiError(20002)
    if scope == "accept":
        lock_family(db, initial.family_id, write=True)
    elif scope != "manage":
        if scope == "profile" and initial.user_id != actor.id:
            raise ApiError(20002)
        require_family_access(db, actor, initial.family_id, write=write)
    member = db.execute(query).first()
    if member is None:
        raise ApiError(20002)
    if scope in {"manage", "accept"}:
        return member
    if member.user_id == actor.id and member.accepted_at is not None:
        return member
    if scope == "profile":
        raise ApiError(20002)
    if scope == "roster":
        if member.user_id is not None and member.accepted_at is None:
            raise ApiError(20002)
        return member
    caregiver = db.scalar(select(member_roles.c.role).join(family_members)
                          .where(family_members.c.family_id == member.family_id, family_members.c.user_id == actor.id,
                                 active_memberships()).with_for_update(read=True, of=member_roles))
    if caregiver == "caregiver" and not write:
        records = db.execute(select(grants.c.id).where(
            grants.c.member_id == member.id, grants.c.grantee_user_id == actor.id, grants.c.scopes.any(scope),
            active_grant_conditions(utc_now()),
        ).with_for_update(read=True)).first()
        if records is not None:
            return member
    if allow_missing_scope:
        return None
    raise ApiError(20002)

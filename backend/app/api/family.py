from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Query, Request
from fastapi.encoders import jsonable_encoder
from sqlalchemy import delete, insert, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.api.family_schemas import (
    FamilyCreate, GrantCreate, Login, MemberCreate, MemberPatch, MetricType, ProfilePatch, ProfileWrite, Refresh,
)
from app.api.health_queries import (
    dashboard, follow_up_query, medication_query, metric_query, ordered_rows, page_data,
    official_report, report_query,
)
from app.core.access import (
    active_grant_conditions, active_memberships, audit, own_grants, require_family_access,
    require_member_access, require_normal_user,
)
from app.core.response import ok
from app.core.security import ApiError, Actor, DB, find_user, issue_tokens, password_matches, rate_limit, read_token, signing_key, utc_now
from app.medication.service import hold_changed_allergies
from app.models.family import (
    SCOPES, audit_logs, families, family_members, follow_ups, grants, health_profiles, medication_orders,
    member_roles, metrics, refresh_sessions, reports, users,
)

router = APIRouter()
Page = Annotated[int, Query(ge=1)]
PageSize = Annotated[int, Query(ge=1, le=100)]


def response(db, request, data):
    payload = ok(request, jsonable_encoder(data))
    db.commit()
    return payload


@router.post('/auth/login', operation_id='login')
def login(body: Login, request: Request, db: DB):
    settings = request.app.state.settings
    signing_key(settings)
    rate_limit(request, 'login', 20)
    user = db.execute(select(users).where(users.c.username == body.username).with_for_update(read=True)).first()
    if not password_matches(user, body.password) or not user.is_active:
        raise ApiError(20003)
    if user.is_demo and not (settings.demo_enabled and settings.app_env in {'development', 'test'}):
        raise ApiError(20003)
    return response(db, request, issue_tokens(db, settings, user))


@router.post('/auth/refresh', operation_id='refresh_session')
def refresh_session(body: Refresh, request: Request, db: DB):
    settings = request.app.state.settings
    rate_limit(request, 'refresh', 60)
    claims = read_token(settings, body.refresh_token, 'refresh', 20004)
    user = find_user(db, claims, 20004)
    if user.is_demo and not (settings.demo_enabled and settings.app_env in {'development', 'test'}):
        raise ApiError(20004)
    consumed = db.scalar(delete(refresh_sessions).where(refresh_sessions.c.id == claims['jti'],
                                                        refresh_sessions.c.user_id == user.id,
                                                        refresh_sessions.c.expires_at > utc_now())
                         .returning(refresh_sessions.c.id))
    if consumed is None:
        raise ApiError(20004)
    return response(db, request, issue_tokens(db, settings, user))


def family_query():
    family = families.c
    return select(family.id.label('family_id'), family.name, family.created_by, family.created_at)


@router.get('/me', operation_id='get_me')
def get_me(request: Request, db: DB, actor: Actor):
    if actor.is_demo_admin:
        roles = ['demo_admin']
    else:
        roles = ['self']
        caregiver = db.scalar(select(member_roles.c.role).join(family_members)
                              .where(family_members.c.user_id == actor.id, active_memberships(), member_roles.c.role == 'caregiver')
                              .limit(1))
        if caregiver:
            roles.append(caregiver)
    return response(db, request, {'user_id': actor.id, 'username': actor.username, 'display_name': actor.display_name,
                                  'roles': roles})


@router.get('/families', operation_id='list_families')
def list_families(request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    require_normal_user(actor)
    query = (family_query().join(family_members).where(family_members.c.user_id == actor.id, active_memberships())
             .order_by(families.c.created_at, families.c.id))
    return response(db, request, page_data(db, query, page, page_size))


@router.post('/families', operation_id='create_family', status_code=201)
def create_family(body: FamilyCreate, request: Request, db: DB, actor: Actor):
    require_normal_user(actor)
    family_id, member_id = uuid4(), uuid4()
    db.execute(insert(families).values(id=family_id, name=body.name, created_by=actor.id, is_demo=actor.is_demo))
    db.execute(insert(family_members).values(id=member_id, family_id=family_id, user_id=actor.id,
                                            name=actor.display_name, family_role='本人', accepted_at=utc_now()))
    db.execute(insert(member_roles).values(member_id=member_id, role='self'))
    audit(db, request, actor, family_id, member_id, 'create', 'family', family_id)
    return response(db, request, dict(db.execute(family_query().where(families.c.id == family_id)).mappings().one()))


@router.get('/families/{family_id}', operation_id='get_family')
def get_family(family_id: UUID, request: Request, db: DB, actor: Actor):
    row = require_family_access(db, actor, family_id)
    return response(db, request, {'family_id': row.id, 'name': row.name, 'created_at': row.created_at,
                                  'created_by': row.created_by})


def roster_query(family_id, actor_id, show_pending):
    query = (select(family_members, member_roles.c.role).join(member_roles)
             .where(family_members.c.family_id == family_id, family_members.c.removed_at.is_(None)))
    if not show_pending:
        query = query.where(or_(family_members.c.accepted_at.is_not(None), family_members.c.user_id.is_(None),
                                family_members.c.user_id == actor_id))
    return query.order_by(family_members.c.created_at, family_members.c.id)


def roster_member(row):
    status = 'active' if row['accepted_at'] is not None else ('pending' if row['user_id'] else 'unlinked')
    return {'member_id': row['id'], 'family_id': row['family_id'], 'name': row['name'], 'family_role': row['family_role'],
            'created_at': row['created_at'], 'birth_date': None, 'history_labels': [], 'access_role': row['role'],
            'user_id': row['user_id'], 'membership_status': status}


def member_view(db, member_id):
    row = db.execute(select(family_members, member_roles.c.role).join(member_roles)
                     .where(family_members.c.id == member_id)).mappings().one()
    return roster_member(row)


@router.get('/families/{family_id}/members', operation_id='list_members')
def list_members(family_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    family = require_family_access(db, actor, family_id)
    results = page_data(db, roster_query(family_id, actor.id, family.created_by == actor.id), page, page_size)
    results['items'] = [roster_member(row) for row in results['items']]
    return response(db, request, results)


@router.post('/families/{family_id}/members', operation_id='create_member', status_code=201)
def create_member(family_id: UUID, body: MemberCreate, request: Request, db: DB, actor: Actor):
    family = require_family_access(db, actor, family_id, manage=True)
    if body.user_id is not None:
        eligible = db.scalar(select(users.c.id).where(users.c.id == body.user_id, users.c.is_active.is_(True),
                                                       users.c.is_demo_admin.is_(False), users.c.is_demo == family.is_demo))
        if eligible is None:
            raise ApiError(20002)
    member_id = db.scalar(pg_insert(family_members).values(family_id=family_id, user_id=body.user_id,
                                                          name=body.name, family_role=body.family_role)
                          .on_conflict_do_nothing(constraint='uq_family_members_family_user').returning(family_members.c.id))
    if member_id is None:
        raise ApiError(10009)
    db.execute(insert(member_roles).values(member_id=member_id, role=body.access_role))
    audit(db, request, actor, family_id, member_id, 'create', 'member')
    return response(db, request, member_view(db, member_id))


@router.patch('/families/{family_id}/members', operation_id='update_member')
def update_member(family_id: UUID, body: MemberPatch, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, body.member_id, 'manage', family_id=family_id, write=True)
    fields = body.model_dump(exclude_unset=True, exclude={'member_id', 'access_role'})
    if body.access_role:
        if body.access_role == 'caregiver' and member.user_id is None:
            raise ApiError(10009)
        db.execute(update(member_roles).where(member_roles.c.member_id == member.id).values(role=body.access_role))
        if member.role == 'caregiver' and body.access_role == 'self':
            invalidate_received_grants(db, request, actor, member)
    if fields:
        db.execute(update(family_members).where(family_members.c.id == member.id).values(**fields))
    audit(db, request, actor, family_id, member.id, 'update', 'member')
    return response(db, request, member_view(db, member.id))


def invalidate_received_grants(db, request, actor, member):
    source_members = select(family_members.c.id).where(family_members.c.family_id == member.family_id)
    changed = db.execute(update(grants).where(grants.c.grantee_user_id == member.user_id,
                                             grants.c.member_id.in_(source_members), grants.c.revoked_at.is_(None))
                         .values(revoked_at=utc_now()).returning(grants.c.id, grants.c.member_id))
    for grant_id, subject_id in changed:
        audit(db, request, actor, member.family_id, subject_id, 'revoke', 'grant', grant_id)


@router.delete('/families/{family_id}/members/{member_id}', operation_id='remove_member')
def remove_member(family_id: UUID, member_id: UUID, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'manage', family_id=family_id, write=True)
    if member.user_id == actor.id:
        raise ApiError(20002)
    db.execute(update(family_members).where(family_members.c.id == member.id).values(removed_at=utc_now()))
    invalidate_received_grants(db, request, actor, member)
    changed = db.scalars(update(grants).where(grants.c.member_id == member.id, grants.c.revoked_at.is_(None))
                         .values(revoked_at=utc_now()).returning(grants.c.id))
    for grant_id in changed:
        audit(db, request, actor, family_id, member.id, 'revoke', 'grant', grant_id)
    audit(db, request, actor, family_id, member.id, 'delete', 'member')
    return response(db, request, {'member_id': member.id, 'removed': True})


@router.get('/me/family-invitations', operation_id='list_family_invitations')
def list_invitations(request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    require_normal_user(actor)
    query = (select(families.c.id.label('family_id'), families.c.name.label('family_name'),
                    family_members.c.id.label('member_id'), member_roles.c.role.label('access_role'))
             .select_from(family_members.join(families).join(member_roles))
             .where(family_members.c.user_id == actor.id, family_members.c.accepted_at.is_(None),
                    family_members.c.removed_at.is_(None)).order_by(family_members.c.created_at, family_members.c.id))
    return response(db, request, page_data(db, query, page, page_size))


@router.post('/members/{member_id}/accept', operation_id='accept_member')
def accept_member(member_id: UUID, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'accept', write=True)
    if member.accepted_at is None:
        db.execute(update(family_members).where(family_members.c.id == member_id).values(accepted_at=utc_now()))
        audit(db, request, actor, member.family_id, member_id, 'update', 'member')
    return response(db, request, member_view(db, member_id))


def grant_query():
    g = grants.c
    return select(g.id.label('grant_id'), *[column for column in g if column.key != 'id'])


@router.get('/members/{member_id}/grants', operation_id='list_grants')
def list_grants(member_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    member = require_member_access(db, actor, member_id, 'profile')
    query = grant_query().where(grants.c.member_id == member.id).order_by(grants.c.created_at.desc(), grants.c.id)
    return response(db, request, page_data(db, query, page, page_size))


@router.post('/members/{member_id}/grants', operation_id='create_grant', status_code=201)
def create_grant(member_id: UUID, body: GrantCreate, request: Request, db: DB, actor: Actor):
    # The subject lock serializes independent attempts to grant overlapping scopes.
    member = require_member_access(db, actor, member_id, 'profile', write=True)
    if body.grantee_user_id == actor.id:
        raise ApiError(20002)
    grantee = db.execute(select(family_members.c.id).join(member_roles).join(users, family_members.c.user_id == users.c.id)
                         .where(family_members.c.family_id == member.family_id, family_members.c.user_id == body.grantee_user_id,
                                active_memberships(), member_roles.c.role == 'caregiver', users.c.is_active.is_(True),
                                users.c.is_demo_admin.is_(False))).first()
    if grantee is None:
        raise ApiError(20002)
    now = utc_now()
    if body.expires_at and body.expires_at <= now:
        raise ApiError(10002)
    duplicate = db.scalar(select(grants.c.id).where(grants.c.member_id == member_id,
                                                    grants.c.grantee_user_id == body.grantee_user_id,
                                                    grants.c.scopes.overlap(body.scopes), active_grant_conditions(now)).limit(1))
    if duplicate:
        raise ApiError(10009)
    grant_id = db.scalar(insert(grants).values(member_id=member_id, created_at=now, **body.model_dump()).returning(grants.c.id))
    audit(db, request, actor, member.family_id, member_id, 'grant', 'grant', grant_id)
    return response(db, request, dict(db.execute(grant_query().where(grants.c.id == grant_id)).mappings().one()))


@router.delete('/members/{member_id}/grants', operation_id='revoke_grant')
def revoke_grant(member_id: UUID, grant_id: UUID, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'profile', write=True)
    grant = db.execute(select(grants).where(grants.c.id == grant_id, grants.c.member_id == member_id)
                       .with_for_update()).first()
    if grant is None:
        raise ApiError(20002)
    revoked_at = grant.revoked_at
    if revoked_at is None:
        revoked_at = utc_now()
        db.execute(update(grants).where(grants.c.id == grant_id).values(revoked_at=revoked_at))
        audit(db, request, actor, member.family_id, member_id, 'revoke', 'grant', grant_id)
    return response(db, request, {'grant_id': grant_id, 'revoked_at': revoked_at})


@router.get('/members/{member_id}/access', operation_id='get_member_access')
def get_member_access(member_id: UUID, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'roster')
    me = member.user_id == actor.id and member.accepted_at is not None
    history = own_grants(db, actor, member.id) if not me and member.accepted_at is not None else []
    states = {}
    for scope in SCOPES:
        relevant = next((row for row in history if scope in row.scopes), None)
        if me or (relevant is not None and require_member_access(db, actor, member.id, scope, allow_missing_scope=True)):
            states[scope] = 'active'
        elif relevant is None:
            states[scope] = 'unshared'
        elif relevant.revoked_at is not None:
            states[scope] = 'revoked'
        elif relevant.expires_at is not None and relevant.expires_at <= utc_now():
            states[scope] = 'expired'
        else:
            states[scope] = 'unshared'
    return response(db, request, {'member_id': member.id, 'profile': me, **states})


def profile_row(db, member_id):
    return db.execute(select(health_profiles).where(health_profiles.c.member_id == member_id)).mappings().one_or_none()


@router.get('/members/{member_id}/profile', operation_id='get_profile')
def get_profile(member_id: UUID, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'profile')
    row = profile_row(db, member.id)
    if row is None:
        raise ApiError(10003)
    audit(db, request, actor, member.family_id, member.id, 'read', 'profile')
    return response(db, request, dict(row))


@router.post('/members/{member_id}/profile', operation_id='create_profile', status_code=201)
def create_profile(member_id: UUID, body: ProfileWrite, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'profile', write=True)
    row = db.execute(pg_insert(health_profiles).values(member_id=member.id, **body.model_dump())
                     .on_conflict_do_nothing(index_elements=[health_profiles.c.member_id])
                     .returning(*health_profiles.c)).mappings().one_or_none()
    if row is None:
        raise ApiError(10009)
    hold_changed_allergies(db, member.id, utc_now())
    audit(db, request, actor, member.family_id, member.id, 'create', 'profile')
    return response(db, request, dict(row))


@router.patch('/members/{member_id}/profile', operation_id='update_profile')
def update_profile(member_id: UUID, body: ProfilePatch, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'profile', write=True)
    row = db.execute(update(health_profiles).where(health_profiles.c.member_id == member.id)
                     .values(**body.model_dump(exclude_unset=True), updated_at=utc_now())
                     .returning(*health_profiles.c)).mappings().one_or_none()
    if row is None:
        raise ApiError(10003)
    hold_changed_allergies(db, member.id, utc_now())
    audit(db, request, actor, member.family_id, member.id, 'update', 'profile')
    return response(db, request, dict(row))


@router.delete('/members/{member_id}/profile', operation_id='delete_profile')
def delete_profile(member_id: UUID, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'profile', write=True)
    deleted = db.scalar(delete(health_profiles).where(health_profiles.c.member_id == member.id)
                        .returning(health_profiles.c.member_id))
    if deleted is None:
        raise ApiError(10003)
    audit(db, request, actor, member.family_id, member.id, 'delete', 'profile')
    return response(db, request, {'member_id': member_id, 'deleted': True})


@router.get('/families/{family_id}/dashboard', operation_id='get_dashboard')
def get_dashboard(family_id: UUID, request: Request, db: DB, actor: Actor):
    require_family_access(db, actor, family_id)
    rows = db.execute(roster_query(family_id, actor.id, False)).all()
    data = dashboard(db, request, actor, rows)
    return response(db, request, {'family_id': family_id, 'members': [roster_member(row._mapping) for row in rows], **data})


def read_page(db, request, actor, member_id, scope, resource, query, page, page_size):
    member = require_member_access(db, actor, member_id, scope)
    data = page_data(db, query, page, page_size)
    audit(db, request, actor, member.family_id, member.id, 'read', resource)
    return response(db, request, data)


@router.get('/reports', operation_id='list_reports')
def list_reports(member_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    query = report_query().where(reports.c.member_id == member_id).order_by(reports.c.created_at.desc(), reports.c.id)
    return read_page(db, request, actor, member_id, 'reports', 'report', query, page, page_size)


@router.get('/metrics', operation_id='list_metrics')
def list_metrics(member_id: UUID, request: Request, db: DB, actor: Actor, type: MetricType | None = None,
                 page: Page = 1, page_size: PageSize = 20):
    query = metric_query().where(metrics.c.member_id == member_id).order_by(metrics.c.measured_at.desc(), metrics.c.id)
    if type is not None:
        query = query.where(metrics.c.type == type)
    return read_page(db, request, actor, member_id, 'metrics', 'metric', query, page, page_size)


@router.get('/follow-ups', operation_id='list_follow_ups')
def list_follow_ups(member_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    query = follow_up_query().where(follow_ups.c.member_id == member_id).order_by(follow_ups.c.due_at, follow_ups.c.id)
    return read_page(db, request, actor, member_id, 'follow_ups', 'follow_up', query, page, page_size)


@router.get('/members/{member_id}/health-export', operation_id='export_health')
def export_health(member_id: UUID, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'profile')
    row = profile_row(db, member.id)
    data = {'member_id': member.id, 'exported_at': utc_now(), 'profile': dict(row) if row else None,
            'reports': ordered_rows(db, report_query().where(reports.c.member_id == member.id, official_report()).order_by(reports.c.created_at)),
            'medications': ordered_rows(db, medication_query().where(medication_orders.c.member_id == member.id).order_by(medication_orders.c.created_at)),
            'metrics': ordered_rows(db, metric_query().where(metrics.c.member_id == member.id).order_by(metrics.c.measured_at)),
            'follow_ups': ordered_rows(db, follow_up_query().where(follow_ups.c.member_id == member.id).order_by(follow_ups.c.due_at))}
    audit(db, request, actor, member.family_id, member.id, 'export', 'visit_package')
    return response(db, request, data)


@router.get('/audit-logs', operation_id='list_audit_logs')
def list_audit_logs(family_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    require_family_access(db, actor, family_id)
    a = audit_logs.c
    subject = select(family_members.c.id).where(family_members.c.family_id == family_id, family_members.c.user_id == actor.id,
                                               active_memberships())
    query = (select(a.id.label('audit_id'), *[column for column in a if column.key != 'id'])
             .where(a.family_id == family_id, a.outcome == 'allowed',
                    or_(a.actor_user_id == actor.id, a.member_id.in_(subject)))
             .order_by(a.occurred_at.desc(), a.id))
    return response(db, request, page_data(db, query, page, page_size))


@router.post('/demo/reset', operation_id='reset_demo')
def reset_demo(request: Request, db: DB, actor: Actor):
    from app.core.demo import reset_demo_data

    settings = request.app.state.settings
    if not (actor.is_demo and actor.is_demo_admin and settings.demo_enabled and settings.app_env == 'development'):
        raise ApiError(20002)
    for family_id in reset_demo_data(db, settings, administrator_id=actor.id):
        audit(db, request, actor, family_id, None, 'reset', 'family')
    return response(db, request, {'reset': True})

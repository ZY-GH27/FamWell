"""Deterministic IDs and synthetic fixtures for the isolated local demo."""
from datetime import datetime, time, timedelta
from uuid import UUID

from sqlalchemy import delete, func, insert, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.api.health_queries import SHANGHAI
from app.core.security import ApiError, PASSWORDS, utc_now
from app.models.family import (
    SCOPES, families, family_members, follow_ups, grants, health_profiles, medication_orders, medication_plans,
    member_roles, metrics, refresh_sessions, report_items, reports, risk_alerts, users,
)


def demo_id(number):
    return UUID(f'00000000-0000-4000-8000-{number:012d}')


ZHANG, WANG = demo_id(1), demo_id(30)
FATHER, SON, WANG_MEMBER = demo_id(2), demo_id(20), demo_id(31)
FATHER_USER, SON_USER, WANG_USER, ADMIN_USER = demo_id(101), demo_id(3), demo_id(102), demo_id(103)
DEMO_USERS = (
    (SON_USER, 'zhangming', '张明', False),
    (FATHER_USER, 'zhangjianguo', '张建国', False),
    (WANG_USER, 'wangliyuan', '王丽媛', False),
    (ADMIN_USER, 'demo_admin', '演示管理员', True),
)


def reset_demo_data(db, settings, *, administrator_id=None, initialize_only=False):
    password = settings.demo_password.get_secret_value()
    if settings.app_env not in {'development', 'test'} or not settings.demo_enabled or not 12 <= len(password) <= 128:
        raise ApiError(10006)
    # Serialize resets, and drain authenticated requests from affected accounts before replacing rows.
    db.execute(select(func.pg_advisory_xact_lock(2077811036)))
    ids = [row[0] for row in DEMO_USERS]
    usernames = [row[1] for row in DEMO_USERS]
    existing = db.execute(select(users.c.id, users.c.username, users.c.is_demo, users.c.is_demo_admin)
                          .where(or_(users.c.id.in_(ids), users.c.username.in_(usernames)))).all()
    identity = {row[0]: (row[1], row[3]) for row in DEMO_USERS}
    if any(not row.is_demo or identity.get(row.id) != (row.username, row.is_demo_admin) for row in existing):
        raise ApiError(10009)
    if initialize_only and existing:
        if len(existing) != len(DEMO_USERS):
            raise ApiError(10009)
        return None
    db.execute(select(users.c.id).where(users.c.id.in_(ids),
                                       users.c.id != administrator_id if administrator_id else True)
               .order_by(users.c.id).with_for_update(key_share=True)).all()
    if db.scalar(select(families.c.id).where(families.c.id.in_((ZHANG, WANG)), families.c.is_demo.is_(False)).limit(1)):
        raise ApiError(10009)
    db.execute(delete(families).where(families.c.is_demo.is_(True), families.c.created_by.in_(ids)))
    db.execute(delete(refresh_sessions).where(refresh_sessions.c.user_id.in_(ids)))
    for user_id, username, display_name, admin in DEMO_USERS:
        upsert = pg_insert(users).values(id=user_id, username=username, display_name=display_name,
                                        password_hash=PASSWORDS.hash(password), is_demo=True, is_demo_admin=admin)
        if user_id != administrator_id:
            upsert = upsert.on_conflict_do_update(index_elements=[users.c.id], set_={
                'password_hash': upsert.excluded.password_hash, 'auth_version': users.c.auth_version + 1,
                'updated_at': utc_now(), 'is_active': True,
            })
        else:
            upsert = upsert.on_conflict_do_nothing(index_elements=[users.c.id])
        db.execute(upsert)
    db.execute(insert(families), [
        {'id': ZHANG, 'name': '张家', 'created_by': SON_USER, 'is_demo': True},
        {'id': WANG, 'name': '王家', 'created_by': WANG_USER, 'is_demo': True},
    ])
    now = utc_now()
    for member_id, family_id, user_id, name, relation, role in (
        (FATHER, ZHANG, FATHER_USER, '张建国', '父亲', 'self'),
        (SON, ZHANG, SON_USER, '张明', '儿子', 'caregiver'),
        (demo_id(21), ZHANG, None, '李秀兰', '母亲', 'self'),
        (WANG_MEMBER, WANG, WANG_USER, '王丽媛', '本人', 'self'),
    ):
        db.execute(insert(family_members).values(id=member_id, family_id=family_id, user_id=user_id, name=name,
                                                family_role=relation, accepted_at=now if user_id else None))
        db.execute(insert(member_roles).values(member_id=member_id, role=role))
    db.execute(insert(grants).values(id=demo_id(15), member_id=FATHER, grantee_user_id=SON_USER, scopes=list(SCOPES)))
    today = now.astimezone(SHANGHAI).date()
    for member_id, name, number in ((FATHER, '张家', 200), (WANG_MEMBER, '王家', 300)):
        db.execute(insert(health_profiles).values(member_id=member_id, allergies=['合成过敏史示例'],
                                                 chronic_conditions=['合成慢病史示例']))
        report_id = demo_id(4) if member_id == FATHER else demo_id(number + 1)
        db.execute(insert(reports).values(id=report_id, member_id=member_id, title=f'{name}合成体检报告',
                                          status='completed', report_date=today - timedelta(days=4)))
        db.execute(insert(report_items).values(report_id=report_id, name='静息心率', value=72, unit='次/分钟'))
        order_id = demo_id(number + 2)
        db.execute(insert(medication_orders).values(id=order_id, member_id=member_id, name=f'{name}合成用药计划',
                                                    dosage='合成医嘱占位，不用于服药', order_status='confirmed',
                                                    need_human_review=True))
        db.execute(insert(medication_plans).values(order_id=order_id, scheduled_at=datetime.combine(today, time(9), SHANGHAI)))
        db.execute(insert(metrics).values(member_id=member_id, metric_name='静息心率', type='heart_rate',
                                          value=72, unit='次/分钟', measured_at=now, source='manual', risk_level='info',
                                          need_human_review=False))
        db.execute(insert(follow_ups).values(member_id=member_id, title=f'整理{name}合成复查问题清单',
                                              due_at=now + timedelta(days=7), status='pending'))
        db.execute(insert(risk_alerts).values(member_id=member_id, risk_level='attention', need_human_review=True))
    return (ZHANG, WANG)

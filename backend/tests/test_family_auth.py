import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, insert, select, update
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.demo import (ADMIN_USER, FATHER, FATHER_USER, SON, SON_USER, WANG, WANG_MEMBER, WANG_USER, ZHANG,
                           demo_id, reset_demo_data)
from app.core.security import AUDIENCE, ISSUER, PASSWORDS, engine_for
from app.main import create_app
from app.models.family import audit_logs, families, grants, metrics, reports, risk_alerts, users
from test_contract import contract, resolver, validate_value

API = '/api/v1'


def endpoint(path):
    return f'/members/{FATHER}/{path}'


@pytest.fixture(scope='module')
def settings():
    database = os.getenv('STAGE02_TEST_DATABASE_URL')
    redis = os.getenv('STAGE02_TEST_REDIS_URL')
    if not database or not redis:
        pytest.skip('Set STAGE02_TEST_DATABASE_URL and STAGE02_TEST_REDIS_URL for PostgreSQL integration tests')
    assert make_url(database).database.endswith('_test'), 'Use a disposable, migrated database ending in _test'
    return Settings(app_env='development', demo_enabled=True, database_url=database, redis_url=redis,
                    demo_password=uuid4().hex, jwt_secret=uuid4().hex + uuid4().hex)


@pytest.fixture
def env(settings):
    engine = engine_for(settings)
    with Session(engine) as db, db.begin():
        reset_demo_data(db, settings)
        db.execute(delete(audit_logs))
        versions = dict(db.execute(select(users.c.id, users.c.auth_version)).all())
    with TestClient(create_app(settings), client=(str(uuid4()), 50000)) as client:
        yield client, engine, versions, settings


def token(env, user, *, kind='access', expired=False):
    _, _, versions, settings = env
    now = int(datetime.now(UTC).timestamp())
    payload = {'iss': ISSUER, 'aud': AUDIENCE, 'sub': str(user), 'iat': now - 120,
               'exp': now - 60 if expired else now + 120, 'kind': kind, 'ver': versions[user], 'jti': str(uuid4())}
    return jwt.encode(payload, settings.jwt_secret.get_secret_value(), algorithm='HS256')


def call(env, user, method, path, **kwargs):
    headers = kwargs.pop('headers', {})
    if user is not None:
        headers['Authorization'] = 'Bearer ' + token(env, user)
    return env[0].request(method, API + path, headers=headers, **kwargs)


def checked(res, status=200, code=0, *, operation=None):
    body = res.json()
    assert (res.status_code, body['code']) == (status, code), (res.request.method, res.request.url.path, body)
    assert res.headers['X-Request-ID'] == body['request_id']
    assert res.headers['Cache-Control'] == 'no-store'
    if operation:
        for path in contract['paths'].values():
            for item in path.values():
                if item['operationId'] == operation:
                    spec = resolver(contract, item['responses'][str(status)])
                    validate_value(spec['content']['application/json']['schema'], body)
    return body.get('data')


@pytest.mark.parametrize('path', [f'/families/{WANG}', f'/families/{WANG}/dashboard', f'/families/{WANG}/members',
                                  f'/members/{WANG_MEMBER}/profile', f'/members/{WANG_MEMBER}/access',
                                  f'/reports?member_id={WANG_MEMBER}', f'/reports/{demo_id(301)}'])
def test_cross_family_and_missing_use_same_403(env, path):
    response = call(env, SON_USER, 'GET', path)
    checked(response, 403, 20002)
    # The response exposes only repository-standard metadata for a foreign or absent resource.
    absent = path.replace(str(WANG), str(uuid4())).replace(str(WANG_MEMBER), str(uuid4())).replace(str(demo_id(301)), str(uuid4()))
    missing = call(env, SON_USER, 'GET', absent)
    checked(missing, 403, 20002)
    assert {k: v for k, v in response.json().items() if k != 'request_id'} == {
        k: v for k, v in missing.json().items() if k != 'request_id'}


def test_scopes_and_revocation_on_old_token(env):
    old_token = token(env, SON_USER)
    headers = {'Authorization': f'Bearer {old_token}'}
    checked(call(env, FATHER_USER, 'DELETE', endpoint('grants'), params={'grant_id': str(demo_id(15))}),
            operation='revoke_grant')
    payload = {'grantee_user_id': str(SON_USER), 'scopes': ['reports']}
    grant = checked(call(env, FATHER_USER, 'POST', endpoint('grants'), json=payload), 201, operation='create_grant')
    checked(call(env, FATHER_USER, 'POST', endpoint('grants'), json=payload), 409, 10009)
    checked(call(env, SON_USER, 'POST', endpoint('grants'), json=payload), 403, 20002)
    checked(call(env, FATHER_USER, 'POST', endpoint('grants'), json={**payload, 'grantee_user_id': str(WANG_USER)}), 403, 20002)
    checked(call(env, None, 'GET', f'/reports?member_id={FATHER}', headers=headers), operation='list_reports')
    for route in (f'/metrics?member_id={FATHER}', f'/follow-ups?member_id={FATHER}', f'/medications?member_id={FATHER}',
                  f'/medication-plans/{FATHER}', endpoint('profile'), endpoint('health-export')):
        checked(call(env, SON_USER, 'GET', route), 403, 20002)
    partial = checked(call(env, SON_USER, 'GET', f'/families/{ZHANG}/dashboard'), operation='get_dashboard')
    assert partial['latest_reports'] and not partial['risk_alerts'] and partial['risk_level'] == 'info'
    assert {'latest_metrics', 'risk_alerts', 'follow_ups', 'medication_plans'} <= set(partial['unavailable_sections'])
    checked(call(env, FATHER_USER, 'DELETE', endpoint('grants'), params={'grant_id': grant['grant_id']}))
    checked(call(env, None, 'GET', f'/reports?member_id={FATHER}', headers=headers), 403, 20002)
    state = checked(call(env, SON_USER, 'GET', endpoint('access')), operation='get_member_access')
    assert state['reports'] == 'revoked' and state['profile'] is False


def test_expired_grant(env):
    now = datetime.now(UTC)
    with Session(env[1]) as db, db.begin():
        db.execute(update(grants).where(grants.c.id == demo_id(15))
                   .values(created_at=now - timedelta(hours=2), expires_at=now - timedelta(hours=1)))
    checked(call(env, SON_USER, 'GET', f'/reports?member_id={FATHER}'), 403, 20002)
    assert checked(call(env, SON_USER, 'GET', endpoint('access')))['reports'] == 'expired'


def test_invalid_expired_and_rotated_tokens(env):
    for value in ['invalid', token(env, SON_USER, expired=True), token(env, SON_USER, kind='refresh')]:
        checked(call(env, None, 'GET', '/me', headers={'Authorization': f'Bearer {value}'}), 401, 20001)
    checked(call(env, None, 'POST', '/auth/login', json={'username': 'invalid', 'password': 'invalid'}), 401, 20003)
    credentials = {'username': 'zhangming', 'password': env[3].demo_password.get_secret_value()}
    pair = checked(call(env, None, 'POST', '/auth/login', json=credentials), operation='login')
    assert pair['expires_in'] == 1800
    for field, ttl in [('access_token', 1800), ('refresh_token', 604800)]:
        claims = jwt.decode(pair[field], options={'verify_signature': False})
        assert claims['exp'] - claims['iat'] == ttl
    profile = checked(call(env, None, 'GET', '/me', headers={'Authorization': f"Bearer {pair['access_token']}"}), operation='get_me')
    assert profile['roles'] == ['self', 'caregiver']
    body = {'refresh_token': pair['refresh_token']}
    checked(call(env, None, 'POST', '/auth/refresh', json=body), operation='refresh_session')
    for value in [pair['access_token'], pair['refresh_token'], token(env, SON_USER, kind='refresh', expired=True)]:
        checked(call(env, None, 'POST', '/auth/refresh', json={'refresh_token': value}), 401, 20004)


def test_demo_admin_cannot_view_any_family_and_reset_preserves_private(env):
    private_user, private_family = uuid4(), uuid4()
    with Session(env[1]) as db, db.begin():
        db.execute(insert(users).values(id=private_user, username=str(private_user), display_name='合成私有账号',
                                        password_hash=PASSWORDS.hash(uuid4().hex)))
        db.execute(insert(families).values(id=private_family, created_by=private_user, name='合成非演示家庭'))
    for path in (f'/families/{private_family}/dashboard', f'/families/{ZHANG}/dashboard', '/families',
                 endpoint('profile'), f'/audit-logs?family_id={ZHANG}'):
        checked(call(env, ADMIN_USER, 'GET', path), 403, 20002)
    checked(call(env, SON_USER, 'POST', '/demo/reset'), 403, 20002)
    checked(call(env, ADMIN_USER, 'POST', '/demo/reset'), operation='reset_demo')
    checked(call(env, SON_USER, 'GET', '/me'), 401, 20001)
    with Session(env[1]) as db:
        assert db.scalar(select(families.c.name).where(families.c.id == private_family)) == '合成非演示家庭'
        assert db.scalar(select(families.c.name).where(families.c.id == ZHANG)) == '张家'
        assert set(db.scalars(select(audit_logs.c.family_id).where(audit_logs.c.action == 'reset'))) == {ZHANG, WANG}


def test_profile_crud_export_and_audit(env):
    subject = endpoint('profile')
    checked(call(env, FATHER_USER, 'DELETE', subject), operation='delete_profile')
    checked(call(env, FATHER_USER, 'GET', subject), 404, 10003)
    checked(call(env, SON_USER, 'GET', subject), 403, 20002)
    marker = '合成敏感字段审计验证'
    checked(call(env, FATHER_USER, 'POST', subject, json={'allergies': [marker]}), 201, operation='create_profile')
    checked(call(env, FATHER_USER, 'POST', subject, json={}), 409, 10009)
    checked(call(env, FATHER_USER, 'PATCH', subject, json={'chronic_conditions': [marker]}), operation='update_profile')
    request_id = str(uuid4())
    profile = checked(call(env, FATHER_USER, 'GET', subject, headers={'X-Request-ID': request_id}), operation='get_profile')
    assert profile['allergies'] == profile['chronic_conditions'] == [marker]
    data = checked(call(env, FATHER_USER, 'GET', endpoint('health-export')), operation='export_health')
    assert all(data[key] for key in ('profile', 'medications', 'reports', 'metrics', 'follow_ups'))
    grant = checked(call(env, FATHER_USER, 'DELETE', endpoint('grants'), params={'grant_id': str(demo_id(15))}))
    assert grant['revoked_at']
    logs = call(env, FATHER_USER, 'GET', f'/audit-logs?family_id={ZHANG}')
    items = checked(logs, operation='list_audit_logs')['items']
    assert {'read', 'create', 'update', 'delete', 'export', 'revoke'} <= {row['action'] for row in items}
    assert any(row['request_id'] == request_id and row['actor_user_id'] == str(FATHER_USER)
               and row['member_id'] == str(FATHER) and row['resource_type'] == 'profile' for row in items)
    assert marker not in logs.text
    roster = checked(call(env, SON_USER, 'GET', f'/families/{ZHANG}/members'), operation='list_members')
    assert all(member['birth_date'] is None and member['history_labels'] == [] for member in roster['items'])
    assert marker not in str(roster)
    assert not checked(call(env, SON_USER, 'GET', f'/audit-logs?family_id={ZHANG}'))['items']


def test_dashboard_reads_current_rows_and_uses_shanghai_day(env):
    now = datetime.now(UTC)
    with Session(env[1]) as db, db.begin():
        db.execute(update(reports).where(reports.c.id == demo_id(4)).values(title='数据库真实验收证据'))
        db.execute(update(risk_alerts).where(risk_alerts.c.member_id == FATHER).values(risk_level='emergency'))
        db.execute(insert(metrics).values(member_id=FATHER, metric_name='昨日记录', type='heart_rate', value=72,
                                          unit='次/分钟', measured_at=now - timedelta(days=1), source='manual',
                                          risk_level='info', need_human_review=False))
    data = checked(call(env, SON_USER, 'GET', f'/families/{ZHANG}/dashboard'), operation='get_dashboard')
    assert all(data[key] for key in ('medication_plans', 'latest_metrics', 'latest_reports', 'follow_ups', 'risk_alerts'))
    assert data['unavailable_sections'] == []
    assert data['latest_reports'][0]['title'] == '数据库真实验收证据'
    assert len(data['latest_metrics']) == 1 and data['latest_metrics'][0]['unit'] == '次/分钟'
    assert data['risk_level'] == 'emergency' and data['need_human_review']
    assert '立即拨打 120 或前往急诊' in data['risk_alerts'][0]['message']
    for path, operation in [(f'/medications?member_id={FATHER}', 'list_medications'),
                            (f'/medication-plans/{FATHER}', 'list_medication_plans'),
                            (f'/metrics?member_id={FATHER}&type=heart_rate', 'list_metrics'),
                            (f'/follow-ups?member_id={FATHER}', 'list_follow_ups'),
                            (f'/reports/{demo_id(4)}', 'get_report')]:
        checked(call(env, SON_USER, 'GET', path), operation=operation)


def test_family_invitation_membership_and_removal(env):
    family = checked(call(env, SON_USER, 'POST', '/families', json={'name': '合成新家庭'}), 201, operation='create_family')
    family_id = family['family_id']
    assert family_id in {item['family_id'] for item in checked(call(env, SON_USER, 'GET', '/families'), operation='list_families')['items']}
    roster = f'/families/{family_id}/members'
    checked(call(env, WANG_USER, 'GET', f'/families/{family_id}'), 403, 20002)
    invitation = checked(call(env, SON_USER, 'POST', roster, json={
        'name': '合成受邀成员', 'family_role': '家人', 'user_id': str(WANG_USER), 'access_role': 'caregiver',
    }), 201, operation='create_member')
    invited = invitation['member_id']
    assert invitation['membership_status'] == 'pending'
    assert checked(call(env, WANG_USER, 'GET', '/me/family-invitations'), operation='list_family_invitations')['items'][0]['member_id'] == invited
    checked(call(env, FATHER_USER, 'POST', f'/members/{invited}/accept'), 403, 20002)
    checked(call(env, WANG_USER, 'GET', roster), 403, 20002)
    checked(call(env, WANG_USER, 'POST', f'/members/{invited}/accept'), operation='accept_member')
    checked(call(env, WANG_USER, 'GET', f'/families/{family_id}/dashboard'), operation='get_dashboard')
    checked(call(env, SON_USER, 'PATCH', roster, json={'member_id': str(WANG_MEMBER), 'name': '越权'}), 403, 20002)
    checked(call(env, SON_USER, 'PATCH', roster, json={'member_id': invited, 'family_role': '亲友'}), operation='update_member')
    checked(call(env, SON_USER, 'DELETE', f'{roster}/{invited}'), operation='remove_member')
    checked(call(env, WANG_USER, 'GET', roster), 403, 20002)


def test_role_downgrade_invalidates_old_grants(env):
    roster = f'/families/{ZHANG}/members'
    for role in ('self', 'caregiver'):
        checked(call(env, SON_USER, 'PATCH', roster, json={'member_id': str(SON), 'access_role': role}))
        checked(call(env, SON_USER, 'GET', f'/reports?member_id={FATHER}'), 403, 20002)

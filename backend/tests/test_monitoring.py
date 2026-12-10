import json
import os
from datetime import UTC, datetime, timedelta
from io import BytesIO
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from agent_tools.device_sim.service import generate
from agent_tools.main import app as tools_app
from agent_tools.monitor_rules import assess, rules, source_evidence
from agentarts.monitor_retrieval import main as check_monitor_sources
from app.api.health_queries import SHANGHAI
from app.core.demo import FATHER, FATHER_USER, SON_USER, WANG_USER, ZHANG, demo_id
from app.core.security import ApiError
from app.models.family import audit_logs, caregiver_notifications, grants, metrics
from app.monitoring import agent, service
from test_family_auth import call, checked, env, settings


def entry(env, kind='blood_pressure_systolic', value=150, unit='mmHg', when=None, condition=None, **other):
    return call(env, FATHER_USER, 'POST', '/metrics', json=dict(
        family_id=str(ZHANG), member_id=str(FATHER), metric_name='合成验证', type=kind, value=value,
        measured_at=(when or datetime.now(UTC)).isoformat(), unit=unit, measurement_condition=condition, **other,
    ))


@pytest.mark.parametrize('kind,value,unit,condition,code', [
    ('blood_glucose', 120, 'mmol/L', {'glucose_context': 'fasting'}, 'glucose_mg_dl_suspected'),
    ('blood_glucose', 120, 'mg/dL', {'glucose_context': 'fasting'}, 'unit_mismatch'),
    ('blood_glucose', 5, 'mmol/L', {}, 'missing_glucose_context'),
    ('blood_oxygen', 105, '%', {}, 'physiologically_impossible'),
    ('body_temperature', 98.6, 'F', {}, 'unit_mismatch'),
])
def test_quality_rejects_without_persistence(env, kind, value, unit, condition, code):
    response = entry(env, kind, value, unit, condition=condition)
    checked(response, 422, 50001, operation='create_metric')
    assert code in {issue['code'] for issue in response.json()['details']['issues']}
    with Session(env[1]) as db:
        assert db.scalar(select(metrics.c.id).where(metrics.c.type == kind)) is None


@pytest.mark.parametrize('kind,value,condition', [
    ('weight', 70, {'chest_pain': True, 'sweating': True}),
    ('weight', 70, {'altered_consciousness': True}),
    ('blood_pressure_systolic', 180, {'symptomatic': True}),
    ('blood_glucose', 3.9, {'symptomatic': True, 'glucose_context': 'fasting'}),
])
def test_emergency_predicates(kind, value, condition):
    assert assess(kind, value, condition)['risk_level'] == 'emergency'


def test_monitoring_trend_emergency_and_dedup(env, monkeypatch):
    now = datetime.now(UTC)
    records = [checked(entry(env, when=now-timedelta(days=d)), 201, operation='create_metric') for d in (3, 2, 1)]
    assert [r['risk_level'] for r in records] == ['attention', 'attention', 'urgent']
    duplicate = checked(entry(env, when=now-timedelta(days=1, minutes=-4)), 201, operation='create_metric')
    assert duplicate['duplicate'] and duplicate['merged_into_record_id'] == records[-1]['metric_id']
    assert duplicate['risk_alert']['alert_id'] == records[-1]['risk_alert']['alert_id']
    normal = checked(entry(env, value=120), 201, operation='create_metric')
    assert normal['risk_level'] == 'info'
    repeated_value = checked(entry(env, value=180), 201)
    urgent = checked(entry(env, value=180, condition={'symptomatic': True}), 201, operation='create_metric')
    assert repeated_value['metric_id'] != urgent['metric_id']
    assert not urgent['duplicate'] and urgent['risk_level'] == 'emergency' and urgent['risk_alert']['agent_skipped']
    assert '立即拨打 120 或前往急诊' in urgent['message']
    monkeypatch.setattr(agent, 'explain', lambda *args: pytest.fail('Emergency ran ordinary Agent processing'))
    emergency = checked(call(env, FATHER_USER, 'POST', '/monitoring/agent', json={
        'member_id': str(FATHER), 'metric_id': urgent['metric_id']}), operation='create_monitor_agent_task')
    assert emergency['risk_level'] == 'emergency' and emergency['agent_skipped']
    rejected = entry(env, kind='weight', value=-1, unit='kg', condition={'altered_consciousness': True})
    checked(rejected, 422, 50001, operation='create_metric')
    assert rejected.json()['details']['risk_alert']['risk_level'] == 'emergency'
    denied = call(env, WANG_USER, 'GET', f'/metrics/trends?member_id={FATHER}&type=heart_rate')
    checked(denied, 403, 20002)
    trend = checked(call(env, SON_USER, 'GET', f'/metrics/trends?member_id={FATHER}&type=blood_pressure_systolic'), operation='get_metric_trends')
    assert len(trend['points']) == 6


def test_weekly_from_originals_and_partial_consent(env):
    now = datetime.now(UTC)
    local = now.astimezone(SHANGHAI).date()
    monday = local - timedelta(days=local.weekday())
    a = checked(entry(env, value=144, when=now-timedelta(seconds=1)), 201)
    b = checked(entry(env, value=160, when=now-timedelta(seconds=2)), 201)
    with Session(env[1]) as db, db.begin():
        db.execute(update(grants).where(grants.c.id == demo_id(15)).values(scopes=['metrics']))
    url = f'/reports/weekly?member_id={FATHER}&week={monday}'
    partial = checked(call(env, SON_USER, 'GET', url), operation='get_weekly_report')
    assert set(partial['unavailable_sections']) == {'reports','medications','follow_ups'}
    assert partial['medication_adherence'] is None and partial['reports'] == partial['todos'] == []
    grouped = next(item for item in partial['statistics'] if item['type'] == 'blood_pressure_systolic')
    assert set(grouped['record_ids']) == {a['metric_id'], b['metric_id']}
    assert (grouped['mean'], grouped['lowest'], grouped['highest'], grouped['abnormal_count']) == (152,144,160,2)
    own = checked(call(env, FATHER_USER, 'GET', url), operation='get_weekly_report')
    assert not own['unavailable_sections']
    fresh = checked(entry(env, value=120), 201)
    latest = checked(call(env, FATHER_USER, 'GET', url), operation='get_weekly_report')
    assert any(fresh['metric_id'] in stat['record_ids'] for stat in latest['statistics'])


def test_notification_failure_retry_and_revoke(env, monkeypatch):
    monkeypatch.setattr(service, 'deliver_in_app', lambda _: False)
    metric = checked(entry(env), 201, operation='create_metric')
    inbox = f'/caregiver-notifications?member_id={FATHER}'
    items = checked(call(env, FATHER_USER, 'GET', inbox), operation='list_caregiver_notifications')['items']
    assert len(items) == 1 and items[0]['status'] == 'failed' and items[0]['attempts'] == 1
    assert items[0]['payload']['resource_id'] == metric['risk_alert']['alert_id']
    retry = f"/caregiver-notifications/{items[0]['id']}/retry"
    checked(call(env, SON_USER, 'POST', retry), 403, 20002)
    monkeypatch.setattr(service, 'deliver_in_app', lambda _: True)
    data = checked(call(env, FATHER_USER, 'POST', retry), operation='retry_caregiver_notification')
    assert data['status'] == 'sent' and data['attempts'] == 2
    assert checked(call(env, SON_USER, 'GET', inbox))['total'] == 1
    with Session(env[1]) as db, db.begin():
        db.execute(update(grants).where(grants.c.id == demo_id(15)).values(scopes=['metrics']))
    checked(call(env, SON_USER, 'GET', inbox), 403, 20002)
    checked(call(env, FATHER_USER, 'POST', retry), 403, 20002)
    checked(entry(env, value=151), 201)
    with Session(env[1]) as db:
        assert len(db.scalars(select(caregiver_notifications.c.id)).all()) == 1


def test_plan_questionnaire_and_private_pdf(env):
    now = datetime.now(UTC)
    today = now.astimezone(SHANGHAI).date()
    identifiers = dict(family_id=str(ZHANG), member_id=str(FATHER))
    plan = checked(call(env, FATHER_USER, 'POST', '/chronic-plans', json=dict(**identifiers,
        condition_name='合成随访', start_date=today.isoformat(), review_date=today.isoformat(),
        doctor_goal=[dict(metric_type='weight', target_value=68, unit='kg', source='doctor_instruction')],
    )), 201, operation='create_chronic_plan')
    checked(call(env, FATHER_USER, 'POST', '/monitoring-schedules', json=dict(**identifiers, plan_id=plan['id'],
        metric_type='weight', frequency='daily', next_due_at=(now+timedelta(days=1)).isoformat(),
    )), 201, operation='create_monitoring_schedule')
    calendar = checked(call(env, SON_USER, 'GET', f'/monitoring-calendar?member_id={FATHER}'), operation='get_monitoring_calendar')
    assert calendar['total'] == 1 and len(calendar['items'][0]['occurrences']) == 6
    inbox = checked(call(env, SON_USER, 'GET', f'/caregiver-notifications?member_id={FATHER}'))
    assert inbox['items'][0]['kind'] == 'follow_up' and inbox['items'][0]['status'] == 'sent'
    tasks = checked(call(env, FATHER_USER, 'GET', f'/follow-ups?member_id={FATHER}'))['items']
    task = next(row for row in tasks if row['title'] == '慢病计划复查')
    q = f"/follow-ups/{task['id']}/questionnaire"
    answers = {'answers': {'monitored_as_planned': True, 'review_scheduled': False, 'concerns_for_doctor': ['复查需要准备哪些资料？']}}
    checked(call(env, SON_USER, 'POST', q, json=answers), 403, 20002)
    summary = checked(call(env, FATHER_USER, 'POST', q, json=answers), operation='complete_follow_up_questionnaire')
    assert checked(call(env, SON_USER, 'GET', q), operation='get_follow_up_summary') == summary
    checked(call(env, FATHER_USER, 'POST', q, json=answers), 409, 60001)
    checked(entry(env, kind='weight', value=70, unit='kg', source='simulated_device'), 201)
    now = datetime.now(UTC)
    payload = {**identifiers, 'from': (now-timedelta(days=30)).isoformat(), 'to': now.isoformat()}
    package = checked(call(env, FATHER_USER, 'POST', '/visit-packages', json=payload), 201, operation='create_visit_package')
    route = f"/visit-packages/{package['id']}"
    checked(call(env, FATHER_USER, 'GET', route), operation='get_visit_package')
    for target in (route, route+'/download', f'/visit-packages/{uuid4()}'):
        checked(call(env, SON_USER, 'GET', target), 403, 20002)
    pdf = call(env, FATHER_USER, 'GET', route+'/download?download=false')
    assert pdf.status_code == 200 and pdf.headers['content-disposition'].startswith('inline;')
    assert pdf.headers['cache-control'] == 'no-store'
    decoded = ''.join(page.extract_text() for page in PdfReader(BytesIO(pdf.content)).pages)
    assert '康护家就诊资料包' in decoded and '模拟设备' in decoded and '复查需要准备哪些资料？' in decoded
    with Session(env[1]) as db:
        assert len(db.scalars(select(audit_logs.c.id).where(audit_logs.c.action == 'export', audit_logs.c.resource_type == 'visit_package')).all()) == 2


@pytest.mark.parametrize('scenario', ['normal', 'single_high', 'sustained_high', 'emergency'])
def test_simulated_http(scenario, monkeypatch):
    token = uuid4().hex
    monkeypatch.setenv('AGENT_TOOLS_TOKEN', token)
    # This HTTP route does not use the MCP lifespan, which can run only once per service instance.
    client = TestClient(tools_app)
    url = '/device_sim/generate'
    assert client.post(url, json={'scenario': scenario}).status_code == 403
    response = client.post(url, json={'scenario': scenario}, headers={'Authorization': f'Bearer {token}'})
    assert response.status_code == 200
    assert response.json()['source'] == 'simulated_device'
    assert all(row['source'] == 'simulated_device' for row in response.json()['measurements'])
    result = generate(scenario)
    if scenario == 'emergency':
        assert assess('blood_pressure_systolic', result['measurements'][0]['value'],
                      result['measurements'][0]['measurement_condition'])['risk_level'] == 'emergency'


def test_metric_simulation_preview_permissions_and_intake(env):
    data = {'family_id': str(ZHANG), 'member_id': str(FATHER), 'scenario': 'sustained_high'}
    url = '/metrics/simulation'
    checked(call(env, None, 'POST', url, json=data), 401, 20001)
    checked(call(env, SON_USER, 'POST', url, json=data), 403, 20002)
    checked(call(env, WANG_USER, 'POST', url, json=data), 403, 20002)
    batch = checked(call(env, FATHER_USER, 'POST', url, json=data), operation='preview_simulated_metrics')
    with Session(env[1]) as db:
        assert db.scalar(select(metrics.c.id).where(metrics.c.source == 'simulated_device').limit(1)) is None
    levels = []
    for item in batch['measurements']:
        if item['type'] == 'blood_pressure_systolic':
            row = checked(call(env, FATHER_USER, 'POST', '/metrics', json={
                **item, 'family_id': data['family_id'], 'member_id': data['member_id']}), 201)
            assert row['source'] == 'simulated_device'
            levels.append(row['risk_level'])
    assert levels == ['attention', 'attention', 'urgent', 'urgent']


def test_weekly_separates_glucose_contexts(env):
    now = datetime.now(UTC)
    local = now.astimezone(SHANGHAI).date()
    monday = local - timedelta(days=local.weekday())
    records = {}
    for context, value in [('fasting', 5.1), ('post_meal', 8.2), ('random', 7.2)]:
        records[context] = checked(entry(env, 'blood_glucose', value, 'mmol/L', when=now,
                                         condition={'glucose_context': context}), 201)
    url = f'/reports/weekly?member_id={FATHER}&week={monday}'
    weekly = checked(call(env, FATHER_USER, 'GET', url), operation='get_weekly_report')
    stats = {row['glucose_context']: row for row in weekly['statistics'] if row['type'] == 'blood_glucose'}
    assert set(stats) == set(records)
    for context, item in records.items():
        assert stats[context]['mean'] == item['value'] and stats[context]['record_ids'] == [item['metric_id']]
    checked(call(env, FATHER_USER, 'GET', url.rsplit('=', 1)[0] + '=' + str(monday + timedelta(days=1))), 422, 10002)


def test_monitoring_followup_shared_export_chain(env):
    now = datetime.now(UTC)
    for hours in (16, 8, 0):
        saved = checked(entry(env, when=now - timedelta(hours=hours), source='simulated_device'), 201)
    assert saved['risk_level'] == 'urgent' and saved['need_human_review']
    tasks_url = f'/follow-ups?member_id={FATHER}'
    tasks = checked(call(env, SON_USER, 'GET', tasks_url))['items']
    task = next(item for item in tasks if item['status'] == 'suggested')
    checked(call(env, FATHER_USER, 'PATCH', f"/follow-ups/{task['id']}", json={'status': 'pending'}))
    q = f"/follow-ups/{task['id']}/questionnaire"
    checked(call(env, FATHER_USER, 'POST', q, json={'answers': {'monitored_as_planned': True,
        'review_scheduled': False, 'concerns_for_doctor': ['如何准备复查？']}}))
    monday = now.astimezone(SHANGHAI).date() - timedelta(days=now.astimezone(SHANGHAI).weekday())
    weekly = checked(call(env, SON_USER, 'GET', f'/reports/weekly?member_id={FATHER}&week={monday}'))
    assert any(saved['metric_id'] in item['record_ids'] for item in weekly['statistics'])
    exported_at = datetime.now(UTC)
    pack = checked(call(env, FATHER_USER, 'POST', '/visit-packages', json={
        'family_id': str(ZHANG), 'member_id': str(FATHER), 'from': (exported_at-timedelta(days=30)).isoformat(),
        'to': exported_at.isoformat()}), 201, operation='create_visit_package')
    assert '如何准备复查？' in pack['payload']['questions']
    assert saved['metric_id'] in {item['metric_id'] for item in pack['payload']['monitoring_trend']}
    checked(call(env, SON_USER, 'GET', f"/visit-packages/{pack['id']}/download"), 403, 20002)
    inbox = f'/caregiver-notifications?member_id={FATHER}'
    assert checked(call(env, SON_USER, 'GET', inbox))['total'] == 3
    with Session(env[1]) as db, db.begin():
        db.execute(update(grants).where(grants.c.id == demo_id(15)).values(scopes=['metrics']))
    for url in (q, tasks_url, inbox, f'/monitoring-calendar?member_id={FATHER}'):
        checked(call(env, SON_USER, 'GET', url), 403, 20002)


@pytest.mark.parametrize('case,code,status', [('disabled', 70001, 503), ('timeout', 70002, 504),
    ('not_found', 70003, 503), ('lowered', 70004, 503), ('unsafe_action', 70004, 503), ('valid', 0, 200)])
def test_monitor_agent_preserves_server_decision(env, monkeypatch, case, code, status):
    from pydantic import SecretStr
    from test_reports import good_result

    row = checked(entry(env), 201)
    data = {'member_id': str(FATHER), 'metric_id': row['metric_id']}
    local = checked(call(env, FATHER_USER, 'POST', '/monitoring/agent', json=data))
    assert local['agent_skipped'] and local['risk_level'] == row['risk_level'] == 'attention'
    monkeypatch.setattr(env[3], 'monitor_agent_mode', 'disabled' if case == 'disabled' else 'live')
    monkeypatch.setattr(env[3], 'monitor_agent_api_key', SecretStr(uuid4().hex))

    def invoke(_settings, payload, **kwargs):
        assert kwargs['input_name'] == 'monitor_payload'
        assert kwargs['timeout_seconds'] == _settings.monitor_agent_timeout_seconds == 58
        assert set(payload) == {'trace_id', 'risk_level', 'need_human_review', 'evidence', 'allowed'}
        if case in ('timeout', 'not_found'):
            raise ApiError(code)
        assert case != 'disabled'
        result = json.loads(good_result(payload))
        if case == 'lowered':
            result['risk_level'] = 'info'
        if case == 'unsafe_action':
            result['actions'] = ['自动调整医嘱']
        return json.dumps(result)

    monkeypatch.setattr(agent, 'invoke', invoke)
    checked(call(env, WANG_USER, 'POST', '/monitoring/agent', json=data), 403, 20002)
    result = checked(call(env, FATHER_USER, 'POST', '/monitoring/agent', json=data), status, code,
                     operation='create_monitor_agent_task')
    if result:
        assert not result['agent_skipped'] and result['risk_level'] == 'attention'
    original = checked(call(env, FATHER_USER, 'GET', f'/metrics?member_id={FATHER}&type=blood_pressure_systolic'))
    assert original['items'][0]['risk_level'] == 'attention'


@pytest.mark.parametrize('names', [('project_safety',), ('project_safety', 'hypertension'), ('project_safety', 'diabetes')])
def test_monitor_retrieval_requires_every_source(names):
    evidence = [source_evidence(name) for name in names]
    hits = [dict(document_name='monitor_reference.md', score=1, content=f"来源标识 {item['source_id']}")
            for item in evidence]
    args = dict(monitor_payload=json.dumps({'evidence': evidence}), hits_references=hits)
    assert check_monitor_sources(args) == {
        'knowledge_hit': True,
        'retrieved_source_ids': json.dumps(sorted(item['source_id'] for item in evidence)),
        'result': '',
    }
    for incomplete in ([], hits[1:], [{**hits[0], 'score': 0}, *hits[1:]],
                       [{**hits[0], 'document_name': 'report_reference.md'}, *hits[1:]]):
        missing = check_monitor_sources({**args, 'hits_references': incomplete})
        assert not missing['knowledge_hit'] and missing['result'] == ''
    assert not check_monitor_sources({**args, 'monitor_payload': '{"evidence": []}'})['knowledge_hit']


@pytest.mark.skipif(os.getenv('STAGE05_LIVE_AGENTARTS') != '1', reason='Requires a published monitoring runtime')
def test_published_monitor_runtime(env, monkeypatch):
    config = env[3]
    key = config.monitor_agent_api_key.get_secret_value()
    if not (config.monitor_agent_mode == 'live' and config.monitor_agent_runtime_name and config.agentarts_base_url and key):
        pytest.fail('Configure the dedicated published monitoring runtime before live acceptance')
    assert config.monitor_agent_runtime_name not in {config.agentarts_runtime_name, config.medication_agent_runtime_name}

    for kind, value, unit, condition, source in [
        ('weight', 68, 'kg', None, 'project_safety'),
        ('blood_pressure_systolic', 150, 'mmHg', None, 'hypertension'),
        ('blood_glucose', 7.5, 'mmol/L', {'glucose_context': 'fasting'}, 'diabetes'),
    ]:
        row = checked(entry(env, kind, value, unit, condition=condition), 201)
        data = {'member_id': str(FATHER), 'metric_id': row['metric_id']}
        result = checked(call(env, FATHER_USER, 'POST', '/monitoring/agent', json=data),
                         operation='create_monitor_agent_task')
        assert not result['agent_skipped']
        assert result['risk_level'] == row['risk_level'] and result['need_human_review'] == row['need_human_review']
        assert {item['source_id'] for item in result['evidence']} == {
            source_evidence(name)['source_id'] for name in {'project_safety', source}}
        assert result['actions'] and set(result['actions']) <= set(rules()['follow_up_actions'])

    probe = {name: result[name] for name in ('trace_id', 'risk_level', 'need_human_review')}
    probe['evidence'] = [{**result['evidence'][0], 'source_id': str(uuid4())}]
    probe['allowed'] = {name: result[name] for name in ('findings', 'actions', 'uncertainties')}
    probe['allowed']['summary'] = [result['summary']]
    with pytest.raises(ApiError) as missing:
        agent.invoke(config, probe, input_name='monitor_payload', runtime_name=config.monitor_agent_runtime_name,
                     mode='live', api_key=key, timeout_seconds=config.monitor_agent_timeout_seconds)
    assert missing.value.code == 70003

    def forbidden(*args, **kwargs):
        pytest.fail('An emergency reached the published monitoring runtime')

    monkeypatch.setattr(agent, 'invoke', forbidden)
    row = checked(entry(env, value=185, condition={'symptomatic': True}), 201)
    emergency = checked(call(env, FATHER_USER, 'POST', '/monitoring/agent',
                             json={'member_id': str(FATHER), 'metric_id': row['metric_id']}),
                        operation='create_monitor_agent_task')
    assert emergency['agent_skipped'] and emergency['risk_level'] == 'emergency'

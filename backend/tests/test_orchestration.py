import asyncio
from datetime import UTC, datetime, timedelta
import json
from uuid import UUID, uuid4

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session

from agentarts.access_guard import main as platform_access_guard
from agent_tools.drug_normalize import products, public_product
from app.core.config import Settings
from app.core.demo import FATHER, FATHER_USER, SON_USER, WANG_USER, ZHANG, demo_id
from app.core.security import ApiError
from app.models.family import grants, medication_orders, report_items
from app.models.report import confirmed_report_items, report_jobs
from app.models.family import agent_tasks
from app.orchestration import pipeline, worker
from app.orchestration.internal import issue_context
from app.orchestration.models import jobs
from test_family_auth import call, checked, env, settings
from test_monitoring import entry


@pytest.fixture(autouse=True)
def no_broker(monkeypatch):
    monkeypatch.setattr(worker, 'enqueue', lambda *args: None)


def start(env, flow, ref, key, who=FATHER_USER, **extra):
    return call(env, who, 'POST', '/agent/tasks', json={
        'member_id': str(FATHER), 'family_id': str(ZHANG), 'workflow': flow,
        'input': {key: str(ref)}, **extra})


def finalize(env, task, mode='local'):
    worker.run(env[-1].model_copy(update={'orchestration_mode': mode}), UUID(task['task_id']))


def result(env, task, who=FATHER_USER):
    return call(env, who, 'GET', f"/agent/tasks/{task['task_id']}")


def trace(env, task, who=FATHER_USER):
    return call(env, who, 'GET', f"/agent/tasks/{task['task_id']}/trace")


def metric(env, **kwargs):
    return checked(entry(env, **kwargs), 201)['metric_id']


def report(env):
    now = datetime.now(UTC)
    with Session(env[1]) as db, db.begin():
        report_id, task = demo_id(4), uuid4()
        field = db.scalar(select(report_items.c.id).where(report_items.c.report_id == report_id))
        db.execute(insert(agent_tasks).values(id=task, member_id=FATHER, actor_user_id=FATHER_USER,
                                              task_type='report', status='completed'))
        db.execute(insert(report_jobs).values(report_id=report_id, member_id=FATHER, task_id=task,
            digest='a'*64, file_kind='png', page_count=1, progress=100, phase='interpret', revision=1,
            request_id=uuid4(), trace_id=uuid4(), confirmed_at=now))
        db.execute(insert(confirmed_report_items).values(field_id=field, report_id=report_id, member_id=FATHER,
            confirmed_by=FATHER_USER, confirmed_at=now, report_date=now.date(), original={'raw': 'SECRET-RAW-REPORT'},
            corrected={'name': 'ALT', 'flag': 'high', 'value': 80, 'unit': 'U/L', 'reference_range': '0-40'}, indicator='alt',
            normalized_value=80, normalized_unit='U/L', excluded=False))
    return report_id


@pytest.mark.parametrize('app_env, configured_mode, expected_mode', [
    ('development', None, 'local'),
    ('test', None, 'disabled'),
    ('production', None, 'disabled'),
    ('development', 'disabled', 'disabled'),
    ('development', 'live', 'live'),
])
def test_orchestration_mode_defaults(monkeypatch, app_env, configured_mode, expected_mode):
    monkeypatch.delenv('ORCHESTRATION_MODE', raising=False)
    if configured_mode is not None:
        monkeypatch.setenv('ORCHESTRATION_MODE', configured_mode)
    assert Settings(app_env=app_env, _env_file=None).orchestration_mode == expected_mode


def test_report_flow_conflict_and_trace(env):
    queued = checked(start(env, 'report_to_followup', report(env), 'report_id'), 202, operation='create_agent_task')
    finalize(env, queued)
    task = checked(result(env, queued), operation='get_agent_task')
    assert task['completion'] == 'full' and task['result']['risk_level'] == 'attention'
    assert task['result']['need_human_review']
    assert task['result']['agent_skipped'] is True
    assert {node['name'] for node in task['subtasks']} == {'report_agent', 'chronic_agent'}
    response = trace(env, task)
    observed = checked(response, operation='get_agent_trace')
    assert 'SECRET-RAW-REPORT' not in response.text
    assert {node['tool_name'] for node in observed['events']} >= {'compute_trend', 'check_access', 'create_follow_up_draft'}
    assert all(e['request_id'] == observed['events'][0]['request_id'] for e in observed['events'])
    assert any(e['knowledge_ids'] for e in observed['events'])
    assert [node['status'] for node in observed['events'] if node['step'] == 'model'] == ['skipped', 'skipped']
    stream = call(env, FATHER_USER, 'GET', f"/agent/tasks/{task['task_id']}/events")
    assert 'event: completed' in stream.text


def medication(env):
    drug_id = next(iter(products()))
    with Session(env[1]) as db, db.begin():
        from app.models.family import drugs
        from sqlalchemy.dialects.postgresql import insert as pg_insert
        order = db.scalar(select(medication_orders.c.id).where(medication_orders.c.member_id == FATHER))
        product = public_product(drug_id, products()[drug_id])
        product.pop('drug_id')
        db.execute(pg_insert(drugs).values(id=UUID(drug_id), **product).on_conflict_do_nothing())
        db.execute(update(medication_orders).where(medication_orders.c.id == order).values(
            drug_id=UUID(drug_id), course_start=datetime.now(UTC).date(),
            course_end=datetime.now(UTC).date()+timedelta(days=7)))
    return order


def test_medication_flow_and_explicit_preferences(env):
    order = medication(env)
    pref = f'/members/{FATHER}/agent-preferences'
    saved = {'reminder_time':'08:30', 'address_style':'polite'}
    checked(call(env, SON_USER, 'PUT', pref, json=saved), 403, 20002)
    assert checked(call(env, FATHER_USER, 'PUT', pref, json=saved), operation='put_agent_preferences') == saved
    assert checked(call(env, FATHER_USER, 'GET', pref), operation='get_agent_preferences') == saved
    profile = f'/members/{FATHER}/profile'
    original_profile = checked(call(env, FATHER_USER, 'GET', profile))
    checked(call(env, FATHER_USER, 'PUT', pref, json={**saved, 'allergies': []}), 422, 10002)
    checked(call(env, FATHER_USER, 'PUT', pref, json={**saved, 'diseases': []}), 422, 10002)
    task = checked(start(env, 'instruction_to_medication', order, 'order_id'), 202)
    finalize(env, task)
    observed = checked(result(env, task), operation='get_agent_task')
    assert observed['completion'] == 'full' and observed['subtasks'][0]['name'] == 'medication_agent'
    continued = checked(start(env, 'instruction_to_medication', order, 'order_id', session_id=task['session_id']), 202)
    assert continued['session_id'] == task['session_id'] and continued['task_id'] != task['task_id']
    with Session(env[1]) as db:
        original = db.execute(select(jobs).where(jobs.c.task_id == UUID(task['task_id']))).one()
        successor = db.execute(select(jobs).where(jobs.c.task_id == UUID(continued['task_id']))).one()
        assert original.resource_id is None and original.lease_token is None and original.lease_until is None
        assert successor.expires_at == original.expires_at
    assert checked(call(env, FATHER_USER, 'GET', profile)) == original_profile


def test_permissions_recheck_and_session_binding(env):
    ref = report(env)
    task = checked(start(env, 'report_to_followup', ref, 'report_id', who=SON_USER), 202)
    checked(result(env, task, FATHER_USER), 403, 20002)
    checked(trace(env, task, WANG_USER), 403, 20002)
    checked(start(env, 'report_to_followup', ref, 'report_id', session_id=task['session_id']), 403, 20002)
    checked(start(env, 'report_to_followup', demo_id(301), 'report_id'), 403, 20002)
    with Session(env[1]) as db, db.begin():
        db.execute(update(grants).where(grants.c.id == demo_id(15)).values(revoked_at=datetime.now(UTC)))
    finalize(env, task)
    checked(result(env, task, SON_USER), 403, 20002)
    with Session(env[1]) as db:
        assert db.scalar(select(agent_tasks.c.failure_code).where(agent_tasks.c.id == UUID(task['task_id']))) == 20002


@pytest.mark.parametrize('kind,value,unit,condition,words', [
    ('blood_pressure_systolic', 180, 'mmHg', {}, '头晕'),
    ('blood_glucose', 3.9, 'mmol/L', {'glucose_context':'fasting'}, '头晕'),
    ('blood_pressure_systolic', 130, 'mmHg', {}, '胸痛伴大汗 13900000000'),
    ('blood_pressure_systolic', 130, 'mmHg', {}, '意识改变'),
])
def test_pre_model_emergency(env, monkeypatch, kind, value, unit, condition, words):
    monkeypatch.setattr(worker, 'enqueue', lambda *args: pytest.fail('emergency enqueued'))
    task = checked(start(env, 'metric_to_visit_prep', metric(env, kind=kind, value=value, unit=unit,
                         condition=condition), 'metric_id', symptom_text=words), 202)
    assert task['completion'] == 'emergency' and task['result']['summary'] == '立即拨打 120 或前往急诊'
    assert words not in trace(env, task).text


@pytest.mark.parametrize('failure,tries', [(70002, 2), (70001, 2), (70003, 1), (70004, 1)])
def test_monitor_partial_and_retry(env, monkeypatch, failure, tries):
    ref = metric(env)
    task = checked(start(env, 'metric_to_visit_prep', ref, 'metric_id'), 202)
    real = pipeline.specialist

    def flaky(settings, name, payload, **kwargs):
        if name == 'monitor_agent':
            raise ApiError(failure)
        return real(settings, name, payload, **kwargs)

    monkeypatch.setattr(pipeline, 'specialist', flaky)
    finalize(env, task)
    observed = checked(result(env, task), operation='get_agent_task')
    assert observed['completion'] == 'partial' and observed['result']['risk_level'] == 'attention'
    assert observed['subtasks'][0]['error_code'] == failure
    events = checked(trace(env, task))['events']
    assert [e['attempt'] for e in events if e['agent_name']=='monitor_agent' and e['step']=='model'] == list(range(1,tries+1))
    retry = checked(start(env, 'metric_to_visit_prep', ref, 'metric_id', session_id=task['session_id']), 202)
    assert retry['session_id'] == task['session_id']
    finalize(env, retry, 'disabled')
    assert checked(result(env, retry))['failure']['code'] == 70001


def test_tool_credential_and_task_binding(env):
    task = checked(start(env, 'metric_to_visit_prep', metric(env), 'metric_id'), 202)
    config = env[0].app.state.settings
    config.orchestration_context_secret = SecretStr(uuid4().hex)
    config.orchestration_tools_token = SecretStr(uuid4().hex)
    def update_lease(**fields):
        with Session(env[1]) as db, db.begin():
            db.execute(update(jobs).where(jobs.c.task_id == UUID(task['task_id'])).values(**fields))
            return db.execute(worker.service.query().where(jobs.c.task_id == UUID(task['task_id']))).one()

    active_until = datetime.now(UTC) + timedelta(minutes=1)
    job = update_lease(lease_token=uuid4(), lease_until=active_until)
    context = issue_context(config, job)
    url = '/internal/orchestration/tools/check_access'
    headers = {'Authorization': 'Bearer '+config.orchestration_tools_token.get_secret_value()}
    body = dict(member_id=str(FATHER), task_context=context)
    assert env[0].post(url, json=body).status_code == 403
    assert env[0].post(url, headers=headers, json={**body, 'member_id':str(uuid4())}).status_code == 403
    assert env[0].post(url, headers=headers, json=body).json()['authorized'] is True

    update_lease(lease_until=datetime.now(UTC) - timedelta(seconds=1))
    assert env[0].post(url, headers=headers, json=body).status_code == 403
    job = update_lease(lease_token=uuid4(), lease_until=active_until)
    assert env[0].post(url, headers=headers, json=body).status_code == 403
    assert env[0].post(url, headers=headers, json={**body, 'task_context': issue_context(config, job)}).status_code == 200


@pytest.mark.parametrize('flow,resource,field,expected_agents,broken_tool,revoke', [
    ('report_to_followup', report, 'report_id', ['report', 'chronic'], None, False),
    ('instruction_to_medication', medication, 'order_id', ['medication'], None, False),
    ('metric_to_visit_prep', metric, 'metric_id', ['monitor', 'chronic'], None, False),
    ('metric_to_visit_prep', metric, 'metric_id', ['monitor', 'monitor', 'chronic'], 'classify_metric', False),
    ('report_to_followup', report, 'report_id', ['report'], None, True),
])
def test_worker_published_transport_with_task_bound_tools(env, monkeypatch, flow, resource, field, expected_agents,
                                                         broken_tool, revoke, agent_tools_client):
    pytest.importorskip('mcp')
    config = env[0].app.state.settings
    config.orchestration_context_secret = SecretStr(uuid4().hex)
    config.orchestration_tools_token = SecretStr(uuid4().hex)
    monkeypatch.setenv('ORCHESTRATION_TOOLS_TOKEN', config.orchestration_tools_token.get_secret_value())
    monkeypatch.setenv('ORCHESTRATION_BACKEND_URL', 'http://backend.test')
    live = config.model_copy(update={
        'orchestration_mode': 'live', 'orchestration_platform_tools': True,
        'agentarts_base_url': 'https://agentarts.test',
        **{setting: value for name, (runtime, key, _) in pipeline.SPECS.items() for setting, value in (
            (runtime, name.removesuffix('_agent')), (key, SecretStr('runtime-test-key')),
        )},
    })
    actor = SON_USER if revoke else FATHER_USER
    task = checked(start(env, flow, resource(env), field, who=actor), 202)
    mcp_headers = {'Authorization': 'Bearer ' + config.orchestration_tools_token.get_secret_value(),
                   'Accept': 'application/json, text/event-stream'}
    bindings = []
    runtimes = []
    callbacks = []

    async def tool_backend(scope, receive, send):
        if broken_tool and scope['path'].endswith('/' + broken_tool):
            await send({'type': 'http.response.start', 'status': 503, 'headers': []})
            await send({'type': 'http.response.body', 'body': b''})
        else:
            await env[0].app(scope, receive, send)

    def mcp_call(name, body):
        response = agent_tools_client.post('/orchestration/mcp', headers=mcp_headers, json={
            'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call', 'params': {'name': name, 'arguments': body},
        })
        assert response.status_code == 200
        return response.json()['result']

    def sse(data):
        event = {'event': 'workflow_finished', 'data': data}
        return httpx.Response(200, headers={'Content-Type': 'text/event-stream'}, text=f'data: {json.dumps(event)}\n\n')

    def runtime(request):
        name = request.url.path.split('/')[2]
        runtimes.append(name)
        payload_field, tools = {
            'report': ('report_payload', ('get_member_profile', 'get_confirmed_report_items', 'compute_trend')),
            'medication': ('medication_payload', ('screen_medications',)),
            'monitor': ('monitor_payload', ('classify_metric', 'compute_trend')),
            'chronic': ('chronic_payload', ('create_follow_up_draft',) if flow == 'report_to_followup' else ('build_visit_package',)),
        }[name]
        inputs = json.loads(request.content)['inputs']
        assert set(inputs) == {payload_field, 'member_id', 'task_context'}
        body = {key: inputs[key] for key in ('member_id', 'task_context')}
        assert body['member_id'] == str(FATHER)
        bindings.append(body)
        if revoke:
            access = mcp_call('check_access', body)
            assert platform_access_guard({'mcp_content': access['content'], 'mcp_error': access['isError'],
                                          'expected_workflow': flow}) == {'authorized': True}
            checked(call(env, FATHER_USER, 'DELETE', f'/members/{FATHER}/grants',
                         params={'grant_id': str(demo_id(15))}))
            denied = mcp_call('check_access', body)
            assert denied['isError'] is True
            assert platform_access_guard({'mcp_content': denied['content'], 'mcp_error': False,
                                          'expected_workflow': flow}) == {'authorized': False}
            assert mcp_call('get_confirmed_report_items', body)['isError'] is True
            return sse({'status': {'desc': 'failed', 'code': 0}})
        for step in ('check_access', *tools):
            callback = mcp_call(step, body)
            callbacks.append(step)
            assert 'SECRET-RAW-REPORT' not in json.dumps(callback)
            if step == broken_tool:
                assert callback['isError'] is True
                return sse({'status': {'desc': 'failed', 'code': 0}})
            assert callback['isError'] is False
            if step == 'check_access':
                assert platform_access_guard({'mcp_content': callback['content'], 'mcp_error': callback['isError'],
                                              'expected_workflow': flow}) == {'authorized': True}
        payload = json.loads(inputs[payload_field])
        assert body['task_context'] not in inputs[payload_field]
        fields = {'knowledge_hit': True, 'retrieved_source_ids': json.dumps([e['source_id'] for e in payload['evidence']]),
                  'result': json.dumps(pipeline.draft(payload))}
        return sse({'status': {'desc': 'succeeded', 'code': 1}, 'outputs': {'user_fields': fields},
                    'usage': {'total_tokens': 42}})

    async def runtime_handler(request):
        return await asyncio.to_thread(runtime, request)

    async_client = httpx.AsyncClient

    def client_for_request(**kwargs):
        if kwargs.get('base_url') == 'http://backend.test':
            transport = httpx.ASGITransport(app=tool_backend)
        else:
            transport = httpx.MockTransport(runtime_handler)
        return async_client(transport=transport, **kwargs)

    monkeypatch.setattr(httpx, 'AsyncClient', client_for_request)
    worker.run(live, UUID(task['task_id']))
    assert runtimes == expected_agents
    if revoke:
        checked(result(env, task, actor), 403, 20002)
        checked(trace(env, task, actor), 403, 20002)
        with Session(env[1]) as db:
            saved = db.execute(worker.service.query().where(jobs.c.task_id == UUID(task['task_id']))).one()
            assert (saved.status, saved.failure_code, saved.result, saved.subtasks) == ('failed', 20002, None, [])
        return
    observed = checked(result(env, task, actor))
    assert observed['completion'] == ('partial' if broken_tool else 'full')
    assert observed['result']['agent_skipped'] is False
    if broken_tool:
        assert observed['subtasks'][0]['error_code'] == 70001
        assert callbacks.count(broken_tool) == 2
        assert 'compute_trend' not in callbacks
    response = trace(env, task)
    events = checked(response)['events']
    model_events = [e for e in events if e['step'] == 'model']
    assert [e['tokens'] for e in model_events] == ([None, None, 42] if broken_tool else [42] * len(runtimes))
    for body in bindings:
        assert body['task_context'] not in response.text
        assert mcp_call('check_access', body)['isError'] is True

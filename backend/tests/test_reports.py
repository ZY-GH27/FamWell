"""Stage 03 report regressions. Published AgentArts traffic is explicitly opt-in."""
from io import BytesIO
import json
import os
from pathlib import Path
from uuid import UUID, uuid4

import httpx
import pytest
from PIL import Image
from pypdf import PdfWriter
from pypdf.actions import JavaScript
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from agent_tools.ocr.files import FileRejected, inspect
from agent_tools.ocr.layout import parse
from agent_tools.ocr.providers import Token
from agent_tools.report_rules import report_risk
from app.core.demo import FATHER, FATHER_USER, SON_USER, WANG_USER, ZHANG, demo_id
from app.core.dependencies import s3_client
from app.core.security import ApiError, utc_now
from app.models.family import grants
from app.models.report import confirmed_report_items, report_jobs
from app.reports import agent, worker
from test_family_auth import call, checked, env, settings

SAMPLES = Path(__file__).resolve().parents[2] / 'test_data/reports'
EXPECTED = json.loads((SAMPLES / 'expected.json').read_text(encoding='utf-8'))


def pdf(active):
    output = BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(80, 80)
    if active == 'script':
        writer.add_open_action(JavaScript("void 0;"))
    elif active == 'attachment':
        writer.add_attachment('test.txt', b'synthetic attachment')
    writer.write(output)
    return output.getvalue()


@pytest.mark.parametrize('active', ['script', 'attachment'])
def test_active_pdf_is_rejected(active):
    with pytest.raises(FileRejected) as exc:
        inspect(pdf(active))
    assert exc.value.code == 80003


def test_ocr_flags_missing_conflicting_unreadable_and_unknown():
    output = parse([[Token('ALT | blurry | mmol/L |', None, .56), Token('FPG | 6.2 | | 3.9-6.1', None, None)]])
    first, second = output['report_items']
    assert {'low_confidence', 'unit_mismatch', 'invalid_value', 'missing_reference_range'} <= set(first['review_reasons'])
    assert first['value'] is None and first['reference_range'] is None
    assert first['flag'] == second['flag'] == 'unknown'
    assert set(second['review_reasons']) == {'missing_unit', 'confidence_unknown'}
    assert first['page'] == 1 and first['bbox'] is None and output['report_date'] is None


def test_rules_distinguish_historical_values_and_current_symptoms():
    items = [dict(indicator='systolic_bp', normalized_value=185, flag='high')]
    assert report_risk(items) == ('attention', True)
    assert report_risk(items, symptomatic=True) == ('emergency', True)
    assert report_risk([], altered_consciousness=True) == ('emergency', True)
    assert report_risk([], chest_pain_with_sweating=True) == ('emergency', True)
    assert report_risk([dict(indicator='fasting_glucose',normalized_value=3.9,flag='low')], symptomatic=True) == ('emergency', True)


def good_result(payload):
    allowed = payload['allowed']
    return json.dumps(dict(summary=allowed['summary'][0], findings=allowed['findings'], actions=allowed['actions'],
        uncertainties=allowed['uncertainties'], evidence=payload['evidence'], risk_level=payload['risk_level'],
        need_human_review=payload['need_human_review'], trace_id=payload['trace_id']), ensure_ascii=False)


@pytest.mark.parametrize('case,code', [('invalid',70004),('unsafe',70004),('risk',70004),('empty',70003),('valid',None)])
def test_result_is_strictly_validated(case,code):
    rows = [dict(indicator='alt', normalized_value=55, normalized_unit='U/L', corrected=dict(name='丙氨酸氨基转移酶',flag='high'))]
    payload = agent.agent_payload(rows, [], '40_64', uuid4())
    result = json.loads(good_result(payload))
    if case == 'unsafe':
        result['summary'] = '你患有肝炎'
    if case == 'risk':
        result['risk_level'] = 'info'
    if case == 'empty':
        result['evidence'] = []
    text = '{"summary":"broken",' if case == 'invalid' else json.dumps(result)
    if code:
        with pytest.raises(ApiError) as exc:
            agent.validate_result(text, payload)
        assert exc.value.code == code
    else:
        assert agent.validate_result(text, payload) == result



@pytest.mark.parametrize('case,code', [('timeout',70002),('empty',70003),('not_retrieved',70003),
    ('invalid',70004),('disabled',70001),('truncated',70001),('valid',None),
    ('final_reply',None),('missing_final_reply',70004)])
def test_agent_transport_contract(monkeypatch, case, code):
    from app.core.config import Settings

    payload = {'evidence': [{'source_id': 'example'}]}

    def handler(request):
        assert request.url.path == '/runtimes/agent-arts-report/invocations'
        assert request.headers['X-Invoke-Mode'] == 'published'
        UUID(request.headers['X-Hw-Agentarts-Session-Id'])
        assert json.loads(request.content) == {'inputs': {'report_payload': json.dumps(payload)}}
        if case == 'timeout':
            raise httpx.ReadTimeout('synthetic timeout', request=request)
        outputs = {'knowledge_hit': case != 'empty', 'result': '{}',
                   'retrieved_source_ids': '[]' if case == 'not_retrieved' else '["example"]'}
        terminal_outputs = {'user_fields': outputs}
        if case == 'final_reply':
            terminal_outputs = {'responseContent': '{"summary":"合成回复"}', 'user_fields': {}}
        finish = {'event':'workflow_finished', 'data':{'status':{'desc':'succeeded','code':1},
                   'outputs': terminal_outputs}}
        text = 'data: {"event":"message","data":{"reasoning_content":"synthetic hidden token"}}\n\n'
        if case == 'invalid':
            text += 'data: {"wrong"\n\n'
        elif case != 'truncated':
            text += f'data: {json.dumps(finish)}\n\n'
        return httpx.Response(200, headers={'Content-Type': 'text/event-stream'}, text=text)

    client_class = httpx.AsyncClient
    monkeypatch.setattr(agent.httpx, 'AsyncClient', lambda **kwargs: client_class(transport=httpx.MockTransport(handler), **kwargs))
    settings = Settings(agentarts_mode='disabled' if case == 'disabled' else 'live',
                        agentarts_base_url='https://agentarts.example', agentarts_runtime_name='agent-arts-report',
                        agentarts_api_key='synthetic-key')
    def invoke():
        if case in ('final_reply', 'missing_final_reply'):
            return agent.invoke_workflow(settings, {'report_payload': json.dumps(payload)},
                                         runtime_name='agent-arts-report', api_key='synthetic-key',
                                         timeout=1, final_reply=True)
        return agent.invoke(settings, payload)

    if code:
        with pytest.raises(ApiError) as exc:
            invoke()
        assert exc.value.code == code
    else:
        assert invoke() == ('{"summary":"合成回复"}' if case == 'final_reply' else '{}')


@pytest.mark.parametrize('bound,event,data,code', [
    (True, 'exception', {'error_code': 'FAMWELL_ACCESS_DENIED'}, 20002),
    (False, 'exception', {'error_code': 'FAMWELL_ACCESS_DENIED'}, 70001),
    (True, 'exception', {'error_code': 101924, 'message': 'FAMWELL_ACCESS_DENIED'}, 70001),
    (True, 'node_wait', {'error_code': 'FAMWELL_ACCESS_DENIED'}, 70001),
])
def test_published_task_only_trusts_structured_access_denial(monkeypatch, bound, event, data, code):
    from app.core.config import Settings

    def handler(request):
        text = 'data: ' + json.dumps({'event': event, 'data': data}) + '\n\n'
        return httpx.Response(200, headers={'Content-Type': 'text/event-stream'}, text=text)

    client_class = httpx.AsyncClient
    monkeypatch.setattr(agent.httpx, 'AsyncClient', lambda **kwargs: client_class(
        transport=httpx.MockTransport(handler), **kwargs))
    inputs = {'report_payload': '{}'}
    if bound:
        inputs.update(member_id=str(uuid4()), task_context='synthetic-binding')
    with pytest.raises(ApiError) as exc:
        agent.invoke_workflow(Settings(agentarts_base_url='https://agentarts.example'), inputs,
                              runtime_name='agent-arts-report', api_key='synthetic-key', timeout=1)
    assert exc.value.code == code


@pytest.mark.parametrize('stall_after_headers', [False, True])
def test_agent_transport_bounds_entire_stream(monkeypatch, stall_after_headers):
    import asyncio

    from app.core.config import Settings

    class StalledBody(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b'data: {"event":"workflow_started"}\n\n'
            await asyncio.Event().wait()

    async def handler(request):
        if not stall_after_headers:
            await asyncio.Event().wait()
        return httpx.Response(200, headers={'Content-Type': 'text/event-stream'}, stream=StalledBody())

    client_class = httpx.AsyncClient
    monkeypatch.setattr(agent.httpx, 'AsyncClient',
                        lambda **kwargs: client_class(transport=httpx.MockTransport(handler), **kwargs))
    with pytest.raises(ApiError) as exc:
        agent.invoke_workflow(Settings(agentarts_base_url='https://agentarts.example'), {},
                              runtime_name='report', api_key='synthetic-key', timeout=0.1)
    assert exc.value.code == 70002


@pytest.fixture
def report_env(env, monkeypatch):
    client, engine, versions, settings = env
    if not os.getenv('STAGE03_TEST_OBJECT_STORAGE'):
        pytest.skip('Provision a disposable MinIO bucket and set STAGE03_TEST_OBJECT_STORAGE=1')
    assert settings.object_storage_bucket.endswith('-test')
    monkeypatch.setattr('app.api.reports.enqueue', lambda *_: None)
    yield env
    # Only remove specific UUID objects created by these tests in the disposable bucket.
    with Session(engine) as db:
        from app.models.family import reports
        keys = db.scalars(select(reports.c.private_object_key).where(reports.c.private_object_key.is_not(None))).all()
    with s3_client(settings) as client:
        for key in keys:
            client.delete_object(Bucket=settings.object_storage_bucket, Key=key)


def upload(env, filenames, user=FATHER_USER):
    files = [('files', (filename, data, 'application/octet-stream')) for filename, data in filenames]
    return call(env, user, 'POST', '/reports/upload', data={'family_id': str(ZHANG), 'member_id': str(FATHER)}, files=files)


def prepare_corrections(detail, expected):
    units = {'umol/L': 'μmol/L'}
    assert detail['page_count'] == expected['page_count']
    want = {(row['raw_name'].casefold(),row['page']): row for row in expected['report_items']}
    rows = []
    for detected in detail['fields']:
        key = (detected['raw_name'].casefold(), detected['page'])
        target = want.pop(key)
        assert detected['bbox'] and detected['source_position']['page'] == target['page']
        rows.append(dict(field_id=detected['field_id'], value=target['value'],
                         unit=units.get(target['unit'], target['unit']), reference_range=target['reference_range']))
    assert not want, f'missing OCR items: {want}'
    return dict(report_date=expected['report_date'], fields=rows)


def test_three_layouts_confirmation_and_dashboard(report_env, monkeypatch):
    live_agent = os.getenv('STAGE03_LIVE_AGENTARTS') == '1'
    if not os.getenv('STAGE03_LIVE_OCR'):
        if live_agent:
            pytest.fail('Live report acceptance requires STAGE03_LIVE_OCR=1')
        pytest.skip('Set STAGE03_LIVE_OCR=1 and run the PaddleOCR service')
    env = report_env
    _, engine, _, settings = env
    if live_agent:
        if not (settings.agentarts_mode == 'live' and settings.agentarts_base_url
                and settings.agentarts_runtime_name and settings.agentarts_api_key.get_secret_value()):
            pytest.fail('Configure the published AgentArts runtime and inject its API key before live acceptance')
    else:
        monkeypatch.setattr(agent, 'invoke', lambda _settings, payload: good_result(payload))
    for index, (filename, expected) in enumerate(EXPECTED.items()):
        task = checked(upload(env, [(filename, (SAMPLES / filename).read_bytes())]), 202, operation='upload_report')['items'][0]
        report_id, task_id = task['report_id'], task['task_id']
        base = f'/reports/{report_id}'
        checked(call(env, WANG_USER, 'GET', base), 403, 20002)
        checked(call(env, WANG_USER, 'GET', f'/agent/tasks/{task_id}/events'), 403, 20002)
        worker.run_job(settings, UUID(report_id))
        detail = checked(call(env, FATHER_USER, 'GET', base), operation='get_report')
        assert detail['status'] == 'need_confirmation', detail
        for page in range(1, expected['page_count']+1):
            preview = call(env, SON_USER, 'GET', f'{base}/preview/{page}')
            assert preview.status_code == 200 and preview.headers['content-type'] == 'image/png'
            assert Image.open(BytesIO(preview.content)).format == 'PNG'
        checked(call(env, SON_USER, 'POST', f'{base}/confirm', json=prepare_corrections(detail, expected)), 403, 20002)
        stream = call(env, FATHER_USER, 'GET', f'/agent/tasks/{task_id}/events')
        assert 'event: progress' in stream.text and 'need_confirmation' in stream.text
        before = checked(call(env, FATHER_USER, 'GET', f'{base}/trends'), operation='get_report_trends')
        assert before['items'] == []
        profile_vm = checked(call(env, FATHER_USER, 'GET', f'/families/{ZHANG}/dashboard'))
        assert not any(row['report_id'] == report_id for row in profile_vm['latest_reports'])
        corrections = prepare_corrections(detail, expected)
        bad = {**corrections, 'fields': [{**corrections['fields'][0], 'unit': 'mL'}, *corrections['fields'][1:]]}
        checked(call(env, FATHER_USER, 'POST', f'{base}/confirm', json=bad), 422, 30004, operation='confirm_report')
        approved = checked(call(env, FATHER_USER, 'POST', f'{base}/confirm', json=corrections), operation='confirm_report')
        assert approved['status'] == 'processing' and approved['confirmed']
        with Session(engine) as db:
            rows = db.execute(select(confirmed_report_items).where(confirmed_report_items.c.report_id==UUID(report_id))).all()
            assert len(rows) == len(corrections['fields']) and all(row.confirmed_by == FATHER_USER for row in rows)
            assert all('value' in row.original and 'value' in row.corrected for row in rows)
            key = db.execute(select(report_jobs.c.digest).where(report_jobs.c.report_id==UUID(report_id))).scalar_one()
            assert len(key) == 64
        checked(call(env, FATHER_USER, 'POST', f'{base}/confirm', json=corrections), 409, 30001)
        worker.run_job(settings, UUID(report_id))
        completed = checked(call(env, FATHER_USER, 'GET', f'/agent/tasks/{task_id}'), operation='get_agent_task')
        assert completed['status'] == 'completed', (filename, completed.get('failure'))
        assert completed['result']['evidence'] and completed['progress'] == 100
        terminal = call(env, FATHER_USER, 'GET', f'/agent/tasks/{task_id}/events')
        assert 'event: completed' in terminal.text
        trends = checked(call(env, FATHER_USER, 'GET', f'{base}/trends'), operation='get_report_trends')['items']
        alt = next(row for row in trends if row['indicator'] == 'alt')
        assert alt['consecutive_out_of_range'] == index + 1
        assert alt['yoy_change'] == (5 if index else None)
        followups = checked(call(env, FATHER_USER, 'GET', f'/follow-ups?member_id={FATHER}'), operation='list_follow_ups')
        suggestions = [row for row in followups['items'] if row.get('report_id') == report_id]
        assert len(suggestions) == bool(index)
        for suggestion in suggestions:
            assert suggestion['status'] == 'suggested'
            checked(call(env, FATHER_USER, 'PATCH', f"/follow-ups/{suggestion['id']}", json={'status':'pending'}), operation='update_follow_up')
        visible_followups = {row['id'] for row in suggestions}
        if index == 0:
            # First report has no qualifying history. The user can still create a follow-up manually.
            from datetime import timedelta

            manual = checked(call(env, FATHER_USER, 'POST', '/follow-ups', json={
                'family_id': str(ZHANG), 'member_id': str(FATHER), 'report_id': report_id,
                'title': '携带体检资料咨询复查安排', 'due_at': (utc_now() + timedelta(days=30)).isoformat(),
            }), 201, operation='create_follow_up')
            assert manual['report_id'] == report_id and manual['status'] == 'pending'
            visible_followups.add(manual['id'])
        questions = checked(call(env, FATHER_USER, 'GET', f'{base}/visit-questions'), operation='get_report_visit_questions')
        assert questions['items'] and not questions['confirmed']
        checked(call(env, FATHER_USER, 'PATCH', f'{base}/visit-questions',
            json={'items':['复查前需要带哪些检查资料？'],'confirmed':True}), operation='update_report_visit_questions')
        dashboard = checked(call(env, FATHER_USER, 'GET', f'/families/{ZHANG}/dashboard'), operation='get_dashboard')
        assert any(row['report_id'] == report_id for row in dashboard['latest_reports'])
        assert visible_followups <= {row['id'] for row in dashboard['follow_ups']}
    with Session(engine) as db, db.begin():
        db.execute(update(grants).where(grants.c.id == demo_id(15)).values(revoked_at=utc_now()))
    checked(call(env, SON_USER, 'GET', f'{base}/preview/1'), 403, 20002)
    checked(call(env, SON_USER, 'GET', f'/agent/tasks/{task_id}/events'), 403, 20002)


def test_upload_boundaries_duplicates_and_private_bucket(report_env):
    env = report_env
    image = (SAMPLES / 'single_column.png').read_bytes()
    checked(upload(env, [('syntax.jpg', b'<script>test</script>')]), 415, 80001, operation='upload_report')
    checked(upload(env, [('test.pdf', pdf('script'))]), 415, 80003, operation='upload_report')
    checked(upload(env, [('test.pdf', pdf('attachment'))]), 415, 80003, operation='upload_report')
    checked(upload(env, [('too_big.png', b'x'*(20*1024**2+1))]), 413, 80002, operation='upload_report')
    checked(upload(env, [('many.png', image)]*11), 413, 80002, operation='upload_report')
    checked(upload(env, [('dupe.png', image)]*2), 409, 30003, operation='upload_report')
    checked(upload(env, [('test.png', image)], SON_USER), 403, 20002)
    item = checked(upload(env, [('mislabeled.pdf', image)]), 202, operation='upload_report')['items'][0]
    checked(upload(env, [('duplicate.jpg', image)]), 409, 30003, operation='upload_report')
    from app.models.family import reports
    with Session(env[1]) as db:
        key = db.scalar(select(reports.c.private_object_key).where(reports.c.id==UUID(item['report_id'])))
    assert str(UUID(key)) == key
    settings = env[3]
    response = httpx.get(f'{settings.object_storage_endpoint}/{settings.object_storage_bucket}/{key}')
    assert response.status_code == 403
    checked(call(env, WANG_USER, 'GET', f"/reports/{item['report_id']}/preview/1"), 403, 20002)


@pytest.mark.parametrize('code',[70001,70002,70003,70004])
def test_confirmed_values_survive_interpretation_failure_and_retry(report_env, monkeypatch, code):
    env = report_env
    image = (SAMPLES / 'single_column.png').read_bytes()
    monkeypatch.setattr(worker, 'ocr', lambda *_: parse([[Token('ALT | 55 | U/L | 7-40', (.05,.1,.3,.2), .9)]]))
    def fail(*_):
        if code == 70004:
            return '```json bad ```'
        raise ApiError(code)
    monkeypatch.setattr(agent, 'invoke', fail)
    item = checked(upload(env, [('report.png', image)]), 202)['items'][0]
    settings = env[3]
    report_id = UUID(item['report_id'])
    path = f'/reports/{report_id}'
    worker.run_job(settings, report_id)
    field = checked(call(env, FATHER_USER, 'GET', path))['fields'][0]
    body = dict(report_date='2024-11-20', fields=[dict(field_id=field['field_id'], value=59, unit='U/L')])
    checked(call(env, FATHER_USER, 'POST', f'{path}/confirm', json=body))
    worker.run_job(settings, report_id)
    failed = checked(call(env, FATHER_USER, 'GET', path), operation='get_report')
    assert failed['status'] == 'failed' and failed['failure']['code'] == code and failed['confirmed']
    assert failed['fields'][0]['value'] == 59
    events = call(env, FATHER_USER, 'GET', f"/agent/tasks/{item['task_id']}/events")
    assert 'event: failed' in events.text
    monkeypatch.setattr(agent, 'invoke', lambda _settings, payload: good_result(payload))
    checked(call(env, FATHER_USER, 'POST', f'{path}/retry'), 202, operation='retry_report')
    worker.run_job(settings, report_id)
    assert checked(call(env, FATHER_USER, 'GET', path))['status'] == 'completed'



@pytest.mark.parametrize('mode, first_code, first_elapsed, retry_code, expected_calls, final_code', [
    ('live', 70001, 4, None, [None, 6], None),
    ('live', 70001, 4, 70001, [None, 6], 70001),
    ('live', 70001, 10, None, [None], 70001),
    ('live', 70002, 4, None, [None], 70002),
    ('live', 70003, 4, None, [None], 70003),
    ('live', 70004, 4, None, [None], 70004),
    ('disabled', 70001, 4, None, [None], 70001),
])
def test_interpret_report_retries_only_unavailable_live_service_within_budget(
    monkeypatch, mode, first_code, first_elapsed, retry_code, expected_calls, final_code,
):
    from app.core.config import Settings

    settings = Settings(agentarts_mode=mode, agentarts_timeout_seconds=10)
    payload = {'trace_id': str(uuid4())}
    calls = []
    clock = iter([100, 100 + first_elapsed])
    monkeypatch.setattr(worker, 'monotonic', lambda: next(clock))

    def invoke(supplied_settings, supplied_payload, *, timeout_seconds=None):
        assert supplied_settings is settings and supplied_payload is payload
        calls.append(timeout_seconds)
        if len(calls) == 1:
            raise ApiError(first_code)
        if retry_code:
            raise ApiError(retry_code)
        return 'synthetic reply'

    def validate(output, supplied_payload):
        assert output == 'synthetic reply' and supplied_payload is payload
        return {'trace_id': payload['trace_id']}

    monkeypatch.setattr(agent, 'invoke', invoke)
    monkeypatch.setattr(agent, 'validate_result', validate)
    if final_code is None:
        assert worker.interpret_report(settings, payload) == {'trace_id': payload['trace_id']}
    else:
        with pytest.raises(ApiError) as error:
            worker.interpret_report(settings, payload)
        assert error.value.code == final_code
    assert calls == expected_calls


def test_agentarts_workflow_source_guard():
    from agentarts.report_retrieval import main

    liver = '5f4ddd44-29f7-56eb-938f-a4a410c924cf'
    glucose = '908bbd6f-4daf-5540-83ff-1db7aa4e199a'
    payload = json.dumps({'evidence': [{'source_id': liver}, {'source_id': glucose}]})
    matching = {'document_name': 'report_reference.md', 'score': 1,
                'content': f'## 试验\n来源标识 {liver}\n说明\n来源标识 {glucose}\n说明'}
    assert main({'report_payload': payload, 'hits_liver': [matching]}) == {
        'knowledge_hit': True, 'retrieved_source_ids': json.dumps(sorted([liver, glucose])),
        'knowledge_context': matching['content'],
    }
    for hit in ({**matching, 'score': 0}, {**matching, 'document_name': 'unrelated.md'},
                {**matching, 'content': f'来源标识 {liver}\n附注 {glucose}'}):
        assert not main({'report_payload': payload, 'hits_liver': [hit]})['knowledge_hit']
    assert not main({'report_payload': payload, 'hits_liver': []})['knowledge_hit']
    first, second = matching['content'].split('\n来源标识 ' + glucose, maxsplit=1)
    separate = main({'report_payload': payload, 'hits_liver': [{**matching, 'content': first}],
                     'hits_glucose': [{**matching, 'content': '来源标识 ' + glucose + second}]})
    assert separate['knowledge_hit'] and json.loads(separate['retrieved_source_ids']) == sorted([liver, glucose])

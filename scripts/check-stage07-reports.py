"""Verify three synthetic reports with an explicitly expected Agent mode through Nginx."""
import argparse
import json
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path
from time import monotonic, sleep

import httpx

FAMILY = '00000000-0000-4000-8000-000000000001'
MEMBER = '00000000-0000-4000-8000-000000000002'
FIXTURES = Path(__file__).resolve().parents[1] / 'test_data/reports'


def call(client, method, path, expected=200, **kwargs):
    response = client.request(method, path, **kwargs)
    if path == 'auth/login' and response.status_code == 429:
        sleep(int(response.headers.get('retry-after', '60')))
        response = client.request(method, path, **kwargs)
    assert response.status_code == expected, (method, path, response.status_code)
    body = response.json()
    assert body['code'] == 0 and '_mock' not in body and body['request_id']
    return body['data']


def wait_for(client, path, expected_status):
    deadline = monotonic() + 170
    while monotonic() < deadline:
        data = call(client, 'GET', path)
        if data['status'] == expected_status:
            return data
        if data['status'] in {'failed', 'completed'}:
            failure = data.get('failure') or {}
            raise AssertionError(f'{path}: expected {expected_status}, got {data["status"]} (code={failure.get("code")})')
        sleep(0.4)
    raise TimeoutError(path)


def check_live_followup(client, report_id, should_suggest):
    follow_ups = call(client, 'GET', 'follow-ups', params={'member_id': MEMBER, 'page_size': 100})['items']
    suggestions = [item for item in follow_ups if item.get('report_id') == report_id]
    assert bool(suggestions) == should_suggest
    if not suggestions:
        task = call(client, 'POST', 'follow-ups', 201, json={
            'family_id': FAMILY, 'member_id': MEMBER, 'report_id': report_id,
            'title': '合成联调复查任务', 'due_at': (datetime.now(UTC) + timedelta(days=2)).isoformat(),
        })
        assert task['report_id'] == report_id and task['status'] == 'pending'
        return {task['id']}
    for item in suggestions:
        assert item['status'] == 'suggested'
        task = call(client, 'PATCH', f"follow-ups/{item['id']}", json={'status': 'pending'})
        assert task['report_id'] == report_id and task['status'] == 'pending'
    return {item['id'] for item in suggestions}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--agent-mode', choices=('disabled', 'live'), default='disabled',
                     help='expected runtime mode, configure the report worker before running')
    cli.add_argument('--out', type=Path, help='also save the evidence JSON to this file')
    args = cli.parse_args()
    manifest = json.loads((FIXTURES / 'expected.json').read_text(encoding='utf-8'))
    port = int(os.environ.get('STAGE07_WEB_PORT', '18707'))
    with httpx.Client(base_url=f'http://127.0.0.1:{port}/api/v1/', timeout=35, trust_env=False) as client:
        login = call(client, 'POST', 'auth/login', json={
            'username': 'zhangjianguo', 'password': os.environ['STAGE07_DEMO_PASSWORD'],
        })
        client.headers['Authorization'] = f"Bearer {login['access_token']}"
        assert client.get('mock/get_dashboard.json').status_code == 404
        evidence = []
        for filename, target in sorted(manifest.items(), key=lambda item: item[1]['report_date']):
            with (FIXTURES / filename).open('rb') as sample:
                report = call(client, 'POST', 'reports/upload', 202, data={'member_id': MEMBER, 'family_id': FAMILY},
                              files={'files': (filename, sample)})['items'][0]
            path = f"reports/{report['report_id']}"
            draft = wait_for(client, path, 'need_confirmation')
            assert not draft['confirmed'] and draft['page_count'] == target['page_count']
            expected_items = {(item['raw_name'].casefold(), item['page']): item for item in target['report_items']}
            corrections = []
            for field in draft['fields']:
                expected = expected_items.pop((field['raw_name'].casefold(), field['page']))
                assert field['bbox'] and field['source_position']['page'] == expected['page']
                assert field['value'] == expected['value'] and field['confidence'] is not None
                unit = 'μmol/L' if expected['unit'] == 'umol/L' else expected['unit']
                corrections.append(dict(field_id=field['field_id'], value=expected['value'], unit=unit,
                                        reference_range=expected['reference_range']))
            assert not expected_items
            confirmed_at = monotonic()
            call(client, 'POST', f'{path}/confirm', json={'report_date': target['report_date'], 'fields': corrections})
            expected_terminal = 'completed' if args.agent_mode == 'live' else 'failed'
            detail = wait_for(client, path, expected_terminal)
            agent_elapsed_ms = round((monotonic() - confirmed_at) * 1000, 2)
            assert detail['confirmed'] and len(detail['fields']) == len(corrections)
            assert all(field['source_position']['page'] == field['page'] for field in detail['fields'])
            trends = call(client, 'GET', f'{path}/trends')['items']
            alt = next(trend for trend in trends if trend['indicator'] == 'alt')
            assert all(point['unit'] == 'U/L' for point in alt['points'])
            record = dict(fixture=filename, page_count=draft['page_count'], ocr_fields=len(corrections),
                          year_points=len(alt['points']), confirmed=detail['confirmed'], agent_status=detail['status'])
            if args.agent_mode == 'live':
                assert detail['failure'] is None
                task = call(client, 'GET', f"agent/tasks/{detail['task_id']}")
                assert task['workflow'] == 'report_to_followup' and task['status'] == 'completed'
                result = task['result']
                assert result['summary'] and result['trace_id'] == task['trace_id']
                assert result['evidence'] and all(
                    source['source_id'] and source['title'] and source['section'] and source['excerpt']
                    for source in result['evidence']
                )
                questions = call(client, 'GET', f'{path}/visit-questions')
                assert questions['items'] and not questions['confirmed']
                linked_ids = check_live_followup(client, report['report_id'], len(evidence) > 0)
                dashboard = call(client, 'GET', f'families/{FAMILY}/dashboard')
                assert linked_ids <= {item['id'] for item in dashboard['follow_ups']}
                record.update(evidence_count=len(result['evidence']), linked_followups=len(linked_ids),
                              agent_elapsed_ms=agent_elapsed_ms)
            else:
                assert detail['failure']['code'] == 70001
                record.update(agent_code=70001)
            evidence.append(record)
        assert [item['year_points'] for item in evidence] == [1, 2, 3]
        if args.agent_mode == 'disabled':
            task = call(client, 'POST', 'follow-ups', 201, json={'family_id': FAMILY, 'member_id': MEMBER,
                        'title': '合成联调复查任务', 'due_at': (datetime.now(UTC) + timedelta(days=2)).isoformat()})
            dashboard = call(client, 'GET', f'families/{FAMILY}/dashboard')
            assert any(item['id'] == task['id'] for item in dashboard['follow_ups'])
        output = json.dumps({'expected_agent_mode': args.agent_mode, 'fixtures': evidence,
                             'manual_followup_on_dashboard': True}, indent=2)
        if args.out is not None:
            args.out.write_text(output + '\n', encoding='utf-8')
        print(output)


if __name__ == '__main__':
    main()

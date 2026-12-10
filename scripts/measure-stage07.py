"""Measure the isolated Stage 7 demo through Nginx, with per-sample outcomes."""
import argparse
from collections import defaultdict
from datetime import datetime, timedelta
from io import BytesIO
import json
from math import ceil
import os
from pathlib import Path
from time import perf_counter, sleep
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
from PIL import Image, PngImagePlugin

FAMILY = '00000000-0000-4000-8000-000000000001'
MEMBER = '00000000-0000-4000-8000-000000000002'
FIXTURE = Path(__file__).resolve().parents[1] / 'test_data/reports/single_column.png'


class SampleError(Exception):
    pass


def call(client, method, path, expected=200, **kwargs):
    response = client.request(method, path, **kwargs)
    if response.status_code != expected:
        raise SampleError(f'http_{response.status_code}')
    body = response.json()
    if body.get('code') != 0 or '_mock' in body or not body.get('request_id'):
        raise SampleError('invalid_envelope')
    return body['data']


def await_terminal(client, path, success, deadline):
    while perf_counter() < deadline:
        data = call(client, 'GET', path)
        if data['status'] == success:
            return data
        if data['status'] == 'failed':
            raise SampleError(f"failed_{(data['failure'] or {}).get('code', 'unknown')}")
        sleep(0.2)
    raise SampleError('poll_timeout')


def record(samples, key, start, operation):
    try:
        data = operation()
    except (SampleError, httpx.RequestError, ValueError, KeyError) as exc:
        outcome = str(exc) if isinstance(exc, SampleError) else type(exc).__name__
        samples[key].append({'elapsed_ms': round((perf_counter() - start) * 1000, 2), 'outcome': outcome})
        return None
    samples[key].append({'elapsed_ms': round((perf_counter() - start) * 1000, 2), 'outcome': 'ok'})
    return data


def summary(rows):
    success = sorted(row['elapsed_ms'] for row in rows if row['outcome'] == 'ok')
    result = {'n': len(rows), 'ok': len(success), 'p50_ms': None, 'p95_ms': None, 'samples': rows}
    if success:
        result.update(p50_ms=success[ceil(len(success) * 0.50) - 1], p95_ms=success[ceil(len(success) * 0.95) - 1])
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=18707)
    parser.add_argument('--samples', type=int, default=20, choices=range(2, 26), metavar='2..25')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    local_now = datetime.now(ZoneInfo('Asia/Shanghai'))
    week = local_now.date() - timedelta(days=local_now.weekday())
    samples = defaultdict(list)
    with httpx.Client(base_url=f'http://127.0.0.1:{args.port}/api/v1/', timeout=35, trust_env=False) as client:
        session = call(client, 'POST', 'auth/login', json={
            'username': 'zhangjianguo', 'password': os.environ['STAGE07_DEMO_PASSWORD'],
        })
        client.headers['Authorization'] = f"Bearer {session['access_token']}"
        metric = call(client, 'GET', 'metrics', params={'member_id': MEMBER, 'type': 'heart_rate'})['items'][0]
        readings = {
            'dashboard': (f'families/{FAMILY}/dashboard', {}),
            'trend': ('metrics/trends', {'member_id': MEMBER, 'type': 'heart_rate'}),
            'weekly': ('reports/weekly', {'member_id': MEMBER, 'week': week.isoformat()}),
        }
        for _ in range(2):
            for path, params in readings.values():
                call(client, 'GET', path, params=params)
        for i in range(args.samples):
            for name, (path, params) in readings.items():
                record(samples, name, perf_counter(), lambda: call(client, 'GET', path, params=params))
            task_body = {'family_id': FAMILY, 'member_id': MEMBER, 'workflow': 'metric_to_visit_prep',
                         'input': {'metric_id': metric['metric_id']}}
            start = perf_counter()
            task = record(samples, 'agent_submit', start,
                          lambda: call(client, 'POST', 'agent/tasks', 202, json=task_body))
            if task is not None:
                record(samples, 'agent_total', start, lambda: await_terminal(
                    client, f"agent/tasks/{task['task_id']}", 'completed', start + 75))
            else:
                samples['agent_total'].append({'elapsed_ms': None, 'outcome': 'submit_failed'})
            # Change PNG metadata only. Unique content avoids the duplicate-upload shortcut.
            payload = BytesIO()
            metadata = PngImagePlugin.PngInfo()
            metadata.add_text('Synthetic fixture sample', str(uuid4()))
            with Image.open(FIXTURE) as image:
                image.save(payload, format='PNG', pnginfo=metadata)
            uploaded = record(samples, 'upload', perf_counter(), lambda: call(
                client, 'POST', 'reports/upload', 202, data={'family_id': FAMILY, 'member_id': MEMBER},
                files={'files': (f'stage07-synthetic-{i:02}.png', payload.getvalue(), 'image/png')}))
            if uploaded is not None:
                ocr_start = perf_counter()
                record(samples, 'ocr', ocr_start, lambda: await_terminal(
                    client, f"reports/{uploaded['items'][0]['report_id']}", 'need_confirmation', ocr_start + 175))
            else:
                samples['ocr'].append({'elapsed_ms': None, 'outcome': 'upload_failed'})
    report = {'started_at': local_now.isoformat(timespec='seconds'), 'concurrency': 1, 'poll_interval_ms': 200,
              'warmups_read_only': 2, 'metrics': {name: summary(values) for name, values in samples.items()}}
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for name, group in report['metrics'].items():
        print(name, {key: value for key, value in group.items() if key != 'samples'})
    return int(any(group['ok'] != group['n'] for group in report['metrics'].values()))


if __name__ == '__main__':
    raise SystemExit(main())

"""Prepare one due synthetic medication check-in through the Stage 7 API."""
import argparse
from datetime import datetime, timedelta
import os
from time import monotonic, sleep
from zoneinfo import ZoneInfo

import httpx

FAMILY = '00000000-0000-4000-8000-000000000001'
MEMBER = '00000000-0000-4000-8000-000000000002'
FIXTURE_DRUG = '00000000-0000-4000-8000-000000002101'
SHANGHAI = ZoneInfo('Asia/Shanghai')


def call(client, method, path, status=200, **kwargs):
    response = client.request(method, path, **kwargs)
    body = response.json()
    if response.status_code != status or body.get('code') != 0 or not body.get('request_id'):
        raise SystemExit(f'{method} {path}: HTTP {response.status_code}, code {body.get("code")}')
    return body['data']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=18707)
    args = parser.parse_args()
    now = datetime.now(SHANGHAI)
    slot = (now + timedelta(minutes=2)).replace(second=0, microsecond=0)
    if slot.date() != now.date():
        raise SystemExit('Run after Shanghai midnight so the fixture is due today.')
    with httpx.Client(base_url=f'http://127.0.0.1:{args.port}/api/v1/', timeout=10, trust_env=False) as client:
        session = call(client, 'POST', 'auth/login', json={
            'username': 'zhangjianguo', 'password': os.environ['STAGE07_DEMO_PASSWORD'],
        })
        client.headers['Authorization'] = f"Bearer {session['access_token']}"
        orders = call(client, 'GET', 'medications', params={'member_id': MEMBER, 'page_size': 100})['items']
        if any(order.get('drug_id') == FIXTURE_DRUG and order['order_status'] in ('draft', 'confirmed') for order in orders):
            raise SystemExit('A matching draft or confirmed fixture already exists. Reuse it or reset the demo.')
        # Values from the synthetic medication E2E fixture. No real prescription is involved.
        order = call(client, 'POST', 'medications', 201, json={
            'family_id': FAMILY, 'member_id': MEMBER, 'drug_id': FIXTURE_DRUG,
            'source': 'manual', 'doctor': '合成医嘱医生（演示）', 'issued_on': now.date().isoformat(),
            'dose_value': 2.5, 'unit': 'mg', 'frequency': 1, 'route': '口服',
            'course_start': now.date().isoformat(), 'course_end': now.date().isoformat(),
            'daily_times': [slot.strftime('%H:%M')], 'special_populations': [],
        })
        confirmed = call(client, 'POST', f"medication-orders/{order['order_id']}/confirm", json={
            'instruction_confirmed': True, 'days': 1,
        })
        if confirmed['order_status'] != 'confirmed' or not (confirmed.get('screening') or {}).get('screening_id'):
            raise SystemExit('Synthetic fixture confirmation or screening did not complete.')
        print(f'Synthetic plan confirmed. Due at {slot:%H:%M} Asia/Shanghai.', flush=True)
        deadline = monotonic() + max(0, (slot - datetime.now(SHANGHAI)).total_seconds()) + 15
        while monotonic() < deadline:
            plans = call(client, 'GET', f'medication-plans/{MEMBER}', params={'page_size': 100})['items']
            if any(plan['order_id'] == order['order_id'] and plan['can_checkin'] for plan in plans):
                print('Stage 7 API: can_checkin=true. Ready for the rehearsal.')
                return
            sleep(2)
        raise SystemExit('The confirmed synthetic plan did not become eligible for check-in.')


if __name__ == '__main__':
    main()

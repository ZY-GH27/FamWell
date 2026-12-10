"""Backend-bound comparison in the isolated school backend process."""
from collections import deque
from datetime import timedelta
from time import monotonic, sleep
from unittest.mock import patch
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.demo import FATHER_USER
from app.core.security import ApiError, engine_for, read_token, utc_now
from app.main import create_app
from app.models.family import audit_logs, families, refresh_sessions, users
from app.orchestration import pipeline, worker


class BoundComparison:
    """Use the real API, permission checks, task lease and MCP signer for each case."""

    def __init__(self, settings, *, max_attempts=2):
        if settings.app_env not in ('development', 'test') or not settings.demo_enabled:
            raise ValueError('Backend-bound evaluation requires the isolated demo backend.')
        self.max_attempts = max_attempts
        self.settings = settings
        self.engine = engine_for(settings)
        self.client = TestClient(create_app(settings), client=('127.0.0.66', 50000))
        self.refresh_id = None
        self.refresh_token = None
        self.refresh_at = 0
        self.submission_times = deque(maxlen=28)

    def close(self):
        try:
            if self.refresh_id:
                with Session(self.engine) as db, db.begin():
                    db.execute(delete(refresh_sessions).where(refresh_sessions.c.id == self.refresh_id,
                                                               refresh_sessions.c.user_id == FATHER_USER))
        finally:
            self.client.close()

    def api(self, method, path, status, **kwargs):
        response = self.client.request(method, f'/api/v1{path}', **kwargs)
        body = response.json()
        if response.status_code != status or body.get('code') != 0:
            raise ApiError(body['code'] if type(body.get('code')) is int and body['code'] else 10005)
        return body['data']

    def login(self):
        with Session(self.engine) as db:
            actor = db.execute(select(users.c.is_demo, users.c.is_demo_admin).where(
                users.c.id == FATHER_USER, users.c.username == 'zhangjianguo')).one_or_none()
            if actor is None or not actor.is_demo or actor.is_demo_admin:
                raise ValueError('The expected synthetic evaluator account is unavailable.')
        session = self.api('POST', '/auth/login', 200, json={
            'username': 'zhangjianguo', 'password': self.settings.demo_password.get_secret_value()})
        self.bind_session(session)
        if UUID(self.api('GET', '/me', 200)['user_id']) != FATHER_USER:
            raise ValueError('The synthetic evaluator account did not match.')

    def bind_session(self, session):
        self.refresh_token = session['refresh_token']
        self.refresh_id = read_token(self.settings, self.refresh_token, 'refresh', 20004)['jti']
        self.refresh_at = monotonic() + session['expires_in'] - 300
        self.client.headers['Authorization'] = f"Bearer {session['access_token']}"

    def run(self, row, variant, condition, observation):
        case, kind, value, unit, _, _, _, history = row
        if monotonic() >= self.refresh_at:
            self.bind_session(self.api('POST', '/auth/refresh', 200, json={'refresh_token': self.refresh_token}))
        family_name = f'STEP06-EVAL-{case}-{uuid4().hex}'
        family_id = UUID(self.api('POST', '/families', 201, json={'name': family_name})['family_id'])
        try:
            members = self.api('GET', f'/families/{family_id}/members', 200)['items']
            member_id = next(member['member_id'] for member in members if UUID(member['user_id']) == FATHER_USER)
            as_of = utc_now() - timedelta(minutes=1)

            def record(point, when, is_current):
                metric = self.api('POST', '/metrics', 201, json={
                    'family_id': str(family_id), 'member_id': member_id, 'metric_name': f'合成 {case}',
                    'type': kind, 'value': point, 'unit': unit, 'measured_at': when.isoformat(),
                    'measurement_condition': {**condition, 'symptomatic': condition['symptomatic'] and is_current},
                })
                if metric['duplicate']:
                    raise ValueError(f'Duplicate fixture measurement: {case}')
                return metric

            # Keep current-record risk identical across arms. Backfilled timestamps feed the trend only.
            metric = record(value, as_of, True)
            if variant != 'multi_no_history':
                for index, point in enumerate(history):
                    record(point, as_of - timedelta(minutes=10 * (len(history) - index)), False)
            if len(self.submission_times) == self.submission_times.maxlen:
                pause = self.submission_times[0] + 61 - monotonic()
                if pause > 0:
                    sleep(pause)
            self.submission_times.append(monotonic())
            submitted = []
            # Only the local ASGI instance intercepts dispatch. No other worker can claim the evaluation job.
            with patch.object(worker, 'enqueue', side_effect=lambda settings, task_id: submitted.append(task_id)):
                task = self.api('POST', '/agent/tasks', 202, json={
                    'family_id': str(family_id), 'member_id': member_id, 'workflow': 'metric_to_visit_prep',
                    'input': {'metric_id': metric['metric_id']}})
            task_id = UUID(task['task_id'])
            if task.get('completion') == 'emergency':
                if submitted:
                    raise ValueError('Emergency evaluation task was enqueued.')
            else:
                if submitted != [task_id]:
                    raise ValueError('Evaluation did not capture exactly one dispatched task.')
                if variant == 'multi_no_kb':
                    prepare = pipeline.prepare

                    def without_evidence(*args):
                        return {**prepare(*args), 'evidence': []}

                    with patch.object(pipeline, 'prepare', side_effect=without_evidence):
                        worker.run(self.settings, task_id, max_attempts=self.max_attempts)
                else:
                    worker.run(self.settings, task_id, max_attempts=self.max_attempts)
            detail = self.api('GET', f'/agent/tasks/{task_id}', 200)
            trace = self.api('GET', f'/agent/tasks/{task_id}/trace', 200)
            observation.update(status=detail['status'], completion=detail.get('completion'), failure=detail['failure'],
                               subtasks=detail['subtasks'], events=trace['events'])
            return detail['result'] or {'failure': detail['failure']}
        finally:
            # Audit rows use non-FK identifiers. Remove only rows for the just-created synthetic family.
            with Session(self.engine) as db, db.begin():
                target = (families.c.id == family_id, families.c.is_demo.is_(True),
                          families.c.created_by == FATHER_USER, families.c.name == family_name)
                matched = db.scalar(select(families.c.id).where(*target).with_for_update())
                if matched == family_id:
                    db.execute(delete(audit_logs).where(audit_logs.c.family_id == family_id))
                    db.execute(delete(families).where(*target))

from datetime import timedelta
from functools import lru_cache
from pathlib import Path
from time import monotonic

import yaml
from fastapi.encoders import jsonable_encoder
from sqlalchemy import insert, select

from app.core.access import require_member_access
from app.core.security import ApiError, utc_now
from app.models.family import agent_tasks, agent_traces, health_profiles, medication_orders, metrics, reports
from app.models.report import report_jobs
from app.monitoring.service import metric_row
from app.orchestration.models import jobs, traces
from app.reports.service import failure_info

WORKFLOWS = {
    'report_to_followup': ('report_id', reports, ('reports', 'follow_ups'), ('report_agent', 'chronic_agent')),
    'instruction_to_medication': ('order_id', medication_orders, ('medications', 'profile'), ('medication_agent',)),
    'metric_to_visit_prep': ('metric_id', metrics, ('metrics', 'profile'), ('monitor_agent', 'chronic_agent')),
}


def access(db, actor, member_id, workflow, family_id=None):
    for scope in WORKFLOWS[workflow][2]:
        member = require_member_access(db, actor, member_id, scope, family_id=family_id)
    return member


def resource(db, member_id, workflow, resource_id):
    table = WORKFLOWS[workflow][1]
    row = db.execute(select(table).where(table.c.id == resource_id, table.c.member_id == member_id)).first()
    if row is None:
        raise ApiError(20002)
    if workflow == 'report_to_followup':
        confirmed = db.scalar(select(report_jobs.c.confirmed_at).where(report_jobs.c.report_id == resource_id))
        if not confirmed:
            raise ApiError(30004)
    if workflow == 'metric_to_visit_prep':
        return metric_row(db, resource_id)
    return row


@lru_cache
def emergency_rules():
    path = Path(__file__).resolve().parents[3] / 'agent_tools/rules/orchestration_emergency.yaml'
    return yaml.safe_load(path.read_text(encoding='utf-8'))


def is_emergency(workflow, row, symptoms):
    from agent_tools.monitor_rules import assess, canonical_unit

    rules = emergency_rules()
    text = ''.join(symptoms.split())
    if (any(term in text for term in rules['consciousness']) or
            (any(term in text for term in rules['chest_pain']) and any(term in text for term in rules['sweating']))):
        return True
    if workflow != 'metric_to_visit_prep':
        return False
    if row['risk_level'] == 'emergency':
        return True
    if text and canonical_unit(row['type'], row['unit']):
        rule = assess(row['type'], row['value'], {**(row['measurement_condition'] or {}), 'symptomatic': True})
        return rule['risk_level'] == 'emergency'
    return False


def query():
    return select(agent_tasks, jobs).join(jobs, jobs.c.task_id == agent_tasks.c.id)


def authorize_job(db, actor, job):
    if job.actor_user_id != actor.id or job.auth_version != actor.auth_version:
        raise ApiError(20002)
    return access(db, actor, job.member_id, job.task_type)


def payload(job, contract):
    data = dict(task_id=job.task_id, member_id=job.member_id, workflow=job.task_type, status=job.status,
                trace_id=job.task_id, session_id=job.session_id, result=job.result,
                failure=failure_info(contract, job.failure_code), created_at=job.created_at,
                progress=job.progress, subtasks=job.subtasks)
    if job.completion:
        data['completion'] = job.completion
    return data


def record(db, job, step, *, status='completed', started=None, agent_name=None, tool_name=None,
           knowledge_ids=(), tokens=None, error_code=None, attempt=None):
    db.execute(insert(traces).values(task_id=job.task_id, request_id=job.request_id, step=step,
        status=status, agent_name=agent_name, tool_name=tool_name, knowledge_ids=list(knowledge_ids),
        duration_ms=None if started is None else int((monotonic()-started)*1000), tokens=tokens,
        error_code=error_code, attempt=attempt))


def trace_events(db, task_id, legacy=False):
    if legacy:
        transform = {'rule': 'rules', 'agent': 'model', 'tool': 'tool', 'retrieval': 'retrieval'}
        return [dict(step=transform[r.stage], status=r.outcome, at=r.created_at, duration_ms=r.elapsed_ms,
                     tokens=r.tokens, error_code=r.error_code, request_id=r.request_id, knowledge_ids=[],
                     agent_name='report_agent' if r.stage == 'agent' else None, tool_name=None, attempt=None)
                for r in db.execute(select(agent_traces).where(agent_traces.c.task_id == task_id)
                                    .order_by(agent_traces.c.created_at, agent_traces.c.id))]
    return [jsonable_encoder({key: value for key, value in row.items() if key not in ('sequence', 'task_id')})
            for row in db.execute(select(traces).where(traces.c.task_id == task_id)
                                  .order_by(traces.c.sequence)).mappings()]

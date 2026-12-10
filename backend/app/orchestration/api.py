from datetime import timedelta
from time import monotonic
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.api.family import response
from app.core.access import audit, require_member_access
from app.core.security import Actor, ApiError, DB, rate_limit, utc_now
from app.models.family import agent_tasks
from app.monitoring.agent import emergency_result
from app.orchestration import service
from app.orchestration.models import jobs, preferences

router = APIRouter()


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid')
    report_id: UUID | None = None
    order_id: UUID | None = None
    metric_id: UUID | None = None


class TaskCreate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    family_id: UUID
    member_id: UUID
    workflow: Literal['report_to_followup', 'instruction_to_medication', 'metric_to_visit_prep']
    input: Input
    session_id: UUID | None = None
    symptom_text: str = Field(default='', max_length=200)

    @model_validator(mode='after')
    def check_ref(self):
        refs = self.input.model_dump(exclude_unset=True)
        key = service.WORKFLOWS[self.workflow][0]
        if set(refs) != {key} or refs[key] is None or ('session_id' in self.model_fields_set and self.session_id is None):
            raise ValueError('workflow requires a matching resource')
        return self


class Preferences(BaseModel):
    model_config = ConfigDict(extra='forbid')
    reminder_time: Annotated[str, Field(pattern=r'^([01][0-9]|2[0-3]):[0-5][0-9]$')] | None
    address_style: Literal['polite', 'neutral'] | None


@router.post('/agent/tasks', status_code=202, operation_id='create_agent_task')
def create_task(body: TaskCreate, request: Request, db: DB, actor: Actor):
    start = monotonic()
    member = service.access(db, actor, body.member_id, body.workflow, body.family_id)
    resource_id = getattr(body.input, service.WORKFLOWS[body.workflow][0])
    row = service.resource(db, member.id, body.workflow, resource_id)
    now, task_id = utc_now(), uuid4()
    session_id = body.session_id or uuid4()
    expires = now + timedelta(hours=24)
    if body.session_id:
        expires = db.scalar(select(jobs.c.expires_at).join(agent_tasks, agent_tasks.c.id == jobs.c.task_id).where(
            jobs.c.session_id == session_id, jobs.c.expires_at > now, agent_tasks.c.member_id == member.id,
            agent_tasks.c.actor_user_id == actor.id, jobs.c.auth_version == actor.auth_version,
            agent_tasks.c.task_type == body.workflow).limit(1))
        if expires is None:
            raise ApiError(20002)
    after_auth = monotonic()
    emergency = service.is_emergency(body.workflow, row, body.symptom_text)
    if not emergency:
        rate_limit(request, 'orchestration', 30)
    result = {**emergency_result(), 'trace_id': str(task_id)} if emergency else None
    db.execute(insert(agent_tasks).values(id=task_id, member_id=member.id, actor_user_id=actor.id,
        task_type=body.workflow, status='completed' if emergency else 'processing'))
    db.execute(insert(jobs).values(task_id=task_id, session_id=session_id, resource_id=None if emergency else resource_id,
        auth_version=actor.auth_version, request_id=UUID(request.state.request_id), progress=100 if emergency else 0,
        revision=1, queued_at=None if emergency else now, expires_at=expires, result=result, subtasks=[],
        completion='emergency' if emergency else None))
    job = db.execute(service.query().where(jobs.c.task_id == task_id)).one()
    service.record(db, job, 'authorization', started=start, agent_name='orchestrator', tool_name='check_access')
    service.record(db, job, 'rules', started=after_auth, agent_name='orchestrator')
    audit(db, request, actor, member.family_id, member.id, 'create', 'agent_task', task_id)
    data = response(db, request, service.payload(job, request.app.state.contract))
    if not emergency:
        from app.orchestration.worker import enqueue
        enqueue(request.app.state.settings, task_id)
    return data


@router.get('/agent/tasks/{task_id}/trace', operation_id='get_agent_trace')
def get_trace(task_id: UUID, request: Request, db: DB, actor: Actor):
    from app.api.reports import authorized_task

    member, job = authorized_task(db, actor, task_id)
    legacy = not hasattr(job, 'session_id')
    audit(db, request, actor, member.family_id, member.id, 'read', 'agent_task', task_id)
    return response(db, request, dict(trace_id=job.trace_id if legacy else task_id, task_id=task_id,
                                      events=service.trace_events(db, task_id, legacy)))


@router.get('/members/{member_id}/agent-preferences', operation_id='get_agent_preferences')
def get_preferences(member_id: UUID, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'profile')
    row = db.execute(select(preferences.c.reminder_time, preferences.c.address_style)
                     .where(preferences.c.member_id == member.id)).mappings().first()
    audit(db, request, actor, member.family_id, member.id, 'read', 'profile')
    return response(db, request, dict(row) if row else dict(reminder_time=None, address_style=None))


@router.put('/members/{member_id}/agent-preferences', operation_id='put_agent_preferences')
def put_preferences(member_id: UUID, body: Preferences, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, member_id, 'profile', write=True)
    data = body.model_dump()
    db.execute(pg_insert(preferences).values(member_id=member.id, **data).on_conflict_do_update(
        index_elements=[preferences.c.member_id], set_=data))
    audit(db, request, actor, member.family_id, member.id, 'update', 'profile')
    return response(db, request, data)

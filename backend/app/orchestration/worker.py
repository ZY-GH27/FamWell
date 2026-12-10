"""Celery executes recoverable jobs. Only task UUIDs are sent through Redis."""
from datetime import timedelta
from time import monotonic
from uuid import UUID, uuid4

from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import LOGGER
from app.core.security import ApiError, engine_for, find_user, utc_now
from app.models.family import agent_tasks
from app.monitoring.agent import emergency_result
from app.orchestration import pipeline, service
from app.orchestration.models import jobs
from app.orchestration.internal import issue_context
from app.orchestration.tools import call_tool
from app.reports.worker import celery


def enqueue(settings, task_id):
    try:
        with celery.connection_for_write(url=settings.redis_url.get_secret_value()) as connection:
            execute.apply_async(args=[str(task_id)], connection=connection, retry=False)
    except Exception:
        LOGGER.warning('orchestration_enqueue_delayed')


def locked(db, task_id):
    return db.execute(service.query().where(jobs.c.task_id == task_id).with_for_update(of=jobs)).first()


def user(db, job):
    return find_user(db, dict(sub=job.actor_user_id, ver=job.auth_version), 20002)


def transition(db, job, status, progress, code=None, **fields):
    db.execute(update(jobs).where(jobs.c.task_id == job.task_id).values(
        progress=progress, revision=jobs.c.revision + 1, **fields))
    db.execute(update(agent_tasks).where(agent_tasks.c.id == job.task_id).values(
        status=status, failure_code=code, updated_at=utc_now()))


def run(settings, task_id, *, max_attempts=2):
    if max_attempts not in (1, 2):
        raise ValueError("Specialist attempts must be one or two.")
    engine = engine_for(settings)
    lease = uuid4()
    with Session(engine) as db:
        job = locked(db, task_id)
        if job is None or job.status != 'processing' or job.lease_token is not None:
            return
        transition(db, job, 'processing', 5, lease_token=lease, lease_until=utc_now() + timedelta(seconds=295))
        job = locked(db, task_id)
        db.commit()

    def emit(step, **kwargs):
        with Session(engine) as db:
            active = locked(db, task_id)
            if active is None or active.lease_token != lease:
                raise ApiError(70002)
            service.record(db, active, step, **kwargs)
            db.commit()

    def tool(name, owner='orchestrator'):
        began = monotonic()
        try:
            with Session(engine) as db:
                value = call_tool(db, user(db, job), job, name)
        except ApiError as error:
            emit('tool', status='failed', started=began, agent_name=owner, tool_name=name, error_code=error.code)
            raise
        emit('tool', started=began, agent_name=owner, tool_name=name)
        return value

    result, completion, code = None, None, None
    subtasks, successes, decisions = [], [], []
    try:
        if job.expires_at <= utc_now():
            raise ApiError(70002)
        tool('check_access')
        workflow = job.task_type
        if settings.orchestration_mode == 'disabled':
            emit('model', status='skipped', agent_name='orchestrator', error_code=70001)
            raise ApiError(70001)
        for index, name in enumerate(service.WORKFLOWS[workflow][3], 1):
            failure = None
            try:
                payload = pipeline.prepare(settings, name, lambda tool_name: tool(tool_name, name), task_id, workflow)
                decisions.append(payload)
                if payload['risk_level'] == 'emergency':
                    result = {**emergency_result(), 'trace_id': str(task_id)}
                    completion = 'emergency'
                    break
                if not payload['evidence']:
                    emit('retrieval', status='failed', agent_name=name, error_code=70003)
                    raise ApiError(70003)
                for attempt in range(1, max_attempts + 1):
                    if settings.orchestration_mode == 'live':
                        with Session(engine) as db:
                            service.authorize_job(db, user(db, job), job)
                    began = monotonic()
                    try:
                        observation = {}
                        bindings = None
                        if settings.orchestration_mode == 'live' and settings.orchestration_platform_tools:
                            bindings = {'member_id': str(job.member_id), 'task_context': issue_context(settings, job)}
                        output = pipeline.specialist(settings, name, payload, bindings=bindings, observation=observation)
                    except ApiError as error:
                        emit('model', status='failed', agent_name=name, started=began,
                             error_code=error.code, attempt=attempt, tokens=observation.get('tokens'))
                        if attempt < max_attempts and error.code in (70001, 70002):
                            continue
                        if error.code == 70003:
                            emit('retrieval', status='failed', agent_name=name, error_code=70003)
                        raise
                    emit('retrieval', agent_name=name, knowledge_ids=[entry['source_id'] for entry in output['evidence']])
                    emit('model', status='skipped' if settings.orchestration_mode == 'local' else 'completed',
                         agent_name=name, started=began, attempt=attempt, tokens=observation.get('tokens'))
                    successes.append(output)
                    break
            except ApiError as error:
                if error.code == 20002:
                    raise
                failure = error.code
            except Exception:
                emit('tool', status='failed', agent_name=name, error_code=10005)
                failure = 10005
            subtasks.append(dict(name=name, status='failed' if failure else 'completed', error_code=failure))
            with Session(engine) as db:
                active = locked(db, task_id)
                if active is None or active.lease_token != lease:
                    return
                transition(db, active, 'processing', min(90, index * 40), subtasks=subtasks)
                db.commit()
        if completion != 'emergency':
            if not successes:
                raise ApiError(subtasks[0]['error_code'] if subtasks else 70001)
            partial = len(successes) != len(subtasks)
            result = pipeline.merge(successes, decisions, task_id, partial)
            completion = 'partial' if partial else 'full'
    except ApiError as error:
        code = error.code
    except Exception:
        LOGGER.warning('orchestration_execution_failed')
        code = 10005
    with Session(engine) as db:
        active = locked(db, task_id)
        if active is None or active.lease_token != lease:
            return
        try:
            service.authorize_job(db, user(db, active), active)
        except ApiError:
            code = 20002
            subtasks = []
        transition(db, active, 'failed' if code else 'completed', 100, code, lease_token=None,
                   lease_until=None, queued_at=None, resource_id=None, result=None if code else result,
                   completion=None if code else completion, subtasks=subtasks)
        service.record(db, active, 'summary', agent_name='orchestrator', status='failed' if code else 'completed', error_code=code)
        db.commit()


@celery.task(name='orchestration.run', soft_time_limit=275, time_limit=285)
def execute(task_id):
    run(get_settings(), UUID(task_id))


@celery.task(name='orchestration.recover', soft_time_limit=20, time_limit=25)
def recover():
    settings, now = get_settings(), utc_now()
    pending = []
    with Session(engine_for(settings)) as db:
        rows = db.execute(service.query().where(agent_tasks.c.status == 'processing', or_(
            jobs.c.lease_until < now, jobs.c.expires_at <= now,
            (jobs.c.lease_token.is_(None) & or_(jobs.c.queued_at.is_(None), jobs.c.queued_at < now-timedelta(seconds=35))),
        )).order_by(jobs.c.queued_at).limit(25).with_for_update(of=jobs, skip_locked=True))
        for job in rows:
            if job.lease_token or job.expires_at <= now:
                transition(db, job, 'failed', 100, 70002, lease_token=None, lease_until=None,
                           queued_at=None, resource_id=None)
                service.record(db, job, 'summary', status='failed', agent_name='orchestrator', error_code=70002)
            else:
                db.execute(update(jobs).where(jobs.c.task_id == job.task_id).values(queued_at=now))
                pending.append(job.task_id)
        db.commit()
    for task_id in pending:
        enqueue(settings, task_id)

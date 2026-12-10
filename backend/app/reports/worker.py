"""Celery jobs use PostgreSQL state as the source of truth. Redis carries UUIDs only."""
from calendar import monthrange
from datetime import date, timedelta
from time import monotonic
from uuid import UUID, uuid4

import httpx
from celery import Celery
from sqlalchemy import insert, or_, select, update
from sqlalchemy.orm import Session

from agent_tools.report_rules import config
from app.core.config import get_settings
from app.core.logging import LOGGER
from app.core.security import ApiError, engine_for, utc_now
from app.models.family import agent_tasks, agent_traces, follow_ups, health_profiles, report_items, reports
from app.models.report import report_follow_ups, report_jobs
from app.reports import agent
from app.reports.service import confirmed_rows, job_query, private_read, trends_for

celery = Celery('famwell_reports')
celery.conf.update(
    broker_url=get_settings().redis_url.get_secret_value(), task_ignore_result=True,
    task_serializer='json', accept_content=['json'], worker_prefetch_multiplier=1,
    task_acks_late=True, task_reject_on_worker_lost=True, worker_hijack_root_logger=False,
    broker_connection_timeout=3, broker_transport_options={'socket_timeout': 3, 'socket_connect_timeout': 3},
    imports=('app.orchestration.worker',),
    beat_schedule={
        'recover-orchestration-jobs': {'task': 'orchestration.recover', 'schedule': 20.0},
        'recover-report-jobs': {'task': 'reports.recover', 'schedule': 20.0},
        'medication-reminders': {'task': 'medication.tick', 'schedule': 30.0},
    },
)


def enqueue(settings, report_id):
    try:
        # An isolated producer honors the originating app's Redis settings.
        with celery.connection_for_write(url=settings.redis_url.get_secret_value()) as connection:
            run_report.apply_async(args=[str(report_id)], connection=connection, retry=False)
    except Exception:
        LOGGER.warning('report_enqueue_delayed')


def transition(db, job, status, progress, code=None, **extra):
    db.execute(update(report_jobs).where(report_jobs.c.report_id == job.report_id).values(
        progress=progress, revision=report_jobs.c.revision + 1, **extra,
    ))
    db.execute(update(agent_tasks).where(agent_tasks.c.id == job.task_id).values(
        status=status, failure_code=code, updated_at=utc_now(),
    ))
    db.execute(update(reports).where(reports.c.id == job.report_id).values(status=status, failure_code=code))


def ocr(settings, raw):
    token = settings.agent_tools_token.get_secret_value()
    if len(token) < 32:
        raise ApiError(30002)
    try:
        response = httpx.post(settings.agent_tools_url.rstrip('/') + '/ocr/report', content=raw,
                              headers={'Authorization': f'Bearer {token}'}, timeout=settings.report_ocr_timeout_seconds,
                              trust_env=False)
        response.raise_for_status()
        result = response.json()
        if not result['report_items']:
            raise ApiError(30005)
        return result
    except (httpx.HTTPError, ValueError, KeyError):
        raise ApiError(30002) from None


def write_draft(db, job, output):
    for data in output['report_items']:
        bbox = data['bbox']
        position = dict(zip(('x_min', 'y_min', 'x_max', 'y_max'), bbox), page=data['page']) if bbox else None
        metadata = {key: data[key] for key in ('raw_name', 'report_date', 'page', 'bbox', 'flag', 'review_reasons')}
        db.execute(insert(report_items).values(
            report_id=job.report_id, source_position=position, ocr_metadata=metadata,
            **{key: data[key] for key in ('name', 'value', 'unit', 'reference_range', 'confidence')},
        ))
    report_date = date.fromisoformat(output['report_date']) if output['report_date'] else None
    db.execute(update(reports).where(reports.c.id == job.report_id).values(report_date=report_date))


def age_band(db, member_id, report_date):
    birth = db.scalar(select(health_profiles.c.birth_date).where(health_profiles.c.member_id == member_id))
    if birth is None or birth > report_date:
        return 'unknown'
    age = report_date.year - birth.year - ((report_date.month, report_date.day) < (birth.month, birth.day))
    return 'under_18' if age < 18 else '18_39' if age < 40 else '40_64' if age < 65 else '65_plus'


def write_followups(db, job, trends):
    rule = config('rules/followup_rules.yaml')
    questions = []
    now = utc_now()
    target_year, target_month = divmod(now.month - 1 + rule['due_in_months'], 12)
    target_year += now.year
    target_month += 1
    due_at = now.replace(year=target_year, month=target_month,
                         day=min(now.day, monthrange(target_year, target_month)[1]))
    for trend in trends:
        if trend['consecutive_out_of_range'] < rule['minimum_consecutive']:
            continue
        follow_id = db.scalar(insert(follow_ups).values(
            member_id=job.member_id, title=f"关注{trend['name']}的复查安排", status='suggested',
            due_at=due_at,
        ).returning(follow_ups.c.id))
        db.execute(insert(report_follow_ups).values(follow_up_id=follow_id, report_id=job.report_id,
                                                    rule_key=trend['indicator']))
        questions.append(rule['question'].format(name=trend['name']))
    if not questions:
        questions = ['复查时需要携带哪些报告？']
    return dict(items=questions, confirmed=False)


def interpret_report(settings, payload):
    deadline = monotonic() + settings.agentarts_timeout_seconds
    try:
        output = agent.invoke(settings, payload)
    except ApiError as error:
        # A published run can fail transiently. Retry once within the original time budget.
        remaining = deadline - monotonic()
        if settings.agentarts_mode != 'live' or error.code != 70001 or remaining <= 0:
            raise
        output = agent.invoke(settings, payload, timeout_seconds=remaining)
    return agent.validate_result(output, payload)


def get_locked_job(db, report_id):
    return db.execute(job_query().where(report_jobs.c.report_id == report_id).with_for_update(of=report_jobs)).first()


def run_job(settings, report_id):
    engine = engine_for(settings)
    lease = uuid4()
    with Session(engine) as db:
        job = get_locked_job(db, report_id)
        if not job or job.status not in ('uploaded', 'processing') or job.lease_token:
            return
        transition(db, job, 'processing', 15 if job.phase == 'ocr' else 65, lease_token=lease,
                   lease_until=utc_now() + timedelta(seconds=240))
        db.commit()
    code = None
    try:
        if job.phase == 'ocr':
            draft = ocr(settings, private_read(settings, job.private_object_key))
        else:
            with Session(engine) as db:
                rows = confirmed_rows(db, report_id)
                trends = trends_for(db, report_id, job.member_id)
                age = age_band(db, job.member_id, job.report_date)
            payload = agent.agent_payload(rows, trends, age, job.trace_id)
            if payload['risk_level'] == 'emergency':
                result = dict(summary=config('rules/report_risk.yaml')['emergency_message'], findings=[], evidence=[], actions=[],
                              uncertainties=[], risk_level='emergency', need_human_review=True, trace_id=str(job.trace_id))
            else:
                if settings.agentarts_mode == 'live' and not payload['evidence']:
                    raise ApiError(70003)
                result = interpret_report(settings, payload)
        with Session(engine) as db:
            active = get_locked_job(db, report_id)
            if not active or active.lease_token != lease:
                return
            finish = dict(lease_token=None, lease_until=None, queued_at=None)
            if job.phase == 'ocr':
                write_draft(db, job, draft)
                transition(db, job, 'need_confirmation', 50, **finish)
            else:
                questions = write_followups(db, job, trends) if result['risk_level'] != 'emergency' else None
                transition(db, job, 'completed', 100, result=result, questions=questions, **finish)
            db.execute(insert(agent_traces).values(task_id=job.task_id, request_id=job.request_id,
                       stage='tool' if job.phase == 'ocr' else 'agent', outcome='completed'))
            db.commit()
    except ApiError as exc:
        code = exc.code
    except Exception:
        LOGGER.error('report_processing_failed', extra={'component': job.phase})
        code = 10005
    if code is not None:
        with Session(engine) as db:
            active = get_locked_job(db, report_id)
            if active and active.lease_token == lease:
                transition(db, job, 'failed', active.progress, code, lease_token=None, lease_until=None, queued_at=None)
                db.execute(insert(agent_traces).values(task_id=job.task_id, request_id=job.request_id,
                           stage='tool' if job.phase == 'ocr' else 'agent', outcome='failed', error_code=code))
                db.commit()


@celery.task(name='reports.run', soft_time_limit=185, time_limit=195)
def run_report(report_id):
    run_job(get_settings(), UUID(report_id))


@celery.task(name='reports.recover', soft_time_limit=20, time_limit=25)
def recover():
    settings = get_settings()
    now = utc_now()
    pending = []
    with Session(engine_for(settings)) as db:
        jobs = db.execute(job_query().where(agent_tasks.c.status.in_(('processing', 'uploaded')),
            or_(report_jobs.c.lease_until < now, (report_jobs.c.lease_token.is_(None) & or_(
                report_jobs.c.queued_at.is_(None), report_jobs.c.queued_at < now - timedelta(seconds=35),
            )))).order_by(agent_tasks.c.updated_at).limit(25).with_for_update(of=report_jobs, skip_locked=True)).all()
        for job in jobs:
            if job.lease_token:
                transition(db, job, 'failed', job.progress, 30002 if job.phase == 'ocr' else 70002,
                           lease_token=None, lease_until=None, queued_at=None)
            else:
                pending.append(job.report_id)
                db.execute(update(report_jobs).where(report_jobs.c.report_id == job.report_id).values(queued_at=now))
        db.commit()
    for report_id in pending:
        enqueue(settings, report_id)


@celery.task(name='medication.tick', expires=25)
def medication_tick():
    from app.medication.worker import tick

    tick()

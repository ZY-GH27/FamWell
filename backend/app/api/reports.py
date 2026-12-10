"""Report workflow routes. Every read and mutation uses the phase 2 consent checks."""
from datetime import date
from hashlib import sha256
import json
import time
from typing import Annotated, Literal
from uuid import UUID, uuid4

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Header, Path, Request
from fastapi.encoders import jsonable_encoder
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.exceptions import HTTPException
from starlette.responses import Response, StreamingResponse

from agent_tools.ocr.files import FileRejected, MAX_FILE, inspect, page_images, png
from agent_tools.report_rules import factor, lookup, normalize, quality
from app.api.family import response
from app.api.health_queries import follow_up_query
from app.core.access import audit, require_member_access, require_normal_user
from app.core.dependencies import s3_client
from app.core.security import Actor, ApiError, DB, engine_for, find_user, read_token, utc_now
from app.models.family import agent_tasks, follow_ups, reports
from app.models.report import confirmed_report_items, report_follow_ups, report_jobs
from app.reports.service import detail, fields_for, job_query, private_read, task_payload, trends_for
from app.reports.worker import enqueue, transition

router = APIRouter()


class Payload(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True, allow_inf_nan=False)


class Correction(Payload):
    field_id: UUID
    value: float | None = Field(ge=-1e12, le=1e12)
    unit: str | None = Field(min_length=1, max_length=32)
    name: str | None = Field(default=None, min_length=1, max_length=100)
    reference_range: str | None = Field(default=None, min_length=1, max_length=100)
    exclude: bool = False

    @field_validator('value', mode='before')
    @classmethod
    def number_only(cls, value):
        if value is not None and type(value) not in (int, float):
            raise ValueError('expected JSON number')
        return value


class Confirm(Payload):
    report_date: date
    fields: list[Correction] = Field(min_length=1, max_length=200)


class Questions(Payload):
    items: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(max_length=30)
    confirmed: bool


class FollowUpCreate(Payload):
    family_id: UUID
    member_id: UUID
    report_id: UUID | None = None
    title: str = Field(min_length=1, max_length=100)
    due_at: AwareDatetime


class FollowUpPatch(Payload):
    title: str | None = Field(default=None, min_length=1, max_length=100)
    due_at: AwareDatetime | None = None
    status: Literal['suggested', 'pending', 'completed', 'cancelled'] | None = None

    @model_validator(mode='after')
    def patch_values(self):
        provided = self.model_dump(exclude_unset=True)
        if not provided or any(value is None for value in provided.values()):
            raise ValueError('expected non-null patch fields')
        return self


def report_access(db, actor, report_id, *, write=False):
    require_normal_user(actor)
    member_id = db.scalar(select(reports.c.member_id).where(reports.c.id == report_id))
    if member_id is None:
        raise ApiError(20002)
    return require_member_access(db, actor, member_id, 'reports', write=write)


def job_for_write(db, actor, report_id):
    member = report_access(db, actor, report_id, write=True)
    job = db.execute(job_query().where(report_jobs.c.report_id == report_id).with_for_update(of=report_jobs)).first()
    if job is None:
        raise ApiError(30001)
    return member, job


def try_cleanup(client, settings, keys):
    from app.core.logging import LOGGER

    for key in keys:
        try:
            client.delete_object(Bucket=settings.object_storage_bucket, Key=key)
        except (BotoCoreError, ClientError):
            LOGGER.warning('report_upload_cleanup_failed')


def save_batch(request, db, actor, family_id, member_id, files):
    settings = request.app.state.settings
    member = require_member_access(db, actor, member_id, 'reports', family_id=family_id, write=True)
    inspected, seen = [], set()
    for upload in files:
        raw = upload.file.read(MAX_FILE + 1)
        if len(raw) > MAX_FILE:
            raise ApiError(80002)
        try:
            kind, count = inspect(raw)
        except FileRejected as exc:
            raise ApiError(exc.code) from None
        digest = sha256(raw).hexdigest()
        if digest in seen or db.scalar(select(report_jobs.c.report_id).where(
            report_jobs.c.member_id == member.id, report_jobs.c.digest == digest,
        )):
            raise ApiError(30003)
        seen.add(digest)
        upload.file.seek(0)
        inspected.append((upload, kind, count, digest))
    keys, created = [], []
    try:
        with s3_client(settings) as client:
            try:
                for upload, kind, count, digest in inspected:
                    report_id, task_id, key = uuid4(), uuid4(), str(uuid4())
                    keys.append(key)
                    client.put_object(Bucket=settings.object_storage_bucket, Key=key,
                                      Body=upload.file, ContentType='application/octet-stream')
                    db.execute(insert(reports).values(id=report_id, member_id=member.id, title='体检报告',
                                                      status='uploaded', private_object_key=key))
                    db.execute(insert(agent_tasks).values(id=task_id, member_id=member.id, actor_user_id=actor.id,
                                                         task_type='report_to_followup', status='uploaded'))
                    db.execute(insert(report_jobs).values(
                        report_id=report_id, task_id=task_id, member_id=member.id, digest=digest, file_kind=kind,
                        page_count=count, progress=0, phase='ocr', revision=1, trace_id=uuid4(),
                        request_id=UUID(request.state.request_id), queued_at=utc_now(),
                    ))
                    audit(db, request, actor, member.family_id, member.id, 'create', 'report', report_id)
                    created.append(dict(report_id=report_id, task_id=task_id, status='uploaded'))
                payload = response(db, request, {'items': created})
            except Exception:
                db.rollback()
                try_cleanup(client, settings, keys)
                raise
    except (BotoCoreError, ClientError, ValueError):
        raise ApiError(30002) from None
    for item in created:
        enqueue(settings, item['report_id'])
    return payload


@router.post('/reports/upload', status_code=202, operation_id='upload_report')
async def upload_report(request: Request, db: DB, actor: Actor):
    if not request.headers.get('content-type', '').lower().startswith('multipart/form-data;'):
        raise ApiError(80001)
    try:
        async with request.form(max_files=10, max_fields=2, max_part_size=256) as form:
            files = form.getlist('files')
            if set(form) != {'family_id', 'member_id', 'files'} or len(form.getlist('family_id')) != 1 \
                    or len(form.getlist('member_id')) != 1 or not files or any(not isinstance(file, UploadFile) for file in files):
                raise ApiError(10002)
            try:
                family_id, member_id = UUID(form['family_id']), UUID(form['member_id'])
            except (AttributeError, TypeError, ValueError):
                raise ApiError(10002) from None
            return await run_in_threadpool(save_batch, request, db, actor, family_id, member_id, files)
    except HTTPException as exc:
        raise ApiError(80002 if str(exc.detail).startswith(('Too many files', 'Report upload limit')) else 10002) from None


@router.get('/reports/{report_id}', operation_id='get_report')
def get_report(report_id: UUID, request: Request, db: DB, actor: Actor):
    member = report_access(db, actor, report_id)
    audit(db, request, actor, member.family_id, member.id, 'read', 'report', report_id)
    return response(db, request, detail(db, report_id, request.app.state.contract))


@router.get('/reports/{report_id}/preview/{page}', operation_id='get_report_preview')
def preview_report(report_id: UUID, page: Annotated[int, Path(ge=1)], request: Request, db: DB, actor: Actor):
    member = report_access(db, actor, report_id)
    job = db.execute(job_query().where(report_jobs.c.report_id == report_id)).first()
    if job is None or not 1 <= page <= job.page_count:
        raise ApiError(10003)
    raw = private_read(request.app.state.settings, job.private_object_key)
    try:
        with page_images(raw, job.file_kind, [page - 1]) as pages:
            image = png(next(pages))
    except Exception:
        raise ApiError(30002) from None
    audit(db, request, actor, member.family_id, member.id, 'read', 'report', report_id)
    db.commit()
    return Response(image, media_type='image/png', headers={'Cache-Control':'private, no-store',
                    'X-Content-Type-Options':'nosniff', 'Content-Security-Policy':"default-src 'none'"})


def confirm_rows(db, report_id, member_id, actor, body):
    original_fields = {row['field_id']: row for row in fields_for(db, report_id)}
    provided = {row.field_id for row in body.fields}
    if len(provided) != len(body.fields) or provided != set(original_fields) or all(row.exclude for row in body.fields):
        raise ApiError(30004)
    distinct_indicators = set()
    for entry in body.fields:
        original = original_fields[entry.field_id]
        source_range = entry.reference_range if 'reference_range' in entry.model_fields_set else original['reference_range']
        name = entry.name or original['name']
        indicator, definition = lookup(name)
        rate = factor(definition, entry.unit)
        if entry.exclude:
            if entry.value is not None or entry.unit is not None:
                raise ApiError(30004)
        elif (entry.value is None or entry.unit is None or (definition and rate is None)
              or (indicator and indicator in distinct_indicators)):
            raise ApiError(30004)
        if (not entry.exclude and original['reference_range'] and original['unit'] and entry.unit
                and normalize(original['unit']) != normalize(entry.unit)
                and 'reference_range' not in entry.model_fields_set):
            raise ApiError(30004)
        if not entry.exclude and indicator:
            distinct_indicators.add(indicator)
        name = definition['name'] if definition else name
        flag, reasons = quality(name, entry.value, entry.unit, source_range, original['confidence'])
        corrected = dict(name=name, value=entry.value, unit=entry.unit, reference_range=source_range,
                         flag=flag, report_date=body.report_date, needs_review=bool(reasons), review_reasons=reasons)
        db.execute(insert(confirmed_report_items).values(
            field_id=entry.field_id, report_id=report_id, member_id=member_id, confirmed_by=actor.id,
            confirmed_at=utc_now(), original=jsonable_encoder(original), corrected=jsonable_encoder(corrected),
            indicator=indicator, report_date=body.report_date, excluded=entry.exclude,
            normalized_value=round(entry.value * rate, 8) if rate is not None and entry.value is not None else None,
            normalized_unit=definition['unit'] if rate is not None else None,
        ))


@router.post('/reports/{report_id}/confirm', operation_id='confirm_report')
def confirm_report(report_id: UUID, body: Confirm, request: Request, db: DB, actor: Actor):
    member, job = job_for_write(db, actor, report_id)
    if job.status != 'need_confirmation':
        raise ApiError(30001)
    confirm_rows(db, report_id, member.id, actor, body)
    db.execute(update(reports).where(reports.c.id == report_id).values(report_date=body.report_date))
    transition(db, job, 'processing', 55, phase='interpret', confirmed_at=utc_now(), queued_at=utc_now(),
               request_id=UUID(request.state.request_id))
    audit(db, request, actor, member.family_id, member.id, 'update', 'report', report_id)
    result = response(db, request, detail(db, report_id, request.app.state.contract))
    enqueue(request.app.state.settings, report_id)
    return result


@router.post('/reports/{report_id}/retry', status_code=202, operation_id='retry_report')
def retry_report(report_id: UUID, request: Request, db: DB, actor: Actor):
    member, job = job_for_write(db, actor, report_id)
    if job.status != 'failed' or job.failure_code == 30005:
        raise ApiError(30001)
    transition(db, job, 'processing', 55 if job.phase == 'interpret' else 0, queued_at=utc_now(),
               request_id=UUID(request.state.request_id))
    audit(db, request, actor, member.family_id, member.id, 'update', 'report', report_id)
    result = response(db, request, dict(report_id=report_id, task_id=job.task_id, status='processing'))
    enqueue(request.app.state.settings, report_id)
    return result


@router.get('/reports/{report_id}/trends', operation_id='get_report_trends')
def report_trends(report_id: UUID, request: Request, db: DB, actor: Actor):
    member = report_access(db, actor, report_id)
    audit(db, request, actor, member.family_id, member.id, 'read', 'report', report_id)
    return response(db, request, {'items': trends_for(db, report_id, member.id)})


@router.get('/reports/{report_id}/visit-questions', operation_id='get_report_visit_questions')
def report_questions(report_id: UUID, request: Request, db: DB, actor: Actor):
    member = report_access(db, actor, report_id)
    data = db.scalar(select(report_jobs.c.questions).where(report_jobs.c.report_id == report_id))
    audit(db, request, actor, member.family_id, member.id, 'read', 'report', report_id)
    return response(db, request, data or {'items': [], 'confirmed': False})


@router.patch('/reports/{report_id}/visit-questions', operation_id='update_report_visit_questions')
def update_report_questions(report_id: UUID, body: Questions, request: Request, db: DB, actor: Actor):
    member, job = job_for_write(db, actor, report_id)
    if job.status != 'completed' or job.result['risk_level'] == 'emergency':
        raise ApiError(30001)
    data = body.model_dump()
    db.execute(update(report_jobs).where(report_jobs.c.report_id == report_id).values(questions=data))
    audit(db, request, actor, member.family_id, member.id, 'update', 'report', report_id)
    return response(db, request, data)


def authorized_task(db, actor, task_id):
    from app.orchestration import service

    unified = db.execute(service.query().where(service.jobs.c.task_id == task_id)).first()
    if unified is not None:
        return service.authorize_job(db, actor, unified), unified
    job = db.execute(job_query().where(report_jobs.c.task_id == task_id)).first()
    if job is None:
        raise ApiError(20002)
    member = report_access(db, actor, job.report_id)
    refreshed = db.execute(job_query().where(report_jobs.c.task_id == task_id)).first()
    if refreshed is None:
        raise ApiError(20002)
    return member, refreshed


def public_task_payload(job, contract):
    if hasattr(job, 'session_id'):
        from app.orchestration.service import payload

        return payload(job, contract)
    return task_payload(job, contract)


@router.get('/agent/tasks/{task_id}', operation_id='get_agent_task')
def get_task(task_id: UUID, request: Request, db: DB, actor: Actor):
    member, job = authorized_task(db, actor, task_id)
    audit(db, request, actor, member.family_id, member.id, 'read', 'agent_task', task_id)
    return response(db, request, public_task_payload(job, request.app.state.contract))


def frames(settings, contract, token, task_id, version):
    deadline, heartbeat = time.monotonic() + 90, time.monotonic() + 10
    while time.monotonic() < deadline:
        try:
            with Session(engine_for(settings)) as session:
                actor = find_user(session, read_token(settings, token, 'access', 20001), 20001)
                _, job = authorized_task(session, actor, task_id)
                payload = jsonable_encoder(public_task_payload(job, contract))
        except ApiError:
            return
        if job.revision > version:
            version = job.revision
            event = job.status if job.status in ('completed', 'failed') else 'progress'
            data = {'task_id': payload['task_id']}
            if event == 'progress':
                data.update(status=job.status, progress=job.progress)
            else:
                data['result' if event == 'completed' else 'failure'] = payload['result' if event == 'completed' else 'failure']
            yield f'id: {version}\nevent: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n'
        if job.status in ('completed', 'failed', 'need_confirmation'):
            return
        if time.monotonic() >= heartbeat:
            yield ': heartbeat\n\n'
            heartbeat = time.monotonic() + 10
        time.sleep(0.5)


@router.get('/agent/tasks/{task_id}/events', operation_id='stream_agent_events')
def stream_task(task_id: UUID, request: Request, db: DB, actor: Actor,
                last_event_id: Annotated[int, Header(ge=0, le=2147483647)] = 0):
    member, _job = authorized_task(db, actor, task_id)
    audit(db, request, actor, member.family_id, member.id, 'read', 'agent_task', task_id)
    db.commit()
    token = request.headers['authorization'].split(' ', 1)[1]
    return StreamingResponse(frames(request.app.state.settings, request.app.state.contract, token, task_id, last_event_id),
                             media_type='text/event-stream', headers={'Cache-Control':'no-store','X-Accel-Buffering':'no'})


@router.post('/follow-ups', status_code=201, operation_id='create_follow_up')
def create_follow_up(body: FollowUpCreate, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, body.member_id, 'follow_ups', family_id=body.family_id, write=True)
    if body.report_id:
        linked = db.scalar(select(report_jobs.c.report_id).where(report_jobs.c.report_id == body.report_id,
                   report_jobs.c.member_id == member.id, report_jobs.c.confirmed_at.is_not(None)))
        if not linked:
            raise ApiError(20002)
    fid = db.scalar(insert(follow_ups).values(member_id=member.id, title=body.title, due_at=body.due_at,
                                             status='pending').returning(follow_ups.c.id))
    if body.report_id:
        db.execute(insert(report_follow_ups).values(follow_up_id=fid, report_id=body.report_id))
    audit(db, request, actor, member.family_id, member.id, 'create', 'follow_up', fid)
    return response(db, request, dict(db.execute(follow_up_query().where(follow_ups.c.id == fid)).mappings().one()))


@router.patch('/follow-ups/{id}', operation_id='update_follow_up')
def patch_follow_up(id: UUID, body: FollowUpPatch, request: Request, db: DB, actor: Actor):
    member_id = db.scalar(select(follow_ups.c.member_id).where(follow_ups.c.id == id))
    if not member_id:
        raise ApiError(20002)
    member = require_member_access(db, actor, member_id, 'follow_ups', write=True)
    current = db.scalar(select(follow_ups.c.status).where(follow_ups.c.id == id).with_for_update())
    if current is None:
        raise ApiError(20002)
    if body.status and body.status != current and (body.status == 'suggested' or
            current == 'cancelled' or (current == 'suggested' and body.status == 'completed')):
        raise ApiError(10009)
    db.execute(update(follow_ups).where(follow_ups.c.id == id).values(**body.model_dump(exclude_unset=True)))
    audit(db, request, actor, member.family_id, member.id, 'update', 'follow_up', id)
    return response(db, request, dict(db.execute(follow_up_query().where(follow_ups.c.id == id)).mappings().one()))

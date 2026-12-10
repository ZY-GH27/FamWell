"""Family-member medication APIs. Only members themselves can mutate orders."""
from collections import defaultdict
from datetime import timedelta
from io import BytesIO
from typing import Annotated, Literal
from uuid import UUID, uuid4

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Query, Request
from PIL import Image
from pydantic import AwareDatetime
from sqlalchemy import delete, insert, select, update
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.exceptions import HTTPException

from agent_tools.drug_normalize import drug_normalize
from agent_tools.ocr.files import FileRejected, inspect
from app.api.family import Page, PageSize, response
from app.api.health_queries import ordered_rows, page_data
from app.core.access import audit, require_member_access, require_normal_user
from app.core.dependencies import s3_client
from app.core.security import Actor, ApiError, DB, utc_now
from app.medication import agent, service
from app.medication.schemas import CandidateSearch, Checkin, Confirm, DraftCreate, DraftPatch, Explanation
from app.medication.service import CHECKIN, CHECKIN_WINDOW, MISSED_AFTER, ORDER, PHOTO_LIMIT, PLAN
from app.models.family import medication_checkins, medication_notifications, medication_orders, medication_plans, safety_screenings

router = APIRouter(tags=['medications'])
Start = Annotated[AwareDatetime | None, Query(alias='from')]
End = Annotated[AwareDatetime | None, Query(alias='to')]


def target(db, actor, order_id, *, write=False):
    require_normal_user(actor)
    member_id = db.scalar(select(ORDER.member_id).where(ORDER.id == order_id))
    if member_id is None:
        raise ApiError(20002)
    member = require_member_access(db, actor, member_id, 'medications', write=write)
    row = db.execute(service.order_select().where(ORDER.id == order_id)).first()
    if row is None:
        raise ApiError(20002)
    return member, row


def current_order(db, order_id):
    return service.public_order(db.execute(service.order_select().where(ORDER.id == order_id)).one())


def draft_values(db, values, current=None):
    if 'drug_id' in values or current is None:
        values.update(service.parse_catalogue_id(db, values.get('drug_id')))
    dose = values.get('dose_value', current.dose_value if current else None)
    unit = values.get('unit', current.unit if current else None)
    values['dosage'] = f'{format(dose.normalize(), "f")} {unit}' if dose is not None and unit else None
    return values


@router.post('/medications/drug-candidates', operation_id='normalize_medication_drug')
def candidates(body: CandidateSearch, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    require_normal_user(actor)
    rows = drug_normalize(body.query)
    return response(db, request, dict(items=rows[(page - 1) * page_size:page * page_size], page=page,
                                      page_size=page_size, total=len(rows)))


@router.post('/medications', status_code=201, operation_id='create_medication')
def create(body: DraftCreate, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, body.member_id, 'medications', family_id=body.family_id, write=True)
    values = draft_values(db, body.model_dump(exclude={'member_id', 'family_id'}))
    order_id = db.scalar(insert(medication_orders).values(
        member_id=member.id, order_status='draft', need_human_review=True, **values,
    ).returning(ORDER.id))
    audit(db, request, actor, member.family_id, member.id, 'create', 'medication', order_id)
    return response(db, request, current_order(db, order_id))


@router.get('/medications', operation_id='list_medications')
def orders(member_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    member = require_member_access(db, actor, member_id, 'medications')
    query = service.order_select().where(ORDER.member_id == member.id).order_by(ORDER.created_at.desc(), ORDER.id)
    result = page_data(db, query, page, page_size)
    result['items'] = [service.public_order(row) for row in result['items']]
    audit(db, request, actor, member.family_id, member.id, 'read', 'medication')
    return response(db, request, result)


@router.patch('/medication-orders/{order_id}', operation_id='update_medication_draft')
def update_draft(order_id: UUID, body: DraftPatch, request: Request, db: DB, actor: Actor):
    member, row = target(db, actor, order_id, write=True)
    values = body.model_dump(exclude_unset=True)
    if row.order_status != 'draft' or (row.private_photo_key and values.get('source') == 'manual'):
        raise ApiError(40004)
    if values:
        db.execute(update(medication_orders).where(ORDER.id == order_id).values(
            **draft_values(db, values, row), need_human_review=True,
        ))
        db.execute(delete(safety_screenings).where(safety_screenings.c.order_id == order_id))
        audit(db, request, actor, member.family_id, member.id, 'update', 'medication', order_id)
    return response(db, request, current_order(db, order_id))


@router.post('/medication-orders/{order_id}/confirm', operation_id='confirm_medication_order')
def confirm(order_id: UUID, body: Confirm, request: Request, db: DB, actor: Actor):
    member, row = target(db, actor, order_id, write=True)
    if row.order_status == 'confirmed' and row.held_at is None:
        return response(db, request, service.public_order(row))
    if row.order_status != 'draft':
        raise ApiError(40004)
    now = utc_now()
    service.validate_order(row, now, entire_order=True)
    result = service.save_screen(db, row, now, service.screen_order(db, row, now))
    audit(db, request, actor, member.family_id, member.id, 'update', 'medication', order_id)
    if result['blocked']:
        db.commit()
        raise ApiError(40003, {'screening': result})
    db.execute(update(medication_orders).where(ORDER.id == order_id).values(
        order_status='confirmed', confirmed_at=now, horizon_days=body.days,
    ))
    service.generate(db, row, now, body.days)
    return response(db, request, current_order(db, order_id))


@router.post('/medication-orders/{order_id}/screening', operation_id='screen_medication_order')
def screen(order_id: UUID, request: Request, db: DB, actor: Actor):
    member, row = target(db, actor, order_id, write=True)
    if row.order_status != 'draft' and row.screening is not None:
        return response(db, request, row.screening)
    now = utc_now()
    service.validate_order(row, now, entire_order=False)
    result = service.save_screen(db, row, now, service.screen_order(db, row, now))
    audit(db, request, actor, member.family_id, member.id, 'update', 'medication', order_id)
    return response(db, request, result)


def store_photo(order_id, file, request, db, actor):
    member, row = target(db, actor, order_id, write=True)
    if row.order_status != 'draft' or row.private_photo_key or row.source != 'prescription_photo':
        raise ApiError(40004)
    if file.content_type not in {'image/jpeg', 'image/png'}:
        raise ApiError(80001)
    raw = file.file.read(PHOTO_LIMIT + 1)
    if len(raw) > PHOTO_LIMIT:
        raise ApiError(80002)
    try:
        kind, count = inspect(raw)
        if kind not in {'jpeg', 'png'} or count != 1 or kind != file.content_type.split('/')[1]:
            raise ApiError(80001)
        with Image.open(BytesIO(raw)) as image:
            sanitized = BytesIO()
            cleaned = Image.new('RGB', image.size)
            cleaned.paste(image.convert('RGB'))
            cleaned.save(sanitized, 'JPEG', quality=90)
    except FileRejected as exc:
        raise ApiError(exc.code) from None
    except (OSError, ValueError):
        raise ApiError(80003) from None
    settings = request.app.state.settings
    key = f'medication/{uuid4()}'
    try:
        with s3_client(settings) as client:
            try:
                client.put_object(Bucket=settings.object_storage_bucket, Key=key,
                                  Body=sanitized.getvalue(), ContentType='image/jpeg')
                db.execute(update(medication_orders).where(ORDER.id == order_id).values(private_photo_key=key))
                audit(db, request, actor, member.family_id, member.id, 'update', 'medication', order_id)
                return response(db, request, current_order(db, order_id))
            except Exception:
                db.rollback()
                try:
                    client.delete_object(Bucket=settings.object_storage_bucket, Key=key)
                except (BotoCoreError, ClientError):
                    pass
                raise
    except (BotoCoreError, ClientError, ValueError):
        raise ApiError(40006) from None


@router.post('/medication-orders/{order_id}/photo', operation_id='upload_prescription_photo')
async def upload_photo(order_id: UUID, request: Request, db: DB, actor: Actor):
    if not request.headers.get('content-type', '').lower().startswith('multipart/form-data;'):
        raise ApiError(80001)
    try:
        async with request.form(max_files=1, max_fields=0, max_part_size=256) as form:
            files = form.getlist('file')
            if set(form) != {'file'} or len(files) != 1 or not isinstance(files[0], UploadFile):
                raise ApiError(10002)
            return await run_in_threadpool(store_photo, order_id, files[0], request, db, actor)
    except HTTPException as exc:
        raise ApiError(80002 if str(exc.detail).startswith(('Upload limit', 'Too many files')) else 10002) from None


def window(now, start, end, *, history=False):
    today = service.midnight(service.local_day(now))
    start = start if start is not None else today - timedelta(days=6 if history else 0)
    end = end if end is not None else start + timedelta(days=7 if history else 30)
    if end <= start or end - start > timedelta(days=366):
        raise ApiError(10002)
    return start, end


def plan_rows(member_id):
    return select(PLAN.id.label('plan_id'), ORDER.member_id, PLAN.order_id, ORDER.name.label('medication_name'),
                  ORDER.dosage, PLAN.scheduled_at, ORDER.order_status, ORDER.drug_id, ORDER.held_at,
                  CHECKIN.status, CHECKIN.taken_at.label('actual_at')).join_from(medication_plans, medication_orders).outerjoin(
        medication_checkins, CHECKIN.plan_id == PLAN.id,
    ).where(ORDER.member_id == member_id, ORDER.order_status.in_(('confirmed', 'ended')),
            ORDER.dosage.is_not(None), service.effective_plan())


@router.get('/medication-plans/{member_id}', operation_id='list_medication_plans')
def plans(member_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20,
          start: Start = None, end: End = None):
    member = require_member_access(db, actor, member_id, 'medications')
    now = utc_now()
    query = plan_rows(member.id)
    if start is not None or end is not None:
        start, end = window(now, start, end)
        query = query.where(PLAN.scheduled_at >= start, PLAN.scheduled_at < end)
    result = page_data(db, query.order_by(PLAN.scheduled_at, PLAN.id), page, page_size)
    for item in result['items']:
        scheduled = item['scheduled_at']
        tracked = item.pop('drug_id') is not None
        held = item.pop('held_at') is not None
        item['status'] = item['status'] or ('missed' if tracked and scheduled + MISSED_AFTER <= now else 'pending')
        item['checkin_deadline'] = scheduled + CHECKIN_WINDOW
        item['can_checkin'] = (member.user_id == actor.id and tracked and not held and
                              scheduled <= now < item['checkin_deadline'] and item['status'] in ('pending', 'missed'))
    audit(db, request, actor, member.family_id, member.id, 'read', 'medication')
    return response(db, request, result)


@router.post('/medication-checkins', status_code=201, operation_id='create_medication_checkin')
def record_checkin(body: Checkin, request: Request, db: DB, actor: Actor):
    order_id = db.scalar(select(PLAN.order_id).where(PLAN.id == body.plan_id))
    if order_id is None:
        raise ApiError(20002)
    member, order = target(db, actor, order_id, write=True)
    plan = db.execute(select(medication_plans).where(PLAN.id == body.plan_id, PLAN.order_id == order.id)).first()
    now = utc_now()
    if (plan is None or order.drug_id is None or order.held_at is not None or
            order.order_status not in ('confirmed', 'ended') or body.scheduled_at != plan.scheduled_at):
        raise ApiError(40005)
    previous = db.execute(select(medication_checkins).where(CHECKIN.plan_id == plan.id)).first()
    actual = body.actual_at if body.actual_at is not None else now if body.status == 'taken' else None
    if previous is not None and previous.status != 'missed':
        if previous.status == body.status and (body.actual_at is None or previous.taken_at == actual):
            return response(db, request, service.hide_object_data(previous))
        raise ApiError(40005)
    late_without_actual = body.status == 'taken' and now >= plan.scheduled_at + MISSED_AFTER and body.actual_at is None
    if (not plan.scheduled_at <= now < plan.scheduled_at + CHECKIN_WINDOW or late_without_actual or
            (actual is not None and not plan.scheduled_at <= actual <= now)):
        raise ApiError(40005)
    values = dict(actor_user_id=actor.id, scheduled_at=plan.scheduled_at, recorded_at=now,
                  status=body.status, taken_at=actual)
    statement = (insert(medication_checkins).values(plan_id=plan.id, **values) if previous is None else
                 update(medication_checkins).where(CHECKIN.id == previous.id).values(**values))
    row = db.execute(statement.returning(medication_checkins)).one()
    audit(db, request, actor, member.family_id, member.id, 'update', 'medication', plan.id)
    return response(db, request, service.hide_object_data(row))


@router.get('/medication-adherence', operation_id='get_medication_adherence')
def adherence(member_id: UUID, request: Request, db: DB, actor: Actor, group_by: Literal['day', 'week'] = 'day',
              start: Start = None, end: End = None):
    member = require_member_access(db, actor, member_id, 'medications')
    now = utc_now()
    start, end = window(now, start, end, history=True)
    rows = ordered_rows(db, plan_rows(member.id).where(
        ORDER.drug_id.is_not(None), PLAN.scheduled_at >= start, PLAN.scheduled_at < end, PLAN.scheduled_at <= now,
    ))
    buckets = defaultdict(lambda: [0, 0])
    for entry in rows:
        day = service.local_day(entry['scheduled_at'])
        if group_by == 'week':
            day -= timedelta(days=day.weekday())
        buckets[day][0] += 1
        buckets[day][1] += entry['status'] == 'taken'
    items = [dict(start_date=day, planned=planned, taken=taken, ratio=taken / planned)
             for day, (planned, taken) in sorted(buckets.items())]
    taken = sum(item['taken'] for item in items)
    audit(db, request, actor, member.family_id, member.id, 'read', 'medication')
    return response(db, request, {'member_id': member.id, 'from': start, 'to': end, 'group_by': group_by,
                                  'planned': len(rows), 'taken': taken, 'ratio': taken / len(rows) if rows else None,
                                  'items': items})


@router.get('/medication-notifications', operation_id='list_medication_notifications')
def notifications(member_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    member = require_member_access(db, actor, member_id, 'medications')
    require_member_access(db, actor, member_id, 'notifications')
    now = utc_now()
    n = medication_notifications.c
    query = (select(n.id.label('notification_id'), PLAN.id.label('plan_id'), ORDER.id.label('order_id'),
                    ORDER.member_id, ORDER.name.label('medication_name'), PLAN.scheduled_at, n.created_at)
             .join_from(medication_notifications, medication_plans).join(medication_orders)
             .outerjoin(medication_checkins, CHECKIN.plan_id == PLAN.id)
             .where(ORDER.member_id == member.id, ORDER.held_at.is_(None), ORDER.order_status == 'confirmed',
                    CHECKIN.id.is_(None), PLAN.scheduled_at > now - MISSED_AFTER, PLAN.scheduled_at <= now)
             .order_by(PLAN.scheduled_at, n.id))
    result = page_data(db, query, page, page_size)
    for item in result['items']:
        item['channel'] = 'in_app'
    audit(db, request, actor, member.family_id, member.id, 'read', 'notification')
    return response(db, request, result)


@router.post('/medication-orders/{order_id}/safety-explanation', operation_id='explain_medication_screening')
def explain(order_id: UUID, body: Explanation, request: Request, db: DB, actor: Actor):
    member, row = target(db, actor, order_id)
    if not row.screening or not row.drug_id:
        raise ApiError(40004)
    audit(db, request, actor, member.family_id, member.id, 'read', 'medication', order_id)
    # Keep the family consent lock through the explanation so a concurrent revoke cannot expose stale data.
    result = agent.explain(request.app.state.settings, row.screening, str(row.drug_id), bool(body.question))
    return response(db, request, result)

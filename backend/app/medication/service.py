"""Medication order screening, schedule generation and worker state transitions."""
from datetime import UTC, datetime, time, timedelta
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import exists, insert, literal, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from agent_tools.drug_normalize import products
from agent_tools.drug_screen import drug_screen
from app.core.security import ApiError
from app.models.family import (
    family_members, health_profiles, medication_checkins, medication_notifications, medication_orders,
    medication_plans, safety_screenings,
)

SHANGHAI = ZoneInfo('Asia/Shanghai')
MISSED_AFTER = timedelta(hours=2)
CHECKIN_WINDOW = timedelta(hours=24)
PHOTO_LIMIT = 8 * 1024**2
ORDER = medication_orders.c
PLAN = medication_plans.c
CHECKIN = medication_checkins.c
PUBLIC_FIELDS = ('drug_id', 'source', 'doctor', 'issued_on', 'dose_value', 'unit', 'frequency', 'route',
                 'course_start', 'course_end', 'daily_times', 'special_populations')


def latest_screen():
    return (select(safety_screenings.c.result).where(safety_screenings.c.order_id == ORDER.id)
            .order_by(safety_screenings.c.created_at.desc(), safety_screenings.c.id.desc()).limit(1)
            .correlate(medication_orders).scalar_subquery())


def order_select():
    return select(medication_orders, family_members.c.family_id, latest_screen().label('screening')).join(family_members)


def public_order(row):
    row = row if isinstance(row, dict) else row._mapping
    data = {key: row[key] for key in ('medication_id', 'family_id', 'member_id', 'name', 'dosage',
                                     'order_status', 'need_human_review', 'created_at', *PUBLIC_FIELDS)}
    data.update(order_id=row['id'], has_photo=bool(row['private_photo_key']), screening=row['screening'])
    return data


def local_day(now):
    return now.astimezone(SHANGHAI).date()


def midnight(day):
    return datetime.combine(day, time.min, SHANGHAI).astimezone(UTC)


def validate_order(row, now, *, entire_order):
    fields = ['drug_id', 'course_start', 'course_end']
    if entire_order:
        fields += ['dose_value', 'unit', 'frequency', 'route', 'daily_times']
        if row.source == 'prescription_photo':
            fields.append('private_photo_key')
    errors = ['photo' if name == 'private_photo_key' else name for name in fields if getattr(row, name) is None]
    if row.course_start and row.course_end and (row.course_end < row.course_start or
            row.course_end < local_day(now) or (row.course_end - row.course_start).days > 365):
        errors.extend(name for name in ('course_start', 'course_end') if name not in errors)
    if entire_order and row.daily_times and row.frequency and len(row.daily_times) != row.frequency:
        errors.append('daily_times')
    if errors:
        raise ApiError(40001, {'missing_fields': errors})


def screen_order(db, row, now):
    overlap = db.scalars(select(ORDER.drug_id).where(
        ORDER.member_id == row.member_id, ORDER.id != row.id, ORDER.drug_id.is_not(None),
        ORDER.order_status == 'confirmed', ORDER.course_start <= row.course_end, ORDER.course_end >= row.course_start,
        ORDER.course_end >= local_day(now),
    )).unique().all()
    profile = db.execute(select(health_profiles.c.allergies, health_profiles.c.birth_date)
                         .where(health_profiles.c.member_id == row.member_id)).first()
    groups = set(row.special_populations or [])
    if profile and profile.birth_date:
        today = local_day(now)
        birthday = profile.birth_date
        age = today.year - birthday.year - ((today.month, today.day) < (birthday.month, birthday.day))
        if age >= 65:
            groups.add('over_65')
        elif 0 <= age < 18:
            groups.add('under_18')
    result = drug_screen(str(row.drug_id), [str(drug_id) for drug_id in overlap],
                         profile.allergies if profile else [], sorted(groups))
    if profile is None:
        result['uncertainties'].append('当前未登记健康档案，无法核对过敏成分。')
    return result


def save_screen(db, row, now, result):
    screening_id = uuid4()
    body = dict(result, screening_id=str(screening_id), checked_at=now.isoformat())
    db.execute(insert(safety_screenings).values(id=screening_id, order_id=row.id, result=body, created_at=now))
    db.execute(update(medication_orders).where(ORDER.id == row.id).values(
        need_human_review=result['need_human_review'],
    ))
    return body


def active_orders(db, member_id):
    return db.execute(select(medication_orders).where(
        ORDER.member_id == member_id, ORDER.order_status == 'confirmed', ORDER.drug_id.is_not(None),
        ORDER.held_at.is_(None),
    ).order_by(ORDER.id)).all()


def hold_if_blocked(db, row, now):
    result = screen_order(db, row, now)
    if not result['blocked']:
        return False
    save_screen(db, row, now, result)
    db.execute(update(medication_orders).where(ORDER.id == row.id).values(held_at=now))
    return True


def hold_changed_allergies(db, member_id, now):
    for row in active_orders(db, member_id):
        if row.course_end >= local_day(now):
            hold_if_blocked(db, row, now)


def generate(db, row, now, days):
    today = local_day(now)
    final_day = min(row.course_end, max(today, row.course_start) + timedelta(days=days - 1))
    first_day = row.generated_through + timedelta(days=1) if row.generated_through else max(today, row.course_start)
    if first_day > final_day:
        return
    confirmed_at = row.confirmed_at or now
    values = []
    for offset in range((final_day - first_day).days + 1):
        day = first_day + timedelta(days=offset)
        for value in row.daily_times:
            scheduled_at = datetime.combine(day, time.fromisoformat(value), SHANGHAI).astimezone(UTC)
            if scheduled_at >= confirmed_at:
                values.append(dict(id=uuid4(), order_id=row.id, scheduled_at=scheduled_at))
    if values:
        db.execute(pg_insert(medication_plans).on_conflict_do_nothing(
            index_elements=[PLAN.order_id, PLAN.scheduled_at]), values)
    db.execute(update(medication_orders).where(ORDER.id == row.id).values(generated_through=final_day))


def effective_plan():
    return or_(ORDER.held_at.is_(None), PLAN.scheduled_at < ORDER.held_at)


def materialize_member(db, member_id, now):
    """Called under the family write lock also used by confirmation and profile changes."""
    today = local_day(now)
    for row in active_orders(db, member_id):
        if not hold_if_blocked(db, row, now):
            generate(db, row, now, row.horizon_days)
    db.execute(update(medication_orders).where(
        ORDER.member_id == member_id, ORDER.order_status == 'confirmed', ORDER.course_end < today,
    ).values(order_status='ended'))
    due = (select(PLAN.id, PLAN.scheduled_at).join(medication_orders).where(
        ORDER.member_id == member_id, ORDER.drug_id.is_not(None), effective_plan(), PLAN.scheduled_at <= now,
        ~exists().where(CHECKIN.plan_id == PLAN.id),
    ))
    missed = now - MISSED_AFTER
    db.execute(pg_insert(medication_checkins).from_select(
        ['id', 'plan_id', 'scheduled_at', 'recorded_at', 'status'],
        select(PLAN.id, PLAN.id, PLAN.scheduled_at, literal(now), literal('missed'))
        .join(medication_orders).where(PLAN.id.in_(due.where(PLAN.scheduled_at <= missed).with_only_columns(PLAN.id))),
    ).on_conflict_do_nothing(index_elements=[CHECKIN.plan_id]))
    reminder_ids = db.execute(pg_insert(medication_notifications).from_select(
        ['id', 'plan_id'], select(PLAN.id, PLAN.id).join(medication_orders).where(PLAN.id.in_(
            due.where(PLAN.scheduled_at > missed, ORDER.order_status == 'confirmed', ORDER.held_at.is_(None))
            .with_only_columns(PLAN.id),
        )),
    ).on_conflict_do_nothing(index_elements=[medication_notifications.c.plan_id])
      .returning(medication_notifications.c.id)).scalars().all()
    return reminder_ids


def parse_catalogue_id(db, drug_id):
    if drug_id is None:
        return dict(name='待选择药品', medication_id=uuid4())
    from app.models.family import drugs
    row = db.execute(select(drugs).where(drugs.c.id == drug_id)).first()
    if row is None or str(drug_id) not in products():
        raise ApiError(10003)
    return dict(name=f'{row.generic_name} {row.strength}', medication_id=row.id)


def hide_object_data(row):
    return dict(checkin_id=row.id, plan_id=row.plan_id, scheduled_at=row.scheduled_at, actual_at=row.taken_at,
                status=row.status, recorded_at=row.recorded_at)

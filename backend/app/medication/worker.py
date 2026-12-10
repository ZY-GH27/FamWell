"""Medication maintenance invoked by the existing Celery beat and worker."""
from datetime import timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.access import active_memberships, lock_family
from app.core.config import get_settings
from app.core.security import ApiError, engine_for, utc_now
from app.medication.reminders import ReminderChannels
from app.medication.service import ORDER, local_day, materialize_member
from app.models.family import family_members, medication_orders


def tick():
    now = utc_now()
    engine = engine_for(get_settings())
    members = family_members.c
    recent = local_day(now) - timedelta(days=1)
    with Session(engine) as db:
        targets = db.execute(select(members.family_id, members.id).join(medication_orders).where(
            active_memberships(), ORDER.drug_id.is_not(None),
            or_(ORDER.order_status == 'confirmed', (ORDER.order_status == 'ended') & (ORDER.course_end >= recent)),
        ).distinct()).all()
    channels = ReminderChannels()
    for family_id, member_id in targets:
        with Session(engine) as db, db.begin():
            try:
                lock_family(db, family_id, write=True)
            except ApiError as exc:
                if exc.code != 20002:
                    raise
                continue
            if db.scalar(select(members.id).where(members.id == member_id, active_memberships())) is None:
                continue
            reminder_ids = materialize_member(db, member_id, now)
        for notification_id in reminder_ids:
            channels.send(notification_id)

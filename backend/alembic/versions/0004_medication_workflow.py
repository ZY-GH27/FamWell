"""Medication catalogue, confirmation, screening and schedule lifecycle.

Revision ID: 0004
Revises: 0003
"""
import json
from uuid import UUID

from alembic import context, op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY

from agent_tools.drug_normalize import products, public_product
from app.models.family import drugs, medication_notifications, safety_screenings

revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def time_column(name):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=True)


def upgrade():
    bind = op.get_bind()
    drugs.create(bind)
    rows = [dict(id=UUID(key), **{name: value for name, value in public_product(key, item).items() if name != 'drug_id'})
            for key, item in products().items()]
    if context.is_offline_mode():
        for row in rows:
            row['evidence'] = sa.cast(op.inline_literal(json.dumps(row['evidence']), type_=sa.Text()), sa.JSON())
            op.execute(drugs.insert().values(**row))
    else:
        op.bulk_insert(drugs, rows)
    for column in (
        sa.Column('drug_id', sa.Uuid), sa.Column('source', sa.String(18)), sa.Column('doctor', sa.String(100)),
        sa.Column('issued_on', sa.Date), sa.Column('dose_value', sa.Numeric(13, 6)), sa.Column('unit', sa.String(32)),
        sa.Column('frequency', sa.Integer), sa.Column('route', sa.String(80)), sa.Column('course_start', sa.Date),
        sa.Column('course_end', sa.Date), sa.Column('daily_times', ARRAY(sa.String(5))),
        sa.Column('special_populations', ARRAY(sa.String(32))), sa.Column('private_photo_key', sa.String(64)),
        time_column('confirmed_at'), time_column('held_at'), sa.Column('horizon_days', sa.Integer),
        sa.Column('generated_through', sa.Date),
    ):
        op.add_column('medication_orders', column)
    op.create_foreign_key('fk_medication_orders_drug', 'medication_orders', 'drugs', ['drug_id'], ['id'])
    op.create_index('ix_medication_orders_drug_id', 'medication_orders', ['drug_id'])
    op.drop_constraint('ck_order_status', 'medication_orders', type_='check')
    op.create_check_constraint('ck_order_status', 'medication_orders', "order_status IN ('draft','confirmed','ended')")
    op.create_check_constraint('ck_medication_source', 'medication_orders', "source IN ('manual','prescription_photo')")
    op.create_index('ix_medication_plans_due', 'medication_plans', ['scheduled_at'])
    op.alter_column('medication_checkins', 'actor_user_id', nullable=True)
    op.add_column('medication_checkins', time_column('scheduled_at'))
    op.add_column('medication_checkins', time_column('recorded_at'))
    op.add_column('medication_checkins', sa.Column('status', sa.String(7), nullable=False, server_default='taken'))
    op.create_check_constraint('ck_medication_checkin_status', 'medication_checkins', "status IN ('taken','missed','skipped')")
    op.execute('UPDATE medication_checkins AS c SET scheduled_at = p.scheduled_at, recorded_at = c.created_at '
               'FROM medication_plans AS p WHERE p.id = c.plan_id')
    safety_screenings.create(bind)
    medication_notifications.create(bind)


def downgrade():
    bind = op.get_bind()
    medication_notifications.drop(bind)
    safety_screenings.drop(bind)
    op.execute("DELETE FROM medication_checkins WHERE status <> 'taken' OR actor_user_id IS NULL")
    op.drop_constraint('ck_medication_checkin_status', 'medication_checkins', type_='check')
    for name in ('status', 'recorded_at', 'scheduled_at'):
        op.drop_column('medication_checkins', name)
    op.alter_column('medication_checkins', 'actor_user_id', nullable=False)
    op.drop_index('ix_medication_plans_due', table_name='medication_plans')
    op.drop_constraint('ck_medication_source', 'medication_orders', type_='check')
    op.drop_constraint('ck_order_status', 'medication_orders', type_='check')
    op.execute("UPDATE medication_orders SET order_status = 'draft', need_human_review = true WHERE order_status = 'ended'")
    op.create_check_constraint('ck_order_status', 'medication_orders', "order_status IN ('draft','confirmed')")
    op.drop_index('ix_medication_orders_drug_id', table_name='medication_orders')
    op.drop_constraint('fk_medication_orders_drug', 'medication_orders', type_='foreignkey')
    for name in ('drug_id', 'source', 'doctor', 'issued_on', 'dose_value', 'unit', 'frequency', 'route', 'course_start',
                 'course_end', 'daily_times', 'special_populations', 'private_photo_key', 'confirmed_at', 'held_at',
                 'horizon_days', 'generated_through'):
        op.drop_column('medication_orders', name)
    drugs.drop(bind)

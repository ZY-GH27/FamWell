"""Stage 5 monitoring, chronic follow-up, weekly reports and visit packages."""
from alembic import op
import sqlalchemy as sa

from app.models.family import (caregiver_notifications, chronic_plans, follow_up_answers,
                               monitoring_schedules, visit_packages)

revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint('ck_metric_type', 'metrics', type_='check')
    op.create_check_constraint(
        'ck_metric_type', 'metrics',
        "type IN ('blood_pressure_systolic','blood_pressure_diastolic','blood_glucose','heart_rate','weight','body_temperature','blood_oxygen','other')",
    )
    op.add_column('metrics', sa.Column('measurement_condition', sa.JSON(), nullable=True))
    op.add_column('metrics', sa.Column('quality', sa.JSON(), nullable=True))
    op.add_column('risk_alerts', sa.Column('metric_id', sa.Uuid(), nullable=True))
    op.add_column('risk_alerts', sa.Column('message', sa.String(length=500), nullable=True))
    op.add_column('risk_alerts', sa.Column('rule_id', sa.String(length=100), nullable=True))
    op.add_column('risk_alerts', sa.Column('record_ids', sa.JSON(), nullable=True))
    op.create_foreign_key('fk_risk_alerts_metric', 'risk_alerts', 'metrics', ['metric_id'], ['id'])
    bind = op.get_bind()
    chronic_plans.create(bind)
    monitoring_schedules.create(bind)
    follow_up_answers.create(bind)
    visit_packages.create(bind)
    caregiver_notifications.create(bind)


def downgrade():
    bind = op.get_bind()
    if bind.scalar(sa.text("SELECT EXISTS (SELECT 1 FROM metrics WHERE type IN ('body_temperature','blood_oxygen'))")):
        raise RuntimeError('Stage 5 temperature or oxygen records exist; restore a pre-upgrade backup instead.')
    caregiver_notifications.drop(bind)
    visit_packages.drop(bind)
    follow_up_answers.drop(bind)
    monitoring_schedules.drop(bind)
    chronic_plans.drop(bind)
    op.drop_constraint('fk_risk_alerts_metric', 'risk_alerts', type_='foreignkey')
    for name in ('record_ids', 'rule_id', 'message', 'metric_id'):
        op.drop_column('risk_alerts', name)
    for name in ('quality', 'measurement_condition'):
        op.drop_column('metrics', name)
    op.drop_constraint('ck_metric_type', 'metrics', type_='check')
    op.create_check_constraint(
        'ck_metric_type', 'metrics',
        "type IN ('blood_pressure_systolic','blood_pressure_diastolic','blood_glucose','heart_rate','weight','other')",
    )

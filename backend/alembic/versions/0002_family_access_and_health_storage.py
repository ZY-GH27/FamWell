"""family access and health storage

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-27 09:11:59.532879
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('audit_logs',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('family_id', sa.Uuid(), nullable=False),
        sa.Column('member_id', sa.Uuid(), nullable=True),
        sa.Column('actor_user_id', sa.Uuid(), nullable=False),
        sa.Column('action', sa.Enum('read', 'create', 'update', 'delete', 'grant', 'revoke', 'export', 'reset', name='ck_audit_action', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('resource_type', sa.Enum('family', 'member', 'profile', 'report', 'medication', 'metric', 'follow_up', 'notification', 'visit_package', 'agent_task', 'grant', 'dashboard', name='ck_audit_resource', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('resource_id', sa.Uuid(), nullable=False),
        sa.Column('outcome', sa.Enum('allowed', 'denied', name='ck_audit_outcome', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('request_id', sa.Uuid(), nullable=False),
        sa.Column('occurred_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_audit_logs_actor_user_id'), 'audit_logs', ['actor_user_id'], unique=False)
    op.create_index(op.f('ix_audit_logs_family_id'), 'audit_logs', ['family_id'], unique=False)
    op.create_index(op.f('ix_audit_logs_member_id'), 'audit_logs', ['member_id'], unique=False)
    op.create_index(op.f('ix_audit_logs_request_id'), 'audit_logs', ['request_id'], unique=False)
    op.create_table('families',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.Column('created_by', sa.Uuid(), nullable=False),
        sa.Column('is_demo', sa.Boolean(), server_default=sa.text('false'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['created_by'], ['users.id'], ),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_families_created_by'), 'families', ['created_by'], unique=False)
    op.create_table('refresh_sessions',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_refresh_sessions_user_id'), 'refresh_sessions', ['user_id'], unique=False)
    op.create_table('family_members',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('family_id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=True),
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.Column('family_role', sa.String(length=100), nullable=False),
        sa.Column('accepted_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('removed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['family_id'], ['families.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('family_id', 'user_id', name='uq_family_members_family_user')
    )
    op.create_index(op.f('ix_family_members_family_id'), 'family_members', ['family_id'], unique=False)
    op.create_index(op.f('ix_family_members_user_id'), 'family_members', ['user_id'], unique=False)
    op.create_table('agent_tasks',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('member_id', sa.Uuid(), nullable=False),
        sa.Column('actor_user_id', sa.Uuid(), nullable=False),
        sa.Column('task_type', sa.String(length=40), nullable=False),
        sa.Column('status', sa.Enum('uploaded', 'processing', 'need_confirmation', 'completed', 'failed', name='ck_task_status', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('failure_code', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['actor_user_id'], ['users.id'], ),
        sa.ForeignKeyConstraint(['member_id'], ['family_members.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_agent_tasks_actor_user_id'), 'agent_tasks', ['actor_user_id'], unique=False)
    op.create_index(op.f('ix_agent_tasks_member_id'), 'agent_tasks', ['member_id'], unique=False)
    op.create_table('follow_ups',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('member_id', sa.Uuid(), nullable=False),
        sa.Column('title', sa.String(length=200), nullable=False),
        sa.Column('due_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('status', sa.Enum('pending', 'completed', 'cancelled', name='ck_follow_up_status', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['member_id'], ['family_members.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_follow_ups_member_id'), 'follow_ups', ['member_id'], unique=False)
    op.create_table('grants',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('member_id', sa.Uuid(), nullable=False),
        sa.Column('grantee_user_id', sa.Uuid(), nullable=False),
        sa.Column('scopes', postgresql.ARRAY(sa.String(length=20)), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('revoked_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("cardinality(scopes) BETWEEN 1 AND 5 AND scopes <@ ARRAY['reports','medications','metrics','follow_ups','notifications']::varchar[]", name='ck_grants_scopes'),
        sa.CheckConstraint('expires_at IS NULL OR expires_at > created_at', name='ck_grants_expiry'),
        sa.ForeignKeyConstraint(['grantee_user_id'], ['users.id'], ),
        sa.ForeignKeyConstraint(['member_id'], ['family_members.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_grants_grantee_user_id'), 'grants', ['grantee_user_id'], unique=False)
    op.create_index(op.f('ix_grants_member_id'), 'grants', ['member_id'], unique=False)
    op.create_table('health_profiles',
        sa.Column('member_id', sa.Uuid(), nullable=False),
        sa.Column('birth_date', sa.Date(), nullable=True),
        sa.Column('allergies', postgresql.ARRAY(sa.String(length=100)), nullable=False),
        sa.Column('chronic_conditions', postgresql.ARRAY(sa.String(length=100)), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['member_id'], ['family_members.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('member_id')
    )
    op.create_table('medication_orders',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('member_id', sa.Uuid(), nullable=False),
        sa.Column('medication_id', sa.Uuid(), nullable=False),
        sa.Column('name', sa.String(length=200), nullable=False),
        sa.Column('dosage', sa.String(length=500), nullable=True),
        sa.Column('order_status', sa.Enum('draft', 'confirmed', name='ck_order_status', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('need_human_review', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['member_id'], ['family_members.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_medication_orders_member_id'), 'medication_orders', ['member_id'], unique=False)
    op.create_table('member_roles',
        sa.Column('member_id', sa.Uuid(), nullable=False),
        sa.Column('role', sa.Enum('self', 'caregiver', name='ck_member_role', native_enum=False, create_constraint=True), nullable=False),
        sa.ForeignKeyConstraint(['member_id'], ['family_members.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('member_id')
    )
    op.create_table('metrics',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('member_id', sa.Uuid(), nullable=False),
        sa.Column('metric_name', sa.String(length=100), nullable=False),
        sa.Column('type', sa.Enum('blood_pressure_systolic', 'blood_pressure_diastolic', 'blood_glucose', 'heart_rate', 'weight', 'other', name='ck_metric_type', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('value', sa.Float(), nullable=False),
        sa.Column('unit', sa.String(length=100), nullable=False),
        sa.Column('measured_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('source', sa.Enum('manual', 'simulated_device', name='ck_metric_source', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('risk_level', sa.Enum('info', 'attention', 'urgent', 'emergency', name='ck_metric_risk', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('need_human_review', sa.Boolean(), nullable=False),
        sa.CheckConstraint('length(trim(unit)) > 0', name='ck_metrics_unit'),
        sa.ForeignKeyConstraint(['member_id'], ['family_members.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_metrics_member_id'), 'metrics', ['member_id'], unique=False)
    op.create_table('reports',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('member_id', sa.Uuid(), nullable=False),
        sa.Column('title', sa.String(length=200), nullable=False),
        sa.Column('status', sa.Enum('uploaded', 'processing', 'need_confirmation', 'completed', 'failed', name='ck_report_status', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('report_date', sa.Date(), nullable=True),
        sa.Column('private_object_key', sa.String(length=512), nullable=True),
        sa.Column('failure_code', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['member_id'], ['family_members.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_reports_member_id'), 'reports', ['member_id'], unique=False)
    op.create_table('risk_alerts',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('member_id', sa.Uuid(), nullable=False),
        sa.Column('risk_level', sa.Enum('info', 'attention', 'urgent', 'emergency', name='ck_alert_risk', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('need_human_review', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('resolved_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['member_id'], ['family_members.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_risk_alerts_member_id'), 'risk_alerts', ['member_id'], unique=False)
    op.create_table('agent_traces',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('task_id', sa.Uuid(), nullable=False),
        sa.Column('request_id', sa.Uuid(), nullable=False),
        sa.Column('stage', sa.Enum('rule', 'agent', 'tool', 'retrieval', name='ck_trace_stage', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('outcome', sa.Enum('started', 'completed', 'failed', name='ck_trace_outcome', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('elapsed_ms', sa.Integer(), nullable=True),
        sa.Column('tokens', sa.Integer(), nullable=True),
        sa.Column('error_code', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['task_id'], ['agent_tasks.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_agent_traces_task_id'), 'agent_traces', ['task_id'], unique=False)
    op.create_table('medication_plans',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('order_id', sa.Uuid(), nullable=False),
        sa.Column('scheduled_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['order_id'], ['medication_orders.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('order_id', 'scheduled_at', name='uq_medication_plans_order_schedule')
    )
    op.create_index(op.f('ix_medication_plans_order_id'), 'medication_plans', ['order_id'], unique=False)
    op.create_table('report_items',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('report_id', sa.Uuid(), nullable=False),
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.Column('value', sa.JSON(), nullable=False),
        sa.Column('unit', sa.String(length=100), nullable=True),
        sa.Column('confidence', sa.Float(), nullable=True),
        sa.Column('source_position', sa.JSON(), nullable=True),
        sa.Column('reference_range', sa.String(length=200), nullable=True),
        sa.CheckConstraint('confidence BETWEEN 0 AND 1', name='ck_report_items_confidence'),
        sa.ForeignKeyConstraint(['report_id'], ['reports.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_report_items_report_id'), 'report_items', ['report_id'], unique=False)
    op.create_table('medication_checkins',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('plan_id', sa.Uuid(), nullable=False),
        sa.Column('actor_user_id', sa.Uuid(), nullable=False),
        sa.Column('taken_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['actor_user_id'], ['users.id'], ),
        sa.ForeignKeyConstraint(['plan_id'], ['medication_plans.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('plan_id', name='uq_medication_checkins_plan')
    )
    op.create_index(op.f('ix_medication_checkins_actor_user_id'), 'medication_checkins', ['actor_user_id'], unique=False)
    op.create_index(op.f('ix_medication_checkins_plan_id'), 'medication_checkins', ['plan_id'], unique=False)
    op.add_column('users', sa.Column('is_demo_admin', sa.Boolean(), server_default=sa.text('false'), nullable=False))
    op.add_column('users', sa.Column('is_demo', sa.Boolean(), server_default=sa.text('false'), nullable=False))
    op.add_column('users', sa.Column('auth_version', sa.Integer(), server_default='1', nullable=False))


def downgrade() -> None:
    op.drop_column('users', 'auth_version')
    op.drop_column('users', 'is_demo')
    op.drop_column('users', 'is_demo_admin')
    op.drop_index(op.f('ix_medication_checkins_plan_id'), table_name='medication_checkins')
    op.drop_index(op.f('ix_medication_checkins_actor_user_id'), table_name='medication_checkins')
    op.drop_table('medication_checkins')
    op.drop_index(op.f('ix_report_items_report_id'), table_name='report_items')
    op.drop_table('report_items')
    op.drop_index(op.f('ix_medication_plans_order_id'), table_name='medication_plans')
    op.drop_table('medication_plans')
    op.drop_index(op.f('ix_agent_traces_task_id'), table_name='agent_traces')
    op.drop_table('agent_traces')
    op.drop_index(op.f('ix_risk_alerts_member_id'), table_name='risk_alerts')
    op.drop_table('risk_alerts')
    op.drop_index(op.f('ix_reports_member_id'), table_name='reports')
    op.drop_table('reports')
    op.drop_index(op.f('ix_metrics_member_id'), table_name='metrics')
    op.drop_table('metrics')
    op.drop_table('member_roles')
    op.drop_index(op.f('ix_medication_orders_member_id'), table_name='medication_orders')
    op.drop_table('medication_orders')
    op.drop_table('health_profiles')
    op.drop_index(op.f('ix_grants_member_id'), table_name='grants')
    op.drop_index(op.f('ix_grants_grantee_user_id'), table_name='grants')
    op.drop_table('grants')
    op.drop_index(op.f('ix_follow_ups_member_id'), table_name='follow_ups')
    op.drop_table('follow_ups')
    op.drop_index(op.f('ix_agent_tasks_member_id'), table_name='agent_tasks')
    op.drop_index(op.f('ix_agent_tasks_actor_user_id'), table_name='agent_tasks')
    op.drop_table('agent_tasks')
    op.drop_index(op.f('ix_family_members_user_id'), table_name='family_members')
    op.drop_index(op.f('ix_family_members_family_id'), table_name='family_members')
    op.drop_table('family_members')
    op.drop_index(op.f('ix_refresh_sessions_user_id'), table_name='refresh_sessions')
    op.drop_table('refresh_sessions')
    op.drop_index(op.f('ix_families_created_by'), table_name='families')
    op.drop_table('families')
    op.drop_index(op.f('ix_audit_logs_request_id'), table_name='audit_logs')
    op.drop_index(op.f('ix_audit_logs_member_id'), table_name='audit_logs')
    op.drop_index(op.f('ix_audit_logs_family_id'), table_name='audit_logs')
    op.drop_index(op.f('ix_audit_logs_actor_user_id'), table_name='audit_logs')
    op.drop_table('audit_logs')

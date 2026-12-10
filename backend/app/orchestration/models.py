import sqlalchemy as sa

from app.models.family import fk, member_fk, sensitive, table, timestamp

jobs = table(
    'orchestration_jobs', fk('task_id', 'agent_tasks.id', cascade=True, primary_key=True),
    sa.Column('session_id', sa.Uuid, nullable=False, index=True),
    sa.Column('resource_id', sa.Uuid, nullable=True),
    sa.Column('request_id', sa.Uuid, nullable=False),
    sa.Column('auth_version', sa.Integer, nullable=False),
    sa.Column('progress', sa.Integer, nullable=False),
    sa.Column('revision', sa.Integer, nullable=False),
    timestamp('expires_at'), timestamp('queued_at', nullable=True), timestamp('lease_until', nullable=True),
    sa.Column('lease_token', sa.Uuid), sensitive('result', sa.JSON, nullable=True),
    sa.Column('completion', sa.String(16)), sa.Column('subtasks', sa.JSON, nullable=False),
)

preferences = table(
    'agent_preferences', member_fk(primary_key=True),
    sa.Column('reminder_time', sa.String(5)), sa.Column('address_style', sa.String(8)),
)

traces = table(
    'orchestration_traces', sa.Column('sequence', sa.BigInteger, sa.Identity(), primary_key=True),
    fk('task_id', 'orchestration_jobs.task_id', cascade=True),
    sa.Column('request_id', sa.Uuid, nullable=False), timestamp('at', default=True),
    sa.Column('step', sa.String(16), nullable=False), sa.Column('status', sa.String(16), nullable=False),
    sa.Column('agent_name', sa.String(32)), sa.Column('tool_name', sa.String(40)),
    sa.Column('knowledge_ids', sa.JSON, nullable=False), sa.Column('duration_ms', sa.Integer),
    sa.Column('tokens', sa.Integer), sa.Column('error_code', sa.Integer), sa.Column('attempt', sa.Integer),
    sa.Index('ix_orchestration_traces_task', 'task_id', 'sequence'),
)

"""Unified Agent jobs, restricted preferences and sanitized execution events."""
from alembic import op

from app.orchestration.models import jobs, preferences, traces

revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade():
    for table in (jobs, preferences, traces):
        table.create(op.get_bind())


def downgrade():
    for table in (traces, preferences, jobs):
        table.drop(op.get_bind())

"""Private uploads, OCR provenance and confirmed reports.

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa

from app.models.report import confirmed_report_items, report_follow_ups, report_jobs

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def set_followup_status(statuses):
    op.drop_constraint("ck_follow_up_status", "follow_ups", type_="check")
    op.create_check_constraint("ck_follow_up_status", "follow_ups", "status IN (" + statuses + ")")


def upgrade():
    op.add_column("report_items", sa.Column("ocr_metadata", sa.JSON, nullable=True))
    set_followup_status("'suggested', 'pending', 'completed', 'cancelled'")
    for table in (report_jobs, confirmed_report_items, report_follow_ups):
        table.create(op.get_bind())


def downgrade():
    op.execute("UPDATE follow_ups SET status = 'cancelled' WHERE status = 'suggested'")
    set_followup_status("'pending', 'completed', 'cancelled'")
    for table in (report_follow_ups, confirmed_report_items, report_jobs):
        table.drop(op.get_bind())
    op.drop_column("report_items", "ocr_metadata")

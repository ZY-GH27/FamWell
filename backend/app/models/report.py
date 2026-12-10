"""Phase 3 durable job state and separately confirmed health records."""
import sqlalchemy as sa

from app.models.family import fk, member_fk, pk, sensitive, table, timestamp

report_jobs = table(
    "report_jobs", fk("report_id", "reports.id", cascade=True, primary_key=True), member_fk(),
    fk("task_id", "agent_tasks.id", cascade=True),
    sa.Column("digest", sa.String(64), nullable=False), sa.Column("file_kind", sa.String(8), nullable=False),
    sa.Column("page_count", sa.Integer, nullable=False), sa.Column("progress", sa.Integer, nullable=False),
    sa.Column("phase", sa.String(16), nullable=False), sa.Column("revision", sa.Integer, nullable=False),
    sa.Column("trace_id", sa.Uuid, nullable=False), sa.Column("request_id", sa.Uuid, nullable=False),
    sa.Column("lease_token", sa.Uuid), timestamp("lease_until", nullable=True), timestamp("queued_at", nullable=True),
    timestamp("confirmed_at", nullable=True), sensitive("result", sa.JSON, nullable=True),
    sensitive("questions", sa.JSON, nullable=True),
    sa.UniqueConstraint("member_id", "digest", name="uq_report_jobs_member_digest"),
    sa.UniqueConstraint("task_id", name="uq_report_jobs_task"),
    sa.CheckConstraint("progress BETWEEN 0 AND 100", name="ck_report_jobs_progress"),
    sa.CheckConstraint("phase IN ('ocr', 'interpret')", name="ck_report_jobs_phase"),
)
confirmed_report_items = table(
    "confirmed_report_items", fk("field_id", "report_items.id", cascade=True, primary_key=True),
    fk("report_id", "reports.id", cascade=True), member_fk(), fk("confirmed_by", "users.id"),
    timestamp("confirmed_at"), sensitive("original", sa.JSON), sensitive("corrected", sa.JSON),
    sa.Column("indicator", sa.String(80), index=True), sa.Column("report_date", sa.Date, nullable=False),
    sensitive("normalized_value", sa.Float, nullable=True), sensitive("normalized_unit", sa.String(32), nullable=True),
    sa.Column("excluded", sa.Boolean, nullable=False),
)
report_follow_ups = table(
    "report_follow_ups", fk("follow_up_id", "follow_ups.id", cascade=True, primary_key=True),
    fk("report_id", "reports.id", cascade=True), sa.Column("rule_key", sa.String(80)),
    sa.UniqueConstraint("report_id", "rule_key", name="uq_report_followup_rule"),
)

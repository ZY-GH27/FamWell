"""Phase 2 storage. Sensitive data stays in the health domain tables."""
from uuid import uuid4

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY

from app.models.user import Base, User

metadata = Base.metadata
users = User.__table__
SCOPES = ("reports", "medications", "metrics", "follow_ups", "notifications")
RISK_LEVELS = ("info", "attention", "urgent", "emergency")


def table(name, *columns):
    return sa.Table(name, metadata, *columns)


def pk():
    return sa.Column("id", sa.Uuid, primary_key=True, default=uuid4)


def fk(name, target, *, nullable=False, cascade=False, primary_key=False):
    return sa.Column(name, sa.Uuid, sa.ForeignKey(target, ondelete="CASCADE" if cascade else None),
                     nullable=nullable, primary_key=primary_key, index=not primary_key)


def timestamp(name, *, nullable=False, default=False):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable,
                     server_default=sa.func.now() if default else None)


def created():
    return timestamp("created_at", default=True)


def sensitive(name, column_type, *, nullable=False):
    return sa.Column(name, column_type, nullable=nullable, info={"sensitive": True})


def member_fk(*, primary_key=False):
    return fk("member_id", "family_members.id", cascade=True, primary_key=primary_key)


def choice(name, values):
    return sa.Enum(*values, name=f"ck_{name}", native_enum=False, create_constraint=True)


families = table(
    "families", pk(), sa.Column("name", sa.String(100), nullable=False), fk("created_by", "users.id"),
    sa.Column("is_demo", sa.Boolean, nullable=False, server_default=sa.false()), created(),
)
family_members = table(
    "family_members", pk(), fk("family_id", "families.id", cascade=True), fk("user_id", "users.id", nullable=True),
    sa.Column("name", sa.String(100), nullable=False), sa.Column("family_role", sa.String(100), nullable=False),
    timestamp("accepted_at", nullable=True), timestamp("removed_at", nullable=True), created(),
    sa.UniqueConstraint("family_id", "user_id", name="uq_family_members_family_user"),
)
member_roles = table(
    "member_roles", member_fk(primary_key=True),
    sa.Column("role", choice("member_role", ("self", "caregiver")), nullable=False),
)
grants = table(
    "grants", pk(), member_fk(), fk("grantee_user_id", "users.id"),
    sa.Column("scopes", ARRAY(sa.String(20)), nullable=False), timestamp("expires_at", nullable=True),
    timestamp("revoked_at", nullable=True), created(),
    sa.CheckConstraint("cardinality(scopes) BETWEEN 1 AND 5 AND scopes <@ "
                       "ARRAY['reports','medications','metrics','follow_ups','notifications']::varchar[]",
                       name="ck_grants_scopes"),
    sa.CheckConstraint("expires_at IS NULL OR expires_at > created_at", name="ck_grants_expiry"),
)
health_profiles = table(
    "health_profiles", member_fk(primary_key=True), sensitive("birth_date", sa.Date, nullable=True),
    sensitive("allergies", ARRAY(sa.String(100))), sensitive("chronic_conditions", ARRAY(sa.String(100))),
    created(), timestamp("updated_at", default=True),
)
reports = table(
    "reports", pk(), member_fk(), sensitive("title", sa.String(200)),
    sa.Column("status", choice("report_status", ("uploaded", "processing", "need_confirmation", "completed", "failed")), nullable=False),
    sensitive("report_date", sa.Date, nullable=True), sensitive("private_object_key", sa.String(512), nullable=True),
    sa.Column("failure_code", sa.Integer), created(),
)
report_items = table(
    "report_items", pk(), fk("report_id", "reports.id", cascade=True), sensitive("name", sa.String(100)),
    sensitive("value", sa.JSON), sensitive("unit", sa.String(100), nullable=True),
    sa.Column("confidence", sa.Float), sensitive("source_position", sa.JSON, nullable=True),
    sensitive("reference_range", sa.String(200), nullable=True), sensitive("ocr_metadata", sa.JSON, nullable=True),
    sa.CheckConstraint("confidence BETWEEN 0 AND 1", name="ck_report_items_confidence"),
)
drugs = table(
    "drugs", pk(), sa.Column("generic_name", sa.String(100), nullable=False),
    sa.Column("brand_name", sa.String(100), nullable=False), sa.Column("strength", sa.String(100), nullable=False),
    sa.Column("dosage_form", sa.String(80), nullable=False), sa.Column("ingredients", ARRAY(sa.String(100)), nullable=False),
    sa.Column("evidence", sa.JSON, nullable=False),
)
medication_orders = table(
    "medication_orders", pk(), member_fk(), sa.Column("medication_id", sa.Uuid, nullable=False, default=uuid4),
    fk("drug_id", "drugs.id", nullable=True), sensitive("name", sa.String(200)),
    sensitive("dosage", sa.String(500), nullable=True),
    sa.Column("order_status", choice("order_status", ("draft", "confirmed", "ended")), nullable=False),
    sa.Column("need_human_review", sa.Boolean, nullable=False), created(),
    sa.Column("source", choice("medication_source", ("manual", "prescription_photo"))),
    sensitive("doctor", sa.String(100), nullable=True), sensitive("issued_on", sa.Date, nullable=True),
    sensitive("dose_value", sa.Numeric(13, 6), nullable=True), sensitive("unit", sa.String(32), nullable=True),
    sa.Column("frequency", sa.Integer), sensitive("route", sa.String(80), nullable=True),
    sa.Column("course_start", sa.Date), sa.Column("course_end", sa.Date),
    sa.Column("daily_times", ARRAY(sa.String(5))), sa.Column("special_populations", ARRAY(sa.String(32))),
    sensitive("private_photo_key", sa.String(64), nullable=True),
    timestamp("confirmed_at", nullable=True), timestamp("held_at", nullable=True),
    sa.Column("horizon_days", sa.Integer), sa.Column("generated_through", sa.Date),
)
medication_plans = table(
    "medication_plans", pk(), fk("order_id", "medication_orders.id", cascade=True), timestamp("scheduled_at"),
    sa.UniqueConstraint("order_id", "scheduled_at", name="uq_medication_plans_order_schedule"),
    sa.Index("ix_medication_plans_due", "scheduled_at"),
)
medication_checkins = table(
    "medication_checkins", pk(), fk("plan_id", "medication_plans.id", cascade=True),
    fk("actor_user_id", "users.id", nullable=True), timestamp("taken_at", nullable=True), created(),
    timestamp("scheduled_at", nullable=True), timestamp("recorded_at", nullable=True),
    sa.Column("status", choice("medication_checkin_status", ("taken", "missed", "skipped")),
              nullable=False, server_default="taken"),
    sa.UniqueConstraint("plan_id", name="uq_medication_checkins_plan"),
)
safety_screenings = table(
    "safety_screenings", pk(), fk("order_id", "medication_orders.id", cascade=True),
    sa.Column("result", sa.JSON, nullable=False), created(),
)
medication_notifications = table(
    "medication_notifications", pk(), fk("plan_id", "medication_plans.id", cascade=True), created(),
    sa.UniqueConstraint("plan_id", name="uq_medication_notifications_plan"),
)
metrics = table(
    "metrics", pk(), member_fk(), sensitive("metric_name", sa.String(100)),
    sa.Column("type", choice("metric_type", ("blood_pressure_systolic", "blood_pressure_diastolic", "blood_glucose",
                                            "heart_rate", "weight", "body_temperature", "blood_oxygen", "other")), nullable=False),
    sensitive("value", sa.Float), sensitive("unit", sa.String(100)),
    sensitive("measurement_condition", sa.JSON, nullable=True),
    sensitive("quality", sa.JSON, nullable=True), timestamp("measured_at"),
    sa.Column("source", choice("metric_source", ("manual", "simulated_device")), nullable=False),
    sa.Column("risk_level", choice("metric_risk", RISK_LEVELS), nullable=False),
    sa.Column("need_human_review", sa.Boolean, nullable=False),
    sa.CheckConstraint("length(trim(unit)) > 0", name="ck_metrics_unit"),
)
follow_ups = table(
    "follow_ups", pk(), member_fk(), sensitive("title", sa.String(200)), timestamp("due_at"),
    sa.Column("status", choice("follow_up_status", ("suggested", "pending", "completed", "cancelled")), nullable=False), created(),
)
risk_alerts = table(
    "risk_alerts", pk(), member_fk(), sa.Column("risk_level", choice("alert_risk", RISK_LEVELS), nullable=False),
    sa.Column("need_human_review", sa.Boolean, nullable=False), fk("metric_id", "metrics.id", nullable=True),
    sensitive("message", sa.String(500), nullable=True), sensitive("rule_id", sa.String(100), nullable=True),
    sensitive("record_ids", sa.JSON, nullable=True), created(), timestamp("resolved_at", nullable=True),
)
chronic_plans = table(
    "chronic_plans", pk(), member_fk(), sensitive("condition_name", sa.String(100)),
    sensitive("doctor_goal", sa.JSON), sa.Column("status", choice("chronic_plan_status", ("active", "paused", "completed")), nullable=False),
    sa.Column("start_date", sa.Date, nullable=False), sa.Column("review_date", sa.Date, nullable=True),
    fk("created_by", "users.id"), created(), timestamp("updated_at", default=True),
)
monitoring_schedules = table(
    "monitoring_schedules", pk(), member_fk(), fk("plan_id", "chronic_plans.id", nullable=True, cascade=True),
    sa.Column("metric_type", choice("schedule_metric_type", ("blood_pressure_systolic", "blood_pressure_diastolic", "blood_glucose",
                                                               "heart_rate", "weight", "body_temperature", "blood_oxygen", "other")), nullable=False),
    sa.Column("frequency", sa.String(40), nullable=False), sensitive("measurement_condition", sa.JSON, nullable=True),
    timestamp("next_due_at"), sa.Column("status", choice("schedule_status", ("active", "paused", "completed")), nullable=False), created(),
)
follow_up_answers = table(
    "follow_up_answers", pk(), fk("follow_up_id", "follow_ups.id", cascade=True), member_fk(),
    sensitive("answers", sa.JSON), sensitive("summary", sa.JSON, nullable=True), timestamp("completed_at", nullable=True), created(),
    sa.UniqueConstraint("follow_up_id", name="uq_follow_up_answers_follow_up"),
)
visit_packages = table(
    "visit_packages", pk(), member_fk(), timestamp("from_at"), timestamp("to_at"),
    sa.Column("status", choice("visit_package_status", ("uploaded", "processing", "completed", "failed")), nullable=False),
    sensitive("payload", sa.JSON, nullable=True), sensitive("pdf_content", sa.LargeBinary, nullable=True),
    sa.Column("failure_code", sa.Integer, nullable=True), created(),
)
caregiver_notifications = table(
    "caregiver_notifications", pk(), member_fk(), fk("recipient_user_id", "users.id"),
    sa.Column("kind", sa.String(40), nullable=False), sensitive("payload", sa.JSON),
    sa.Column("status", choice("caregiver_notification_status", ("pending", "sent", "failed")), nullable=False),
    sa.Column("attempts", sa.Integer, nullable=False, server_default="0"), sensitive("failure_reason", sa.String(200), nullable=True),
    timestamp("sent_at", nullable=True), created(),
)
agent_tasks = table(
    "agent_tasks", pk(), member_fk(), fk("actor_user_id", "users.id"),
    sa.Column("task_type", sa.String(40), nullable=False),
    sa.Column("status", choice("task_status", ("uploaded", "processing", "need_confirmation", "completed", "failed")), nullable=False),
    sa.Column("failure_code", sa.Integer), created(), timestamp("updated_at", default=True),
)
agent_traces = table(
    "agent_traces", pk(), fk("task_id", "agent_tasks.id", cascade=True), sa.Column("request_id", sa.Uuid, nullable=False),
    sa.Column("stage", choice("trace_stage", ("rule", "agent", "tool", "retrieval")), nullable=False),
    sa.Column("outcome", choice("trace_outcome", ("started", "completed", "failed")), nullable=False),
    sa.Column("elapsed_ms", sa.Integer), sa.Column("tokens", sa.Integer), sa.Column("error_code", sa.Integer), created(),
)
audit_logs = table(
    "audit_logs", pk(), sa.Column("family_id", sa.Uuid, nullable=False, index=True),
    sa.Column("member_id", sa.Uuid, index=True), sa.Column("actor_user_id", sa.Uuid, nullable=False, index=True),
    sa.Column("action", choice("audit_action", ("read", "create", "update", "delete", "grant", "revoke", "export", "reset")), nullable=False),
    sa.Column("resource_type", choice("audit_resource", ("family", "member", "profile", "report", "medication", "metric", "follow_up",
                                                       "notification", "visit_package", "agent_task", "grant", "dashboard")), nullable=False),
    sa.Column("resource_id", sa.Uuid, nullable=False),
    sa.Column("outcome", choice("audit_outcome", ("allowed", "denied")), nullable=False),
    sa.Column("request_id", sa.Uuid, nullable=False, index=True), timestamp("occurred_at", default=True),
)
refresh_sessions = table(
    "refresh_sessions", pk(), fk("user_id", "users.id", cascade=True), timestamp("expires_at"),
)

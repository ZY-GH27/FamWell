"""Read-only deterministic tools. Every invocation uses the authorized task context."""
from datetime import timedelta

from sqlalchemy import func, select

from app.core.access import require_member_access
from app.core.security import ApiError, utc_now
from app.medication.service import screen_order, validate_order
from app.models.family import agent_tasks, health_profiles, medication_orders, metrics, reports, risk_alerts
from app.monitoring.service import trend
from app.api.health_queries import official_report
from app.orchestration.models import jobs, preferences
from app.orchestration.service import authorize_job, resource
from app.reports.agent import agent_payload
from app.reports.service import confirmed_rows, trends_for

TOOL_WORKFLOWS = {
    'check_access': None,
    'get_member_profile': None,
    'get_confirmed_report_items': {'report_to_followup'},
    'compute_trend': {'report_to_followup', 'metric_to_visit_prep'},
    'screen_medications': {'instruction_to_medication'},
    'classify_metric': {'metric_to_visit_prep'},
    'create_follow_up_draft': {'report_to_followup'},
    'build_visit_package': {'metric_to_visit_prep'},
}


def call_tool(db, actor, job, name):
    member = authorize_job(db, actor, job)
    workflow = job.task_type
    if name not in TOOL_WORKFLOWS or (TOOL_WORKFLOWS[name] is not None and workflow not in TOOL_WORKFLOWS[name]):
        raise ApiError(20002)
    if name == 'check_access':
        previous = db.scalar(select(agent_tasks.c.status).join(jobs, jobs.c.task_id == agent_tasks.c.id).where(
            jobs.c.session_id == job.session_id, jobs.c.expires_at > utc_now(), jobs.c.auth_version == actor.auth_version,
            agent_tasks.c.member_id == member.id, agent_tasks.c.actor_user_id == actor.id,
            agent_tasks.c.task_type == workflow, agent_tasks.c.created_at < job.created_at,
            agent_tasks.c.status.in_(('completed', 'failed')),
        ).order_by(agent_tasks.c.created_at.desc()).limit(1))
        return {'authorized': True, 'workflow': workflow, 'previous_status': previous}
    if name == 'get_member_profile':
        require_member_access(db, actor, member.id, 'profile')
        known = db.scalar(select(health_profiles.c.member_id).where(health_profiles.c.member_id == member.id))
        preference = db.execute(select(preferences.c.reminder_time, preferences.c.address_style)
                                .where(preferences.c.member_id == member.id)).mappings().first()
        return {'profile_on_file': known is not None, 'preferences': dict(preference) if preference else None}
    row = resource(db, member.id, workflow, job.resource_id)
    if name == 'get_confirmed_report_items':
        return agent_payload(confirmed_rows(db, row.id), [], 'unknown', job.task_id)
    if name == 'compute_trend':
        if workflow == 'report_to_followup':
            return [{key: entry[key] for key in ('indicator', 'yoy_change', 'yoy_percent', 'consecutive_out_of_range')}
                    for entry in trends_for(db, row.id, member.id)]
        end = row['measured_at'] + timedelta(microseconds=1)
        points = trend(db, member.id, row['type'], end - timedelta(days=7), end)['points']
        return {'points': [{key: point[key] for key in ('value', 'unit', 'glucose_context')} for point in points]}
    if name == 'screen_medications':
        now = utc_now()
        validate_order(row, now, entire_order=False)
        return {'screening': screen_order(db, row, now), 'drug_id': str(row.drug_id),
                'requires_confirmation': row.order_status != 'confirmed' or row.held_at is not None}
    if name == 'classify_metric':
        alert = db.execute(select(risk_alerts.c.message).where(risk_alerts.c.metric_id == row['id'],
                           risk_alerts.c.resolved_at.is_(None)).order_by(risk_alerts.c.created_at.desc())).scalar()
        return {key: row[key] for key in ('type', 'unit', 'measurement_condition', 'risk_level', 'need_human_review')}, alert
    if name == 'create_follow_up_draft':
        return {'title': '体检复查咨询', 'requires_confirmation': True}
    # The Agent sees summary counts only. Full PDF generation remains behind the user-confirmed business API.
    now = utc_now()
    return {'requires_confirmation': True, 'metric_count': db.scalar(select(func.count()).select_from(metrics).where(
                metrics.c.member_id == member.id, metrics.c.measured_at >= now - timedelta(days=30), metrics.c.measured_at <= now)),
            'report_count': db.scalar(select(func.count()).select_from(reports).where(
                reports.c.member_id == member.id, official_report(), reports.c.report_date >= (now - timedelta(days=30)).date())),
            'order_count': db.scalar(select(func.count()).select_from(medication_orders).where(
                medication_orders.c.member_id == member.id, medication_orders.c.order_status == 'confirmed',
                medication_orders.c.held_at.is_(None)))}

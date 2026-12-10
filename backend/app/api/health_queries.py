from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import case, exists, func, or_, select

from app.core.access import audit, require_member_access
from app.core.security import utc_now
from app.models.family import (
    RISK_LEVELS, family_members, follow_ups, medication_orders, medication_plans, metrics, reports, risk_alerts,
)

SHANGHAI = ZoneInfo('Asia/Shanghai')
DASHBOARD_LIMIT = 20


def page_data(db, query, page, page_size):
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
    return {'items': ordered_rows(db, query.offset((page - 1) * page_size).limit(page_size)),
            'page': page, 'page_size': page_size, 'total': total}


def report_query():
    r = reports.c
    return select(r.id.label('report_id'), r.member_id, r.title, r.status, r.report_date, r.created_at)


def official_report():
    from app.models.report import report_jobs

    return or_(reports.c.status == 'completed', exists().where(
        report_jobs.c.report_id == reports.c.id, report_jobs.c.confirmed_at.is_not(None),
    ))


def medication_query():
    o = medication_orders.c
    return select(o.medication_id, o.id.label('order_id'), family_members.c.family_id, o.member_id, o.name,
                  o.dosage, o.order_status, o.need_human_review, o.created_at).join(family_members)


def plan_query():
    p, o = medication_plans.c, medication_orders.c
    return (select(p.id.label('plan_id'), o.member_id, p.order_id, o.name.label('medication_name'), o.dosage, p.scheduled_at)
            .join_from(medication_plans, medication_orders).where(o.order_status == 'confirmed', o.dosage.is_not(None), o.held_at.is_(None)))


def metric_query():
    m = metrics.c
    return select(m.id.label('metric_id'), family_members.c.family_id, *[c for c in m if c.key != 'id']).join(family_members)


def follow_up_query():
    from app.models.report import report_follow_ups

    return (select(*follow_ups.c, family_members.c.family_id, report_follow_ups.c.report_id)
            .join_from(follow_ups, family_members).outerjoin(report_follow_ups))


def ordered_rows(db, query):
    return [dict(row) for row in db.execute(query).mappings()]


def dashboard(db, request, actor, member_rows):
    today = utc_now().astimezone(SHANGHAI).date()
    start = datetime.combine(today, time.min, SHANGHAI).astimezone(UTC)
    end = datetime.combine(today + timedelta(days=1), time.min, SHANGHAI).astimezone(UTC)
    r = risk_alerts.c
    severity = case({level: rank for rank, level in enumerate(RISK_LEVELS)}, value=r.risk_level)
    alert_query = (select(r.id.label('alert_id'), r.member_id, r.risk_level, r.need_human_review, r.created_at)
                   .where(r.resolved_at.is_(None)).order_by(severity.desc(), r.need_human_review.desc(), r.created_at.desc(), r.id))
    sections = (
        ('medication_plans', 'medications', 'medication', medication_orders.c.member_id,
         plan_query().where(medication_plans.c.scheduled_at >= start, medication_plans.c.scheduled_at < end)
         .order_by(medication_plans.c.scheduled_at, medication_plans.c.id)),
        ('latest_metrics', 'metrics', 'metric', metrics.c.member_id,
         metric_query().where(metrics.c.measured_at >= start, metrics.c.measured_at < end)
         .order_by(metrics.c.measured_at.desc(), metrics.c.id)),
        ('follow_ups', 'follow_ups', 'follow_up', follow_ups.c.member_id,
         follow_up_query().where(follow_ups.c.status == 'pending').order_by(follow_ups.c.due_at, follow_ups.c.id)),
        ('latest_reports', 'reports', 'report', reports.c.member_id,
         report_query().where(official_report()).order_by(reports.c.report_date.desc().nulls_last(), reports.c.created_at.desc(), reports.c.id)),
        ('risk_alerts', 'notifications', 'notification', r.member_id, alert_query),
    )
    unavailable = []
    data = {}
    for name, scope, resource, member_column, query in sections:
        authorized_ids = []
        for candidate in member_rows:
            if candidate.user_id is None or candidate.accepted_at is None:
                continue
            member = require_member_access(db, actor, candidate.id, scope, allow_missing_scope=True)
            if member:
                authorized_ids.append(member.id)
                audit(db, request, actor, member.family_id, member.id, 'read', resource)
            elif name not in unavailable:
                unavailable.append(name)
        data[name] = ordered_rows(db, query.where(member_column.in_(authorized_ids)).limit(DASHBOARD_LIMIT)) if authorized_ids else []
    copy = request.app.state.contract['x-risk-copy']
    alerts = data['risk_alerts']
    for alert in alerts:
        alert['message'] = copy[alert['risk_level']]
    return {**data, 'unavailable_sections': unavailable,
            'risk_level': max((item['risk_level'] for item in alerts), key=RISK_LEVELS.index, default='info'),
            'need_human_review': any(item['need_human_review'] for item in alerts)}

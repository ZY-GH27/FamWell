from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from statistics import mean
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph, SimpleDocTemplate
from fastapi.encoders import jsonable_encoder
from sqlalchemy import insert, select, update

from agent_tools.monitor_rules import assess, canonical_unit, quality_check, rules
from app.api.health_queries import follow_up_query, official_report, ordered_rows, report_query
from app.core.access import active_grant_conditions, active_memberships, audit, require_member_access
from app.core.security import ApiError, utc_now
from app.models.family import (
    RISK_LEVELS, caregiver_notifications, chronic_plans, family_members, follow_up_answers, follow_ups, grants,
    medication_checkins, medication_orders, medication_plans, member_roles, metrics, monitoring_schedules,
    reports, risk_alerts, users, visit_packages,
)
from app.models.report import confirmed_report_items, report_jobs

SHANGHAI = ZoneInfo('Asia/Shanghai')


def metric_row(db, metric_id):
    query = select(metrics, family_members.c.family_id).join(family_members).where(metrics.c.id == metric_id)
    row = db.execute(query).mappings().one()
    return dict(row)


def _recent_abnormal_ids(db, member_id, metric_type, measured_at, context):
    start = measured_at - timedelta(days=rules()['risk']['sustained_window_days'])
    query = select(metrics.c.id).where(
        metrics.c.member_id == member_id, metrics.c.type == metric_type,
        metrics.c.measured_at >= start, metrics.c.measured_at <= measured_at,
        metrics.c.risk_level.in_(['attention', 'urgent']),
    )
    if context:
        query = query.where(metrics.c.measurement_condition['glucose_context'].as_string() == context)
    return db.scalars(query.order_by(metrics.c.measured_at.desc(), metrics.c.id).limit(2)).all()


def _duplicate(db, member_id, body, condition):
    rows = db.execute(select(metrics.c.id, metrics.c.unit, metrics.c.measurement_condition).where(
        metrics.c.member_id == member_id, metrics.c.type == body.type, metrics.c.value == body.value,
        metrics.c.source == body.source,
        metrics.c.measured_at.between(body.measured_at - timedelta(minutes=5), body.measured_at + timedelta(minutes=5)),
    ).order_by(metrics.c.measured_at.desc(), metrics.c.id)).all()
    return next((row.id for row in rows if (row.measurement_condition or {}) == condition
                 and canonical_unit(body.type, row.unit) == canonical_unit(body.type, body.unit)), None)


def create_metric(db, request, actor, body):
    member = require_member_access(db, actor, body.member_id, 'metrics', family_id=body.family_id, write=True)
    condition = body.measurement_condition.model_dump(exclude_defaults=True) if body.measurement_condition else {}
    issues = quality_check(body.type, body.value, body.unit, condition)
    if body.type == 'blood_glucose' and not condition.get('glucose_context'):
        issues.append({'code': 'missing_glucose_context', 'message': '请选择空腹、餐后或随机血糖'})
    if body.measured_at > utc_now():
        issues.append({'code': 'future_measurement', 'message': '测量时间不能晚于当前时间'})
    preliminary = assess(body.type, body.value, condition)
    if issues:
        details = {'issues': issues, 'accepted': False}
        # Symptom-only emergency flags are independent of a rejected numeric value.
        symptom_risk = assess('other', 0, condition)
        if symptom_risk['risk_level'] == 'emergency' or (
                canonical_unit(body.type, body.unit) and preliminary['risk_level'] == 'emergency'):
            details['risk_alert'] = {**(symptom_risk if symptom_risk['risk_level'] == 'emergency' else preliminary),
                                     'agent_skipped': True}
        raise ApiError(50001, details)
    duplicate_id = _duplicate(db, member.id, body, condition)
    if duplicate_id:
        existing = metric_row(db, duplicate_id)
        result = {'metric': public_metric(existing), 'duplicate': True, 'merged_into_record_id': duplicate_id,
                  'message': '5 分钟内存在相同记录，已合并，未重复写入'}
        alert = db.execute(select(risk_alerts.c.id, risk_alerts.c.rule_id, risk_alerts.c.message)
                           .where(risk_alerts.c.metric_id == duplicate_id)).first()
        if alert:
            result['risk_alert'] = dict(alert_id=alert.id, rule_id=alert.rule_id, message=alert.message,
                                        risk_level=existing['risk_level'], need_human_review=existing['need_human_review'])
        if preliminary['risk_level'] == 'emergency':
            result.update(message=preliminary['message'], risk_alert={**result.get('risk_alert', {}),
                          **preliminary, 'agent_skipped': True})
        return result
    recent = (_recent_abnormal_ids(db, member.id, body.type, body.measured_at, condition.get('glucose_context'))
              if preliminary['risk_level'] == 'attention' else [])
    risk = assess(body.type, body.value, condition, recent_abnormal_count=len(recent) + 1)
    quality = {'status': 'accepted', 'warnings': []}
    metric_id = db.scalar(insert(metrics).values(
        member_id=member.id, metric_name=body.metric_name, type=body.type, value=body.value, unit=body.unit,
        measured_at=body.measured_at, source=body.source, measurement_condition=condition,
        quality=quality, risk_level=risk['risk_level'], need_human_review=risk['need_human_review'],
    ).returning(metrics.c.id))
    if risk['risk_level'] != 'info':
        alert_id = db.scalar(insert(risk_alerts).values(
            member_id=member.id, metric_id=metric_id, risk_level=risk['risk_level'],
            need_human_review=risk['need_human_review'], message=risk['message'], rule_id=risk['rule_id'],
            record_ids=[str(item) for item in [*recent, metric_id]],
        ).returning(risk_alerts.c.id))
        if risk['risk_level'] == 'urgent' and db.scalar(select(follow_ups.c.id).where(
                follow_ups.c.member_id == member.id, follow_ups.c.status.in_(['suggested', 'pending']),
                follow_ups.c.title == '监测持续异常：咨询医生并按计划复查').limit(1)) is None:
            follow_up_id = db.scalar(insert(follow_ups).values(
                member_id=member.id, title='监测持续异常：咨询医生并按计划复查',
                due_at=utc_now() + timedelta(days=1), status='suggested',
            ).returning(follow_ups.c.id))
            audit(db, request, actor, member.family_id, member.id, 'create', 'follow_up', follow_up_id)
        if risk['risk_level'] == 'emergency':
            # Emergency output is rule-only; no Agent invocation is allowed on this path.
            risk['agent_skipped'] = True
        else:
            notify(db, request, actor, member.id, 'risk_alert', alert_id)
        audit(db, request, actor, member.family_id, member.id, 'create', 'notification', alert_id)
    audit(db, request, actor, member.family_id, member.id, 'create', 'metric', metric_id)
    return {'metric': public_metric(metric_row(db, metric_id)), 'duplicate': False, 'merged_into_record_id': None,
            'message': risk['message'], 'risk_alert': {**risk, **({'alert_id': alert_id} if risk['risk_level'] != 'info' else {})}}


def public_metric(row):
    data = dict(row)
    data['metric_id'] = data.pop('id')
    return data


def trend(db, member_id, metric_type, start, end):
    rows = db.execute(select(metrics).where(
        metrics.c.member_id == member_id, metrics.c.type == metric_type,
        metrics.c.measured_at >= start, metrics.c.measured_at < end,
    ).order_by(metrics.c.measured_at, metrics.c.id)).mappings().all()
    return {'member_id': member_id, 'type': metric_type, 'from': start, 'to': end,
            'points': [metric_point(row) for row in rows]}


def metric_point(row):
    return {'measured_at': row['measured_at'], 'value': row['value'], 'unit': row['unit'],
            'source': row['source'], 'metric_id': row['id'],
            'glucose_context': (row['measurement_condition'] or {}).get('glucose_context') if row['type'] == 'blood_glucose' else None}


def create_plan(db, request, actor, body):
    member = require_member_access(db, actor, body.member_id, 'follow_ups', family_id=body.family_id, write=True)
    if (body.review_date and body.review_date < body.start_date) or any(
            quality_check(goal.metric_type, goal.target_value, goal.unit) for goal in body.doctor_goal):
        raise ApiError(10002)
    plan_id = db.scalar(insert(chronic_plans).values(
        member_id=member.id, condition_name=body.condition_name,
        doctor_goal=[goal.model_dump(mode='json') for goal in body.doctor_goal], status='active',
        start_date=body.start_date, review_date=body.review_date, created_by=actor.id,
    ).returning(chronic_plans.c.id))
    if body.review_date:
        due = datetime.combine(body.review_date, time(9), SHANGHAI)
        task_id = db.scalar(insert(follow_ups).values(member_id=member.id, title='慢病计划复查',
                            due_at=due, status='pending').returning(follow_ups.c.id))
        audit(db, request, actor, member.family_id, member.id, 'create', 'follow_up', task_id)
        notify(db, request, actor, member.id, 'follow_up', task_id)
    audit(db, request, actor, member.family_id, member.id, 'create', 'follow_up', plan_id)
    return dict(db.execute(select(chronic_plans).where(chronic_plans.c.id == plan_id)).mappings().one())


def create_schedule(db, request, actor, body):
    member = require_member_access(db, actor, body.member_id, 'follow_ups', family_id=body.family_id, write=True)
    if body.plan_id and db.scalar(select(chronic_plans.c.id).where(chronic_plans.c.id == body.plan_id, chronic_plans.c.member_id == member.id)) is None:
        raise ApiError(20002)
    schedule_id = db.scalar(insert(monitoring_schedules).values(member_id=member.id, status='active',
        **body.model_dump(exclude={'family_id', 'member_id'})).returning(monitoring_schedules.c.id))
    audit(db, request, actor, member.family_id, member.id, 'create', 'follow_up', schedule_id)
    return dict(db.execute(select(monitoring_schedules).where(monitoring_schedules.c.id == schedule_id)).mappings().one())


def occurrences(schedule, start, end):
    first = schedule['next_due_at'].astimezone(UTC)
    if schedule['frequency'] == 'once':
        return [first] if start <= first < end else []
    step = timedelta(days=1 if schedule['frequency'] == 'daily' else 7)
    delta = start - first
    offset, remainder = divmod(delta, step)
    first += max(0, offset + bool(remainder)) * step
    return [first + i * step for i in range(max(0, (end - first + step - timedelta(microseconds=1)) // step))]


def complete_follow_up(db, request, actor, follow_up_id, answers):
    member_id = db.scalar(select(follow_ups.c.member_id).where(follow_ups.c.id == follow_up_id))
    if member_id is None:
        raise ApiError(20002)
    member = require_member_access(db, actor, member_id, 'follow_ups', write=True)
    existing = db.scalar(select(follow_up_answers.c.id).where(follow_up_answers.c.follow_up_id == follow_up_id))
    status = db.scalar(select(follow_ups.c.status).where(follow_ups.c.id == follow_up_id).with_for_update())
    if existing or status != 'pending':
        raise ApiError(60001)
    summary = {**answers, 'need_human_review': True, 'review_note': '医学决策需由医生确认'}
    db.execute(insert(follow_up_answers).values(follow_up_id=follow_up_id, member_id=member.id, answers=answers, summary=summary, completed_at=utc_now()))
    db.execute(update(follow_ups).where(follow_ups.c.id == follow_up_id).values(status='completed'))
    audit(db, request, actor, member.family_id, member.id, 'update', 'follow_up', follow_up_id)
    return {'follow_up_id': follow_up_id, 'status': 'completed', 'summary': summary}


def _week_bounds(week: date | None):
    local = utc_now().astimezone(SHANGHAI).date()
    start_date = week or (local - timedelta(days=local.weekday()))
    if start_date.weekday() != 0 or start_date > date.max - timedelta(days=8):
        raise ApiError(10002)
    start = datetime.combine(start_date, time.min, SHANGHAI).astimezone(UTC)
    return start_date, start, start + timedelta(days=7)


def weekly_report(db, request, actor, member_id, week=None):
    member = require_member_access(db, actor, member_id, 'roster')
    scopes = {scope: require_member_access(db, actor, member_id, scope, allow_missing_scope=True)
              for scope in ('metrics', 'medications', 'reports', 'follow_ups')}
    if not any(scopes.values()):
        raise ApiError(20002)
    start_date, start, end = _week_bounds(week)
    rows = db.execute(select(metrics).where(metrics.c.member_id == member.id,
        metrics.c.measured_at >= start, metrics.c.measured_at < end).order_by(metrics.c.measured_at, metrics.c.id)).mappings().all() if scopes['metrics'] else []
    grouped = defaultdict(list)
    for row in rows:
        context = metric_point(row)['glucose_context']
        grouped[(row['type'], canonical_unit(row['type'], row['unit']) or row['unit'], context or '')].append(row)
    stats, trends = [], []
    for (metric_type, unit, context), items in sorted(grouped.items()):
        values = [item['value'] for item in items]
        stats.append({'type': metric_type, 'unit': unit, 'glucose_context': context or None, 'mean': round(mean(values), 2),
                      'highest': max(values), 'lowest': min(values),
                      'abnormal_count': sum(item['risk_level'] != 'info' for item in items),
                      'record_ids': [item['id'] for item in items]})
        trends.append({'member_id': member.id, 'type': metric_type, 'from': start, 'to': end,
                       'points': [metric_point(item) for item in items]})
    tasks = ordered_rows(db, follow_up_query().where(follow_ups.c.member_id == member.id,
        follow_ups.c.due_at >= start, follow_ups.c.due_at < end).order_by(follow_ups.c.due_at, follow_ups.c.id)) if scopes['follow_ups'] else []
    report_rows = ordered_rows(db, report_query().where(reports.c.member_id == member.id, official_report(),
        reports.c.report_date >= start_date, reports.c.report_date < start_date + timedelta(days=7))
        .order_by(reports.c.report_date, reports.c.id)) if scopes['reports'] else []
    risk = max((row['risk_level'] for row in rows), key=RISK_LEVELS.index, default='info')
    for scope, resource in (('metrics','metric'), ('medications','medication'), ('reports','report'), ('follow_ups','follow_up')):
        if scopes[scope]:
            audit(db, request, actor, member.family_id, member.id, 'read', resource)
    return {'member_id': member.id, 'week': start_date, 'summary': '已汇总本周可访问的原始记录。',
            'metrics': trends, 'statistics': stats, 'reports': report_rows, 'follow_ups': tasks,
            'todos': [row for row in tasks if row['status'] == 'pending'], 'risk_level': risk,
            'need_human_review': any(row['need_human_review'] for row in rows),
            'unavailable_sections': [key for key, allowed in scopes.items() if not allowed],
            'medication_adherence': adherence_summary(db, member.id, start, end) if scopes['medications'] else None}


def adherence_summary(db, member_id, start, end):
    from app.api.medications import plan_rows

    rows = db.execute(plan_rows(member_id).where(
        medication_orders.c.drug_id.is_not(None), medication_plans.c.scheduled_at >= start,
        medication_plans.c.scheduled_at < end, medication_plans.c.scheduled_at <= utc_now(),
    ).order_by(medication_plans.c.scheduled_at, medication_plans.c.id)).all()
    planned = len(rows)
    taken = sum(item.status == 'taken' for item in rows)
    return {'planned': planned, 'taken': taken, 'ratio': round(taken / planned, 3) if planned else None,
            'record_ids': [item.plan_id for item in rows]}


@lru_cache(maxsize=1)
def visit_font():
    for path in (Path('/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'), Path('C:/Windows/Fonts/simsun.ttc')):
        if path.is_file():
            pdfmetrics.registerFont(TTFont('FamWellCJK', str(path), subfontIndex=0))
            return 'FamWellCJK'
    pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light'))
    return 'STSong-Light'


def render_visit_pdf(payload):
    buf = BytesIO()
    font = visit_font()
    body = ParagraphStyle('body', fontName=font, fontSize=10, leading=15, wordWrap='CJK', spaceAfter=5)
    heading = ParagraphStyle('heading', parent=body, fontSize=14, leading=20, spaceBefore=10, keepWithNext=True)
    story = []

    def section(title, rows):
        story.append(Paragraph(title, heading))
        story.extend(Paragraph(escape(text), body) for text in rows or ['无记录'])

    section('康护家就诊资料包', ['仅供就医沟通，不替代诊断或治疗。时间按 Asia/Shanghai 展示。'])
    report_lines = []
    for report in payload['report_summaries']:
        report_lines.append(f"{report['report_date']}  {report['title']}")
        report_lines.extend(f"{item['name']}：{item['value']:g} {item['unit']}" for item in report['indicators'])
        if not report['indicators']:
            report_lines.append('无可展示的人工确认指标')
    section('近期报告', report_lines)
    section('当前用药', [f"{r['name']}  {r['dosage']}" for r in payload['current_medications']])
    section('近 30 天监测', [f"{datetime.fromisoformat(r['measured_at']).astimezone(SHANGHAI):%Y-%m-%d %H:%M}  "
        f"{r['metric_name']}  {r['value']:g} {r['unit']}  " + ('模拟设备' if r['source'] == 'simulated_device' else '手工录入')
        for r in payload['monitoring_trend']])
    section('过敏史', payload['allergies'])
    section('待咨询问题', payload['questions'])
    def page_footer(canvas, document):
        canvas.saveState()
        canvas.setFont(font, 9)
        canvas.drawRightString(document.pagesize[0] - document.rightMargin, 35, f'第 {document.page} 页')
        canvas.restoreState()

    SimpleDocTemplate(buf, pagesize=A4, title='康护家就诊资料包').build(story, onFirstPage=page_footer, onLaterPages=page_footer)
    return buf.getvalue()


def visit_package(db, request, actor, member_id, start, end):
    member = require_member_access(db, actor, member_id, 'profile', write=False)
    # Sensitive profile and allergy data are never returned to a caregiver.
    if member.user_id != actor.id:
        raise ApiError(20002)
    if start >= end or end - start > timedelta(days=30) or end > utc_now() + timedelta(minutes=5):
        raise ApiError(10002)
    metric_rows = ordered_rows(db, select(metrics).where(metrics.c.member_id == member.id,
        metrics.c.measured_at >= end - timedelta(days=30), metrics.c.measured_at < end)
        .order_by(metrics.c.measured_at, metrics.c.id).limit(2001))
    if len(metric_rows) > 2000:
        raise ApiError(80002)
    report_rows = db.execute(select(reports.c.id, reports.c.title, reports.c.report_date).where(
        reports.c.member_id == member.id, official_report(),
        reports.c.report_date >= start.astimezone(SHANGHAI).date(),
        reports.c.report_date <= end.astimezone(SHANGHAI).date(),
    ).order_by(reports.c.report_date.desc(), reports.c.id)).mappings().all()
    summaries = {row['id']: {**row, 'indicators': []} for row in report_rows}
    c = confirmed_report_items.c
    fields = db.execute(select(c.report_id, c.field_id, c.corrected, c.normalized_value, c.normalized_unit)
        .where(c.report_id.in_(summaries), c.member_id == member.id, c.excluded.is_(False),
               c.normalized_value.is_not(None), c.normalized_unit.is_not(None))
        .order_by(c.corrected['flag'].as_string().in_(['high', 'low']).desc().nulls_last(), c.field_id))
    for row in fields:
        items = summaries[row.report_id]['indicators']
        if len(items) < 5:
            items.append(dict(record_id=row.field_id, name=row.corrected['name'], value=row.normalized_value,
                              unit=row.normalized_unit, flag=row.corrected.get('flag', 'unknown')))
    medications = ordered_rows(db, select(medication_orders.c.name, medication_orders.c.dosage,
        medication_orders.c.order_status).where(medication_orders.c.member_id == member.id,
        medication_orders.c.order_status == 'confirmed', medication_orders.c.held_at.is_(None),
        medication_orders.c.dosage.is_not(None)).order_by(medication_orders.c.created_at, medication_orders.c.id))
    payload = {'member_id': member.id, 'from': start, 'to': end, 'report_summaries': list(summaries.values()),
               'current_medications': medications,
               'monitoring_trend': [{'metric_name': row['metric_name'], **metric_point(row)} for row in metric_rows],
               'allergies': [],
               'questions': []}
    # The database profile is deliberately queried separately and never included in logs.
    from app.models.family import health_profiles
    profile = db.execute(select(health_profiles.c.allergies).where(health_profiles.c.member_id == member.id)).scalar()
    payload['allergies'] = profile or []
    questions = db.scalars(select(report_jobs.c.questions).where(report_jobs.c.report_id.in_([r['id'] for r in report_rows])))
    for item in questions:
        if item and item.get('confirmed'):
            payload['questions'].extend(item['items'])
    for answers in db.scalars(select(follow_up_answers.c.answers).where(follow_up_answers.c.member_id == member.id,
                               follow_up_answers.c.completed_at >= start, follow_up_answers.c.completed_at < end)):
        payload['questions'].extend(answers.get('concerns_for_doctor', []))
    payload['questions'] = list(dict.fromkeys(payload['questions']))
    payload = jsonable_encoder(payload)
    try:
        pdf_bytes = render_visit_pdf(payload)
    except Exception:
        raise ApiError(10005) from None
    package_id = db.scalar(insert(visit_packages).values(member_id=member.id, from_at=start, to_at=end, status='completed', payload=payload, pdf_content=pdf_bytes).returning(visit_packages.c.id))
    audit(db, request, actor, member.family_id, member.id, 'export', 'visit_package', package_id)
    return {'id': package_id, 'member_id': member.id, 'status': 'completed', 'payload': payload, 'pdf_content': pdf_bytes}


def eligible_recipients(db, member):
    return db.scalars(select(grants.c.grantee_user_id).join(family_members,
        family_members.c.user_id == grants.c.grantee_user_id).join(member_roles).join(users,
        users.c.id == grants.c.grantee_user_id).where(
            grants.c.member_id == member.id, grants.c.scopes.any('notifications'), active_grant_conditions(utc_now()),
            family_members.c.family_id == member.family_id, active_memberships(), member_roles.c.role == 'caregiver',
            users.c.is_active.is_(True), users.c.is_demo_admin.is_(False)).distinct()).all()


def deliver_in_app(notification_id):
    # Committing a sent row makes it available in the recipient's authenticated inbox.
    return True


def deliver(db, notification_id):
    try:
        sent = deliver_in_app(notification_id)
    except Exception:
        sent = False
    return dict(db.execute(update(caregiver_notifications).where(caregiver_notifications.c.id == notification_id)
        .values(status='sent' if sent else 'failed', attempts=caregiver_notifications.c.attempts + 1,
                sent_at=utc_now() if sent else None, failure_reason=None if sent else 'in_app_delivery_failed')
        .returning(caregiver_notifications)).mappings().one())


def notify(db, request, actor, member_id, kind, resource_id):
    member = require_member_access(db, actor, member_id, 'notifications', write=True)
    table = risk_alerts if kind == 'risk_alert' else follow_ups
    if db.scalar(select(table.c.id).where(table.c.id == resource_id, table.c.member_id == member.id)) is None:
        raise ApiError(20002)
    items = []
    for recipient in eligible_recipients(db, member):
        query = select(caregiver_notifications).where(
            caregiver_notifications.c.member_id == member.id,
            caregiver_notifications.c.recipient_user_id == recipient,
            caregiver_notifications.c.kind == kind,
            caregiver_notifications.c.payload['resource_id'].as_string() == str(resource_id))
        previous = db.execute(query).mappings().first()
        if previous:
            items.append(dict(previous))
            continue
        notification_id = db.scalar(insert(caregiver_notifications).values(member_id=member.id, recipient_user_id=recipient,
            kind=kind, payload={'resource_id': str(resource_id), 'message': '成员有一条新的站内提醒。'},
            status='pending').returning(caregiver_notifications.c.id))
        items.append(deliver(db, notification_id))
        audit(db, request, actor, member.family_id, member.id, 'create', 'notification', notification_id)
    return {'items': items, 'recipient_count': len(items)}


def retry_notification(db, request, actor, notification_id):
    member_id = db.scalar(select(caregiver_notifications.c.member_id).where(caregiver_notifications.c.id == notification_id))
    if member_id is None:
        raise ApiError(20002)
    member = require_member_access(db, actor, member_id, 'notifications', write=True)
    row = db.execute(select(caregiver_notifications).where(caregiver_notifications.c.id == notification_id)
                     .with_for_update()).first()
    if row is None or row.recipient_user_id not in eligible_recipients(db, member):
        raise ApiError(20002)
    if row.status != 'failed':
        raise ApiError(10009)
    result = deliver(db, notification_id)
    audit(db, request, actor, member.family_id, member.id, 'update', 'notification', notification_id)
    return result

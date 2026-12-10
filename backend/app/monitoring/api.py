from datetime import date, datetime, time, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response
from pydantic import AwareDatetime
from sqlalchemy import select

from agent_tools.device_sim.service import SCENARIOS, generate
from app.api.family_schemas import MetricType
from app.api.family import Page, PageSize, response
from app.core.access import audit, require_member_access
from app.core.security import Actor, ApiError, DB, utc_now
from app.monitoring import agent, service
from app.monitoring.schemas import (ChronicPlanCreate, FollowUpQuestionnaire, MetricCreate,
                                    MonitoringScheduleCreate, NotificationCreate, Payload, VisitPackageCreate)
from app.models.family import (caregiver_notifications, chronic_plans, follow_up_answers, follow_ups, metrics,
                               monitoring_schedules, risk_alerts, visit_packages)

router = APIRouter(tags=['monitoring', 'follow_ups'])
Start = Annotated[AwareDatetime | None, Query(alias='from')]
End = Annotated[AwareDatetime | None, Query(alias='to')]


def public_visit_package(row):
    payload = row['payload']
    return dict(id=row['id'], member_id=row['member_id'], status=row['status'], payload=payload,
                report_ids=[item['id'] for item in payload['report_summaries']], questions=payload['questions'], failure=None)


@router.post('/metrics', status_code=201, operation_id='create_metric')
def create_metric(body: MetricCreate, request: Request, db: DB, actor: Actor):
    result = service.create_metric(db, request, actor, body)
    metric = result.pop('metric')
    metric.update(result)
    return response(db, request, metric)


class SimulationRequest(Payload):
    family_id: UUID
    member_id: UUID
    scenario: SCENARIOS


@router.post('/metrics/simulation', operation_id='preview_simulated_metrics')
def preview_simulated_metrics(body: SimulationRequest, request: Request, db: DB, actor: Actor):
    require_member_access(db, actor, body.member_id, 'metrics', family_id=body.family_id, write=True)
    return response(db, request, generate(body.scenario))


@router.get('/metrics/trends', operation_id='get_metric_trends')
def get_metric_trends(member_id: UUID, type: MetricType, request: Request, db: DB, actor: Actor,
                      start: Start = None, end: End = None):
    member = require_member_access(db, actor, member_id, 'metrics')
    end_at = end or utc_now()
    start_at = start or end_at - timedelta(days=7)
    if start_at >= end_at or end_at - start_at > timedelta(days=90):
        raise ApiError(10002, {'issues': [{'location': 'query', 'type': 'invalid'}]})
    data = service.trend(db, member.id, type, start_at, end_at)
    audit(db, request, actor, member.family_id, member.id, 'read', 'metric')
    return response(db, request, data)


class MonitorAgentRequest(Payload):
    member_id: UUID
    metric_id: UUID


@router.post('/monitoring/agent', operation_id='create_monitor_agent_task')
def monitor_agent(body: MonitorAgentRequest, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, body.member_id, 'metrics')
    metric = db.execute(select(metrics).where(metrics.c.id == body.metric_id, metrics.c.member_id == member.id)).mappings().first()
    if metric is None:
        raise ApiError(20002)
    alert = db.execute(select(risk_alerts).where(
        risk_alerts.c.metric_id == body.metric_id, risk_alerts.c.resolved_at.is_(None),
    )).mappings().first()
    if metric['risk_level'] == 'emergency':
        result = agent.emergency_result()
    else:
        end = metric['measured_at'] + timedelta(microseconds=1)
        trend = service.trend(db, member.id, metric['type'], end - timedelta(days=7), end)
        result = agent.explain(request.app.state.settings, dict(metric), trend, dict(alert) if alert else None)
    audit(db, request, actor, member.family_id, member.id, 'read', 'metric', body.metric_id)
    return response(db, request, result)


@router.post('/chronic-plans', status_code=201, operation_id='create_chronic_plan')
def create_chronic_plan(body: ChronicPlanCreate, request: Request, db: DB, actor: Actor):
    return response(db, request, service.create_plan(db, request, actor, body))


@router.get('/chronic-plans', operation_id='list_chronic_plans')
def list_chronic_plans(member_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    member = require_member_access(db, actor, member_id, 'follow_ups')
    query = select(chronic_plans).where(chronic_plans.c.member_id == member.id).order_by(chronic_plans.c.start_date.desc(), chronic_plans.c.id)
    data = service_data_page(db, query, page, page_size)
    audit(db, request, actor, member.family_id, member.id, 'read', 'follow_up')
    return response(db, request, data)


@router.post('/monitoring-schedules', status_code=201, operation_id='create_monitoring_schedule')
def create_monitoring_schedule(body: MonitoringScheduleCreate, request: Request, db: DB, actor: Actor):
    return response(db, request, service.create_schedule(db, request, actor, body))


@router.get('/monitoring-calendar', operation_id='get_monitoring_calendar')
def get_monitoring_calendar(member_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1,
                            page_size: PageSize = 20, start: Start = None, end: End = None):
    member = require_member_access(db, actor, member_id, 'follow_ups')
    start = start or datetime.combine(utc_now().astimezone(service.SHANGHAI).date(), time.min, service.SHANGHAI)
    if start.year >= 9999:
        raise ApiError(10002)
    end = end or start + timedelta(days=7)
    if start >= end or end - start > timedelta(days=31):
        raise ApiError(10002)
    query = select(monitoring_schedules).where(monitoring_schedules.c.member_id == member.id, monitoring_schedules.c.status == 'active').order_by(monitoring_schedules.c.next_due_at, monitoring_schedules.c.id)
    data = service_data_page(db, query, page, page_size)
    for item in data['items']:
        item['occurrences'] = service.occurrences(item, start, end)
    audit(db, request, actor, member.family_id, member.id, 'read', 'follow_up')
    return response(db, request, data)


def service_data_page(db, query, page, page_size):
    from app.api.health_queries import page_data
    return page_data(db, query, page, page_size)


@router.post('/follow-ups/{follow_up_id}/questionnaire', operation_id='complete_follow_up_questionnaire')
def questionnaire(follow_up_id: UUID, body: FollowUpQuestionnaire, request: Request, db: DB, actor: Actor):
    return response(db, request, service.complete_follow_up(db, request, actor, follow_up_id, body.answers.model_dump()))


@router.get('/follow-ups/{follow_up_id}/questionnaire', operation_id='get_follow_up_summary')
def follow_up_summary(follow_up_id: UUID, request: Request, db: DB, actor: Actor):
    member_id = db.scalar(select(follow_ups.c.member_id).where(follow_ups.c.id == follow_up_id))
    if member_id is None:
        raise ApiError(20002)
    member = require_member_access(db, actor, member_id, 'follow_ups')
    summary = db.scalar(select(follow_up_answers.c.summary).where(follow_up_answers.c.follow_up_id == follow_up_id))
    if summary is None:
        raise ApiError(10003)
    audit(db, request, actor, member.family_id, member.id, 'read', 'follow_up', follow_up_id)
    return response(db, request, dict(follow_up_id=follow_up_id, status='completed', summary=summary))


@router.get('/reports/weekly', operation_id='get_weekly_report')
def get_weekly_report(member_id: UUID, request: Request, db: DB, actor: Actor, week: date):
    if week.weekday() != 0:
        raise ApiError(10002)
    return response(db, request, service.weekly_report(db, request, actor, member_id, week))


@router.post('/visit-packages', status_code=201, operation_id='create_visit_package')
def create_visit_package(body: VisitPackageCreate, request: Request, db: DB, actor: Actor):
    member = require_member_access(db, actor, body.member_id, 'profile', family_id=body.family_id)
    package = service.visit_package(db, request, actor, member.id, body.from_at, body.to_at)
    return response(db, request, public_visit_package(package))


@router.get('/visit-packages/{id}', operation_id='get_visit_package')
def get_visit_package(id: UUID, request: Request, db: DB, actor: Actor):
    row = db.execute(select(visit_packages).where(visit_packages.c.id == id)).mappings().first()
    if row is None:
        raise ApiError(20002)
    member = require_member_access(db, actor, row['member_id'], 'profile')
    if member.user_id != actor.id:
        raise ApiError(20002)
    audit(db, request, actor, member.family_id, member.id, 'read', 'visit_package', id)
    return response(db, request, public_visit_package(row))


@router.get('/visit-packages/{id}/download', operation_id='download_visit_package')
def download_visit_package(id: UUID, request: Request, db: DB, actor: Actor, download: bool = True):
    row = db.execute(select(visit_packages).where(visit_packages.c.id == id)).mappings().first()
    if row is None:
        raise ApiError(20002)
    member = require_member_access(db, actor, row['member_id'], 'profile')
    if member.user_id != actor.id:
        raise ApiError(20002)
    audit(db, request, actor, member.family_id, member.id, 'export', 'visit_package', id)
    db.commit()
    disposition = 'attachment' if download else 'inline'
    return Response(row['pdf_content'], media_type='application/pdf', headers={
        'Content-Disposition': f'{disposition}; filename="famwell-visit-{id}.pdf"'})


@router.post('/caregiver-notifications', status_code=201, operation_id='create_caregiver_notification')
def create_caregiver_notification(body: NotificationCreate, request: Request, db: DB, actor: Actor):
    return response(db, request, service.notify(db, request, actor, body.member_id, body.kind, body.resource_id))


@router.get('/caregiver-notifications', operation_id='list_caregiver_notifications')
def list_caregiver_notifications(member_id: UUID, request: Request, db: DB, actor: Actor, page: Page = 1, page_size: PageSize = 20):
    member = require_member_access(db, actor, member_id, 'notifications')
    n = caregiver_notifications.c
    visible = (n.recipient_user_id == actor.id) & (n.status == 'sent') if member.user_id != actor.id else True
    query = select(caregiver_notifications).where(n.member_id == member.id, visible).order_by(n.created_at.desc(), n.id)
    data = service_data_page(db, query, page, page_size)
    audit(db, request, actor, member.family_id, member.id, 'read', 'notification')
    return response(db, request, data)


@router.post('/caregiver-notifications/{notification_id}/retry', operation_id='retry_caregiver_notification')
def retry_caregiver_notification(notification_id: UUID, request: Request, db: DB, actor: Actor):
    return response(db, request, service.retry_notification(db, request, actor, notification_id))

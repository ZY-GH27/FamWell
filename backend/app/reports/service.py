"""Private object storage and public report projections."""
from datetime import timedelta

from botocore.exceptions import BotoCoreError, ClientError
from sqlalchemy import select

from agent_tools.ocr.files import MAX_FILE
from app.api.health_queries import ordered_rows, report_query
from app.core.dependencies import s3_client
from app.core.security import ApiError
from app.models.family import agent_tasks, report_items, reports
from app.models.report import confirmed_report_items, report_jobs

NON_RETRYABLE = {30005}


def private_read(settings, key):
    try:
        with s3_client(settings) as client:
            response = client.get_object(Bucket=settings.object_storage_bucket, Key=key)
            with response['Body'] as stream:
                raw = stream.read(MAX_FILE + 1)
                if not raw or len(raw) > MAX_FILE:
                    raise ValueError("invalid object size")
                return raw
    except (BotoCoreError, ClientError, ValueError):
        raise ApiError(30002) from None


def failure_info(contract, code):
    if not code:
        return None
    error = contract['x-error-codes'].get(str(code), contract['x-error-codes']['10005'])
    return {'code': code, 'message': error['message'], 'retryable': code not in NON_RETRYABLE}


def job_query():
    return (select(report_jobs, reports.c.private_object_key, reports.c.report_date,
                   agent_tasks.c.status, agent_tasks.c.failure_code, agent_tasks.c.created_at)
            .join(reports, reports.c.id == report_jobs.c.report_id)
            .join(agent_tasks, agent_tasks.c.id == report_jobs.c.task_id))


def task_payload(job, contract):
    return dict(task_id=job.task_id, member_id=job.member_id, workflow='report_to_followup', status=job.status,
                trace_id=job.trace_id, progress=job.progress, result=job.result,
                failure=failure_info(contract, job.failure_code), created_at=job.created_at)


def fields_for(db, report_id):
    confirmed = confirmed_report_items.c
    fields = report_items.c
    query = (select(report_items, confirmed.corrected, confirmed.excluded)
             .outerjoin(confirmed_report_items, confirmed.field_id == fields.id)
             .where(fields.report_id == report_id))
    result = []
    for item in db.execute(query).mappings():
        if item['excluded']:
            continue
        metadata = item['ocr_metadata'] or {}
        current = {key: item[key] for key in ('name', 'value', 'unit', 'reference_range', 'confidence')}
        current.update(raw_name=metadata.get('raw_name', item['name']), report_date=metadata.get('report_date'),
                       page=metadata.get('page'), bbox=metadata.get('bbox'), flag=metadata.get('flag', 'unknown'),
                       review_reasons=metadata.get('review_reasons', []), needs_review=bool(metadata.get('review_reasons')))
        if item['corrected']:
            current.update(item['corrected'])
        result.append(dict(field_id=item['id'], source_position=item['source_position'], **current))
    return sorted(result, key=lambda item: (item['page'] or 0, (item['bbox'] or [0, 0])[1], (item['bbox'] or [0])[0], item['field_id']))


def detail(db, report_id, contract):
    row = db.execute(report_query().add_columns(reports.c.failure_code).where(reports.c.id == report_id)).mappings().one()
    data = dict(row)
    code = data.pop('failure_code')
    job = db.execute(job_query().where(report_jobs.c.report_id == report_id)).first()
    return dict(**data, fields=fields_for(db, report_id), failure=failure_info(contract, code),
                task_id=job.task_id if job else None, page_count=job.page_count if job else 0,
                confirmed=bool(job.confirmed_at) if job else row['status'] == 'completed',
                progress=job.progress if job else (100 if row['status'] == 'completed' else 0))


def confirmed_rows(db, report_id):
    return ordered_rows(db, select(confirmed_report_items).where(
        confirmed_report_items.c.report_id == report_id, confirmed_report_items.c.excluded.is_(False),
    ).order_by(confirmed_report_items.c.field_id))


def same_month_day_previous_year(value):
    if value.year == 1:
        return None
    try:
        return value.replace(year=value.year - 1)
    except ValueError:
        return value.replace(year=value.year - 1, day=28)


def trends_for(db, report_id, member_id):
    """One point per indicator/date, using that report's range. Only include history through this report."""
    current = [row for row in confirmed_rows(db, report_id) if row['normalized_value'] is not None]
    if not current:
        return []
    c = confirmed_report_items.c
    rows = ordered_rows(db, select(confirmed_report_items).where(
        c.member_id == member_id, c.excluded.is_(False), c.normalized_value.is_not(None),
        c.indicator.in_([row['indicator'] for row in current]), c.report_date <= current[0]['report_date'],
    ).order_by(c.report_date.desc(), c.confirmed_at.desc(), c.field_id))
    day = current[0]['report_date']
    anniversary = same_month_day_previous_year(day)
    limit = (anniversary - timedelta(days=45), anniversary + timedelta(days=45)) if anniversary else None
    result = []
    for item in current:
        chosen = {day: item}
        for row in rows:
            if row['indicator'] == item['indicator']:
                chosen.setdefault(row['report_date'], row)
        history = [chosen[key] for key in sorted(chosen, reverse=True)]
        consecutive = 0
        for row in history:
            if row['corrected']['flag'] not in {'high', 'low'}:
                break
            consecutive += 1
        past = min((row for row in history[1:] if limit and limit[0] <= row['report_date'] <= limit[1]),
                   key=lambda row: abs(row['report_date'] - anniversary), default=None)
        delta = round(item['normalized_value'] - past['normalized_value'], 8) if past else None
        points = [dict(report_date=row['report_date'], value=row['normalized_value'], unit=row['normalized_unit'],
                       flag=row['corrected']['flag'], reference_range=row['corrected']['reference_range'],
                       reference_unit=row['corrected']['unit'])
                  for row in reversed(history[:50])]
        result.append(dict(indicator=item['indicator'], name=item['corrected']['name'], points=points,
                           yoy_change=delta, yoy_percent=round(delta / past['normalized_value'] * 100, 6)
                           if past and past['normalized_value'] else None, consecutive_out_of_range=consecutive))
    return sorted(result, key=lambda item: item['indicator'])

"""Task-bound service credentials, separate from the public API and OCR tokens."""
from datetime import timedelta
from secrets import compare_digest
from time import monotonic
from uuid import UUID

import jwt
from fastapi import APIRouter, Header, Request
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field

from app.core.security import ApiError, DB, find_user, utc_now
from app.orchestration.models import jobs
from app.orchestration.service import query, record
from app.orchestration.tools import TOOL_WORKFLOWS, call_tool

router = APIRouter()
AUDIENCE = 'famwell-orchestration-tools'


class Invocation(BaseModel):
    model_config = ConfigDict(extra='forbid')
    member_id: UUID
    task_context: str = Field(max_length=1200)


def issue_context(settings, job):
    secret = settings.orchestration_context_secret.get_secret_value()
    if len(secret) < 32:
        raise ApiError(70001)
    now = utc_now()
    if job.lease_token is None or job.lease_until is None or min(job.lease_until, job.expires_at) <= now:
        raise ApiError(70002)
    return jwt.encode(dict(aud=AUDIENCE, task=str(job.task_id), member=str(job.member_id), lease=str(job.lease_token),
                           exp=min(job.lease_until, job.expires_at, now + timedelta(minutes=5))), secret, algorithm='HS256')


@router.post('/internal/orchestration/tools/{name}', include_in_schema=False)
def invoke(name: str, body: Invocation, db: DB, request: Request, authorization: str = Header(default='')):
    settings = request.app.state.settings
    token = settings.orchestration_tools_token.get_secret_value()
    secret = settings.orchestration_context_secret.get_secret_value()
    if len(token) < 32 or len(secret) < 32 or not compare_digest(authorization.encode(), f'Bearer {token}'.encode()):
        raise ApiError(20002)
    try:
        claims = jwt.decode(body.task_context, secret, algorithms=['HS256'], audience=AUDIENCE,
                            options={'require': ['aud', 'task', 'member', 'lease', 'exp']})
        if UUID(claims['member']) != body.member_id or name not in TOOL_WORKFLOWS:
            raise ValueError
        task_id = UUID(claims['task'])
        lease_token = UUID(claims['lease'])
    except (jwt.InvalidTokenError, ValueError, TypeError, AttributeError):
        raise ApiError(20002) from None
    job = db.execute(query().where(jobs.c.task_id == task_id).with_for_update(read=True, of=jobs)).first()
    now = utc_now()
    if (job is None or job.member_id != body.member_id or job.expires_at <= now
            or job.status != 'processing' or job.lease_token != lease_token or job.lease_until is None
            or job.lease_until <= now or not job.resource_id):
        raise ApiError(20002)
    actor = find_user(db, dict(sub=job.actor_user_id, ver=job.auth_version), 20002)
    started = monotonic()
    try:
        data = call_tool(db, actor, job, name)
    except ApiError as error:
        record(db, job, 'tool', status='failed', started=started, agent_name='orchestrator',
               tool_name=name, error_code=error.code)
        db.commit()
        raise
    record(db, job, 'tool', started=started, agent_name='orchestrator', tool_name=name)
    db.commit()
    return jsonable_encoder(data)

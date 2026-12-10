"""Separate MCP surface for AgentArts. The service token alone grants no member access."""
import os
from secrets import compare_digest
from uuid import UUID

import httpx
from fastapi import HTTPException
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel, ConfigDict, Field

DESCRIPTIONS = {
    'check_access': '检查任务授权与工作流范围。',
    'get_member_profile': '读取本人资料是否存在与显式展示偏好。',
    'get_confirmed_report_items': '读取已核对指标及规则白名单。',
    'compute_trend': '读取该任务引用的可比趋势。',
    'screen_medications': '计算只读用药初筛。',
    'classify_metric': '读取监测规则等级。',
    'create_follow_up_draft': '返回供本人确认的复查草稿。',
    'build_visit_package': '生成就诊准备摘要，完整资料走业务接口。',
}


class Invocation(BaseModel):
    model_config = ConfigDict(extra='forbid')
    member_id: UUID
    task_context: str = Field(max_length=1200)


def authorize(header):
    token = os.environ.get('ORCHESTRATION_TOOLS_TOKEN', '')
    if len(token) < 32 or not compare_digest(header.encode(), f'Bearer {token}'.encode()):
        raise HTTPException(403)


async def execute(name, member_id: UUID, task_context: str):
    origin, token = os.environ.get('ORCHESTRATION_BACKEND_URL', ''), os.environ.get('ORCHESTRATION_TOOLS_TOKEN', '')
    if not origin or len(token) < 32 or len(task_context) > 1200 or name not in DESCRIPTIONS:
        raise HTTPException(403)
    try:
        async with httpx.AsyncClient(base_url=origin, timeout=8, trust_env=False) as client:
            result = await client.post(f'/internal/orchestration/tools/{name}',
                json={'member_id': str(member_id), 'task_context': task_context},
                headers={'Authorization': f'Bearer {token}'})
        if result.status_code in (401, 403):
            raise HTTPException(403)
        result.raise_for_status()
        return result.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, 'Tool unavailable') from None


def wrapper(name):
    async def invoke(member_id: UUID, task_context: str):
        return await execute(name, member_id, task_context)
    return invoke


allowed = ['127.0.0.1:*', 'localhost:*', 'agent_tools:8100']
allowed += [part.strip() for part in os.getenv('AGENT_TOOLS_MCP_ALLOWED_HOSTS', '').split(',') if part.strip()]
mcp = FastMCP('FamWell orchestration', stateless_http=True, json_response=True,
    transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=True,
                                                 allowed_hosts=allowed, allowed_origins=[]))
for tool_name, description in DESCRIPTIONS.items():
    mcp.add_tool(wrapper(tool_name), name=tool_name, description=description)

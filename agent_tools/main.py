from contextlib import asynccontextmanager
import os
from secrets import compare_digest
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from agent_tools.drug_normalize import drug_normalize
from agent_tools.drug_screen import drug_screen
from agent_tools.ocr.files import MAX_FILE
from agent_tools.ocr.layout import recognize_report
from agent_tools.ocr.providers import provider
from agent_tools.report_rules import quality
from agent_tools.device_sim.service import generate as generate_device_data


class QualityInput(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    name: str = Field(min_length=1, max_length=100)
    value: float | None
    unit: str | None = Field(max_length=32)
    reference_range: str | None = Field(max_length=100)
    confidence: float | None = Field(ge=0, le=1)


def check_indicator(name: str, value: float | None, unit: str | None,
                    reference_range: str | None, confidence: float | None) -> dict:
    """Check report quality against the indicator dictionary and original range."""
    data = QualityInput(name=name, value=value, unit=unit, reference_range=reference_range, confidence=confidence)
    flag, reasons = quality(data.name, data.value, data.unit, data.reference_range, data.confidence)
    return {"flag": flag, "needs_review": bool(reasons), "review_reasons": reasons}


def authorize(request):
    expected = os.getenv("AGENT_TOOLS_TOKEN", "")
    if len(expected) < 32 or not compare_digest(
        request.headers.get("authorization", "").encode(), f"Bearer {expected}".encode()
    ):
        raise HTTPException(403)


# MCP manages its own lifespan. A separate mount keeps raw documents off the MCP tool surface.
try:
    from agent_tools import orchestration
    from mcp.server.fastmcp import FastMCP
    from mcp.server.transport_security import TransportSecuritySettings
except ImportError:
    mcp = None
else:
    allowed_hosts = ['127.0.0.1:*', 'localhost:*', '[::1]:*', 'agent_tools:8100']
    allowed_hosts.extend(host.strip() for host in os.environ.get('AGENT_TOOLS_MCP_ALLOWED_HOSTS', '').split(',')
                         if host.strip())
    mcp = FastMCP('FamWell tools', stateless_http=True, json_response=True,
                  transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=True,
                      allowed_hosts=allowed_hosts, allowed_origins=[]))
    mcp.add_tool(check_indicator)
    mcp.add_tool(drug_normalize)
    mcp.add_tool(drug_screen)
    mcp.add_tool(generate_device_data, name='device_sim_generate', description='生成合成模拟设备记录，不连接真实设备。')


@asynccontextmanager
async def lifespan(app):
    if mcp:
        async with mcp.session_manager.run(), orchestration.mcp.session_manager.run():
            yield
    else:
        yield


app = FastAPI(title="FamWell Agent Tools", version="0.2.0", lifespan=lifespan)


@app.get("/health")
def health():
    return {"status": "ok", "service": "famwell-agent-tools"}


@app.middleware("http")
async def protect_tools(request, call_next):
    if request.url.path != "/health":
        try:
            if request.url.path.startswith("/orchestration/") and mcp:
                orchestration.authorize(request.headers.get("authorization", ""))
            else:
                authorize(request)
        except HTTPException:
            from starlette.responses import JSONResponse
            return JSONResponse({"detail": "Forbidden"}, status_code=403)
    return await call_next(request)


@app.post("/report/quality")
def indicator_quality(body: QualityInput):
    return check_indicator(**body.model_dump())


@app.post("/ocr/report")
async def extract_report(request: Request):
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_FILE:
            raise HTTPException(413)
        raw.extend(chunk)
    try:
        return await run_in_threadpool(lambda: recognize_report(bytes(raw), provider(os.environ.get("OCR_PROVIDER", "disabled"))))
    except Exception:
        raise HTTPException(503, "OCR unavailable") from None


class DrugSearchInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=100)


class DrugScreenInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    drug_id: str = Field(max_length=36)
    active_drug_ids: list[str] = Field(max_length=100)
    allergies: list[str] = Field(max_length=100)
    special_populations: list[str] = Field(max_length=6)


class DeviceSimInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    scenario: Literal['normal', 'single_high', 'sustained_high', 'emergency']
    measured_at: AwareDatetime | None = None


@app.post('/drug_normalize')
def normalize_drug(body: DrugSearchInput):
    return {'candidates': drug_normalize(body.query)}


@app.post('/drug_screen')
def screen_drug(body: DrugScreenInput):
    try:
        return drug_screen(**body.model_dump())
    except ValueError:
        raise HTTPException(422, 'Unknown drug identifier') from None


@app.post('/device_sim/generate')
def device_sim(body: DeviceSimInput):
    return generate_device_data(body.scenario, body.measured_at)


if mcp:
    @app.post('/orchestration/tools/{name}')
    async def orchestration_tool(name: str, body: orchestration.Invocation):
        return await orchestration.execute(name, body.member_id, body.task_context)

    app.mount('/orchestration', orchestration.mcp.streamable_http_app())
    app.mount("/tools", mcp.streamable_http_app())

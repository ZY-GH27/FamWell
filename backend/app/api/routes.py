from datetime import UTC, datetime

from fastapi import APIRouter, Request

from app.core.contract import response_model
from app.core.dependencies import readiness_checks
from app.core.response import failure, ok

router = APIRouter()


@router.get("/health", operation_id="health", response_model=response_model("HealthResponse"))
def health(request: Request) -> dict:
    return ok(request, {
        "status": "ok", "service": "famwell-api", "environment": request.app.state.settings.app_env,
        "checked_at": datetime.now(UTC).isoformat(),
    })


@router.get("/health/ready", operation_id="get_readiness", response_model=response_model("ReadinessResponse"))
def readiness(request: Request):
    checks = readiness_checks(request.app.state.settings)
    data = {"checks": checks, "checked_at": datetime.now(UTC).isoformat()}
    if any(value != "ok" for value in checks.values()):
        details = response_model("ReadinessDetails")(status="not_ready", **data)
        return failure(request, 10006, details.model_dump(mode="json"))
    return ok(request, {"status": "ready", **data})


def reserved(request: Request):
    return failure(request, 10007, {"status": "not_implemented"})

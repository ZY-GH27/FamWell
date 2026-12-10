from typing import Any

from starlette.requests import Request
from starlette.responses import JSONResponse


def ok(request: Request, data: Any) -> dict[str, Any]:
    return {"code": 0, "message": "ok", "data": data, "request_id": request.state.request_id}


def failure(request: Request, code: int, details: dict | None = None, headers: dict | None = None) -> JSONResponse:
    error = request.app.state.contract["x-error-codes"][str(code)]
    return JSONResponse(
        {"code": code, "message": error["message"], "details": details or {}, "request_id": request.state.request_id},
        status_code=error["http_status"], headers=headers,
    )

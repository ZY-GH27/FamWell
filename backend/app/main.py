import json

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse

from app.api.routes import reserved, router
from app.api.family import router as family_router
from app.api.medications import router as medication_router
from app.api.reports import router as report_router
from app.orchestration.api import router as orchestration_router
from app.orchestration.internal import router as orchestration_internal
from app.monitoring.api import router as monitoring_router
from app.core.security import ApiError
from app.core.config import Settings, get_settings
from app.core.contract import API_DIR, load_contract
from app.core.middleware import ApiCorsMiddleware, FailureMiddleware, ReportUploadLimit, RequestContextMiddleware
from app.core.response import failure

METHODS = {"get", "post", "patch", "delete", "put"}
VALIDATION_LOCATIONS = {"body", "query", "path", "header", "cookie"}
VALIDATION_TYPES = {"missing", "string_type", "int_type", "int_parsing", "bool_type", "bool_parsing",
                    "float_type", "float_parsing", "uuid_parsing", "json_invalid", "literal_error"}
HTTP_CODES = {400: 10001, 401: 20001, 403: 20002, 404: 10003, 405: 10004, 409: 10009,
              413: 80002, 415: 80001, 422: 10002, 429: 10008, 500: 10005, 501: 10007}


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    contract = load_contract()
    prefix = "/api/v1"
    app = FastAPI(title=settings.app_name, version=contract["info"]["version"], debug=False)
    app.state.settings = settings
    app.state.contract = contract
    app.openapi = lambda: contract
    app.include_router(router, prefix=prefix)
    app.add_middleware(ReportUploadLimit)
    app.add_middleware(FailureMiddleware)
    app.add_middleware(
        ApiCorsMiddleware, allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "Last-Event-ID"],
        expose_headers=["X-Request-ID"],
    )
    app.add_middleware(RequestContextMiddleware)

    @app.exception_handler(ApiError)
    async def business_error(request: Request, exc: ApiError):
        headers = {"WWW-Authenticate": "Bearer"} if exc.code in {20001, 20003, 20004} else None
        details = exc.details if exc.details is not None else {10002: {"issues": []}}.get(exc.code)
        return failure(request, exc.code, details=details, headers=headers)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        code = HTTP_CODES.get(exc.status_code, 10005 if exc.status_code >= 500 else 10001)
        details = {10002: {"issues": []}, 10007: {"status": "not_implemented"}}.get(code)
        headers = {"WWW-Authenticate": "Bearer"} if code == 20001 else {}
        if code == 10004 and exc.headers and "Allow" in exc.headers:
            headers["Allow"] = exc.headers["Allow"]
        return failure(request, code, details, headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        issues = []
        for error in exc.errors():
            location = next(iter(error.get("loc", ())), "request")
            kind = error["type"]
            issues.append({"location": location if location in VALIDATION_LOCATIONS else "request",
                           "type": kind if kind in VALIDATION_TYPES else "invalid"})
        return failure(request, 10002, {"issues": issues})

    @app.get("/", include_in_schema=False)
    def root():
        return {"service": settings.app_name, "docs": "/docs"}

    if settings.app_env == "development" and settings.serve_mocks:
        mock_dir = API_DIR / "mock"
        mock_files = {path.name: path for path in mock_dir.glob("*.json") if path.is_file()}

        @app.get(f"{prefix}/mock/{{filename}}", include_in_schema=False)
        def mock_file(request: Request, filename: str):
            selected = mock_files.get("get_dashboard.json" if filename == "dashboard" else filename)
            if selected is None:
                raise HTTPException(404)
            payload = json.loads(selected.read_text(encoding="utf-8"))
            if "request_id" in payload:
                payload["request_id"] = request.state.request_id
            return JSONResponse(payload, headers={"Cache-Control": "no-store"})

    # Static named paths must be registered ahead of parameterized neighbors.
    for path in sorted(contract["paths"], key=lambda path: (path.count("{"), path)):
        for method, operation in contract["paths"][path].items():
            if method in METHODS and operation["x-stage-01"] == "reserved" and not any(operation.get(key) == "live" for key in ("x-stage-02", "x-stage-03", "x-stage-04", "x-stage-05", "x-stage-06")):
                app.add_api_route(prefix + path, reserved, methods=[method.upper()], operation_id=operation["operationId"])
    app.include_router(medication_router, prefix=prefix)
    app.include_router(monitoring_router, prefix=prefix)
    app.include_router(orchestration_internal)
    app.include_router(orchestration_router, prefix=prefix)
    app.include_router(report_router, prefix=prefix)
    app.include_router(family_router, prefix=prefix)
    return app


app = create_app()

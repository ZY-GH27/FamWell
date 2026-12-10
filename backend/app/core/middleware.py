from time import monotonic
from uuid import uuid4

from starlette.datastructures import Headers, MutableHeaders
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request

from app.core.logging import LOGGER, REQUEST_ID, safe_request_id
from app.core.response import failure


class RequestContextMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = monotonic()
        request_id = safe_request_id(Headers(scope=scope).get("x-request-id")) or str(uuid4())
        scope.setdefault("state", {})["request_id"] = request_id
        token = REQUEST_ID.set(request_id)
        status = 500

        async def send_with_id(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                response_headers = MutableHeaders(scope=message)
                response_headers["X-Request-ID"] = request_id
                if scope["path"].startswith("/api/v1/"):
                    response_headers["Cache-Control"] = "no-store"
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            LOGGER.info("http_complete", extra={
                "method": scope["method"], "status_code": status, "duration_ms": int((monotonic() - started) * 1000),
            })
            REQUEST_ID.reset(token)


class FailureMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def track_start(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, track_start)
        except Exception:
            LOGGER.error("request_failed")
            if started:
                # A streaming response cannot send a second HTTP status.
                raise RuntimeError("response failed after headers were sent") from None
            await failure(Request(scope), 10005)(scope, receive, send)


class ApiCorsMiddleware(CORSMiddleware):
    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["method"] == "OPTIONS":
            headers = Headers(scope=scope)
            if "origin" in headers and "access-control-request-method" in headers:
                preflight = self.preflight_response(request_headers=headers)
                if preflight.status_code == 400:
                    cors_headers = {key: value for key, value in preflight.headers.items()
                                    if key.startswith("access-control-") or key == "vary"}
                    preflight = failure(Request(scope), 10001, headers=cors_headers)
                await preflight(scope, receive, send)
                return
        await super().__call__(scope, receive, send)


class ReportUploadLimit:
    """Bound multipart bytes even for a chunked request without Content-Length."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST":
            return await self.app(scope, receive, send)
        path = scope["path"].rstrip('/')
        if path == '/api/v1/reports/upload':
            from agent_tools.ocr.files import MAX_FILE
            limit = 10 * MAX_FILE + 64 * 1024
            error = 'Report upload limit exceeded'
        elif path.startswith('/api/v1/medication-orders/') and path.endswith('/photo'):
            from app.medication.service import PHOTO_LIMIT
            limit = PHOTO_LIMIT + 64 * 1024
            error = 'Upload limit exceeded'
        else:
            return await self.app(scope, receive, send)
        size = 0
        length = Headers(scope=scope).get("content-length", "")
        if length.isdigit() and len(length) <= 20 and int(length) > limit:
            return await failure(Request(scope), 80002)(scope, receive, send)

        async def bounded_receive():
            nonlocal size
            item = await receive()
            size += len(item.get("body", b""))
            if size > limit:
                from starlette.formparsers import MultiPartException
                raise MultiPartException(error)
            return item

        await self.app(scope, bounded_receive, send)

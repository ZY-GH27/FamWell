import json
import logging
from contextvars import ContextVar
from datetime import UTC, datetime
from uuid import UUID

REQUEST_ID: ContextVar[str | None] = ContextVar("request_id", default=None)
LOGGER = logging.getLogger("famwell")
EVENTS = {"http_complete", "request_failed", "readiness_probe_failed", "bucket_initialized"}
METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"}
COMPONENTS = {"database", "redis", "object_storage"}


def safe_request_id(value: object) -> str | None:
    if not isinstance(value, str) or len(value) != 36:
        return None
    try:
        parsed = UUID(value)
    except ValueError:
        return None
    return value if str(parsed) == value and parsed.version == 4 else None


class SensitiveFieldsFilter(logging.Filter):
    """Allowlist metadata. Never format user values, exception text, URLs or bodies."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.safe_event = record.msg if isinstance(record.msg, str) and record.msg in EVENTS else "redacted"
        record.safe_request_id = safe_request_id(REQUEST_ID.get())
        record.safe_fields = {}
        for field, allowed in (("method", METHODS), ("component", COMPONENTS)):
            value = getattr(record, field, None)
            if isinstance(value, str) and value in allowed:
                record.safe_fields[field] = value
        for field, maximum in (("status_code", 599), ("duration_ms", 86400000)):
            value = getattr(record, field, None)
            if type(value) is int and 0 <= value <= maximum:
                record.safe_fields[field] = value
        return True


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        return json.dumps({
            "timestamp": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": logging.getLevelName(record.levelno),
            "event": record.safe_event,
            "request_id": record.safe_request_id,
            **record.safe_fields,
        }, ensure_ascii=False)


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler()
    handler.addFilter(SensitiveFieldsFilter())
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level)

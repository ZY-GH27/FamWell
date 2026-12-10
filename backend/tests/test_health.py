import io
import json
import logging
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.core import dependencies
from app.core.config import Settings
from app.core.logging import JsonFormatter, REQUEST_ID, SensitiveFieldsFilter
from app.main import create_app


@pytest.fixture
def app_and_client():
    app = create_app(Settings(app_env="test", cors_origins=["http://localhost:5173"]))
    return app, TestClient(app)


def assert_request_id(response):
    request_id = response.headers["X-Request-ID"]
    assert UUID(request_id).version == 4
    assert response.json()["request_id"] == request_id
    return request_id


def test_health_returns_success(app_and_client):
    _, client = app_and_client
    response = client.get("/api/v1/health")
    request_id = assert_request_id(response)
    body = response.json()
    assert body == {"code": 0, "message": "ok", "data": body["data"], "request_id": request_id}
    assert body["data"]["status"] == "ok"
    assert body["data"]["environment"] == "test"


def test_request_id_is_forwarded_only_when_valid(app_and_client):
    _, client = app_and_client
    supplied = str(uuid4())
    output = io.StringIO()
    handler = logging.StreamHandler(output)
    handler.addFilter(SensitiveFieldsFilter())
    handler.setFormatter(JsonFormatter())
    logger = logging.getLogger("famwell")
    level = logger.level
    logger.setLevel(logging.INFO)
    logger.addHandler(handler)
    try:
        assert assert_request_id(client.get("/api/v1/health", headers={"X-Request-ID": supplied})) == supplied
    finally:
        logger.removeHandler(handler)
        logger.setLevel(level)
    event = json.loads(output.getvalue())
    assert event["request_id"] == supplied and event["status_code"] == 200
    for invalid in ("13800000000", "b" * 200):
        response = client.get("/api/v1/health", headers={"X-Request-ID": invalid})
        assert assert_request_id(response) != invalid
    assert REQUEST_ID.get() is None


@pytest.mark.parametrize("unavailable", [None, "database", "redis", "object_storage"])
def test_readiness_checks_every_dependency(monkeypatch, app_and_client, unavailable):
    _, client = app_and_client
    calls = []

    def probe(name):
        def check(settings):
            assert settings.app_env == "test"
            calls.append(name)
            if unavailable == name:
                raise RuntimeError("synthetic-report-sensitive-contents")
        return check

    expected = {name: "unavailable" if name == unavailable else "ok" for name in
                ("database", "redis", "object_storage")}
    for name in expected:
        monkeypatch.setattr(dependencies, f"check_{name}", probe(name))
    response = client.get("/api/v1/health/ready")
    assert_request_id(response)
    assert calls == list(expected)
    assert "synthetic-report-sensitive-contents" not in response.text
    if unavailable:
        assert response.status_code == 503 and response.json()["code"] == 10006
        assert response.json()["details"]["checks"] == expected
    else:
        assert response.status_code == 200 and response.json()["data"]["checks"] == expected


def test_uniform_http_errors_and_reserved_contract(app_and_client):
    _, client = app_and_client
    for method, path, status, code in [
        ("GET", "/api/v1/not-registered", 404, 10003),
        ("POST", "/api/v1/health", 405, 10004),
    ]:
        response = client.request(method, path)
        assert response.status_code == status
        assert set(response.json()) == {"code", "message", "details", "request_id"}
        assert response.json()["code"] == code
        assert_request_id(response)
    assert client.post("/api/v1/health").headers["Allow"] == "GET"


def test_auth_validation_and_exception_do_not_echo_sensitive_input(app_and_client):
    app, client = app_and_client
    sensitive = "synthetic-report-sensitive-contents"

    class Payload(BaseModel):
        quantity: int

    @app.post("/test/validation")
    def validate(payload: Payload):
        return payload

    @app.get("/test/private")
    def private():
        raise HTTPException(403, detail=sensitive, headers={"X-Sensitive": sensitive})

    @app.get("/test/error")
    def error():
        raise ValueError(sensitive)

    for response, status, code in [
        (client.post("/test/validation", json={"quantity": sensitive}), 422, 10002),
        (client.get("/test/private"), 403, 20002),
        (client.get("/test/error", headers={"Origin": "http://localhost:5173"}), 500, 10005),
    ]:
        assert response.status_code == status and response.json()["code"] == code
        assert sensitive not in response.text
        assert "X-Sensitive" not in response.headers
        assert_request_id(response)
    assert response.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"


def test_structured_log_filter_discards_sensitive_fields_exception_and_message():
    sensitive = {"phone": "13800000000", "id_card": "SYNTH-ID-ONLY", "report_text": "full-synthetic-report",
                 "password": "synthetic-value", "api_key": "synthetic-token"}
    try:
        raise ValueError(sensitive)
    except ValueError as error:
        record = logging.makeLogRecord({"msg": "logged raw %s", "args": (sensitive,), **sensitive,
                                        "exc_info": (type(error), error, error.__traceback__)})
    request_id = str(uuid4())
    token = REQUEST_ID.set(request_id)
    try:
        assert SensitiveFieldsFilter().filter(record)
        formatted = JsonFormatter().format(record)
    finally:
        REQUEST_ID.reset(token)
    assert all(value not in formatted for value in sensitive.values())
    assert json.loads(formatted)["event"] == "redacted"
    assert json.loads(formatted)["request_id"] == request_id


def test_cors_allowlist_and_mock_isolation(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/famwell_contract_test")
    monkeypatch.setenv("CORS_ORIGINS", '["http://localhost:5173"]')
    with TestClient(create_app(Settings(app_env="development", serve_mocks=True))) as client:
        allowed = client.get("/api/v1/health", headers={"Origin": "http://localhost:5173"})
        denied = client.get("/api/v1/health", headers={"Origin": "https://untrusted.example"})
        assert allowed.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
        assert allowed.headers["Access-Control-Allow-Credentials"] == "true"
        assert "x-request-id" in allowed.headers["Access-Control-Expose-Headers"].lower()
        assert "Access-Control-Allow-Origin" not in denied.headers
        login_path = "/api/v1/auth/login"
        allowed_preflight = client.options(login_path, headers={
            "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,authorization",
        })
        assert allowed_preflight.status_code == 200
        assert allowed_preflight.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
        assert allowed_preflight.headers["Access-Control-Allow-Credentials"] == "true"
        preferences_path = "/api/v1/members/00000000-0000-4000-8000-000000000002/agent-preferences"
        preferences_headers = {
            "Origin": "http://localhost:5173", "Access-Control-Request-Method": "PUT",
            "Access-Control-Request-Headers": "content-type,authorization",
        }
        preferences_preflight = client.options(preferences_path, headers=preferences_headers)
        assert preferences_preflight.status_code == 200
        assert preferences_preflight.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
        assert "PUT" in preferences_preflight.headers["Access-Control-Allow-Methods"].split(", ")
        denied_preferences = client.options(preferences_path, headers={
            **preferences_headers, "Origin": "https://untrusted.example",
        })
        assert denied_preferences.status_code == 400
        assert "Access-Control-Allow-Origin" not in denied_preferences.headers
        invalid_login = client.post(login_path, json={}, headers={"Origin": "http://localhost:5173"})
        assert invalid_login.status_code == 422 and invalid_login.json()["code"] == 10002
        assert invalid_login.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
        assert invalid_login.headers["Access-Control-Allow-Credentials"] == "true"
        assert_request_id(invalid_login)
        preflight = client.options("/api/v1/health", headers={
            "Origin": "https://untrusted.example", "Access-Control-Request-Method": "GET",
        })
        assert preflight.status_code == 400 and preflight.json()["code"] == 10001
        assert_request_id(preflight)
        assert "Access-Control-Allow-Origin" not in preflight.headers
        for name in ("get_dashboard.json", "dashboard", "error_20002.json", "stream_agent_events.json"):
            response = client.get(f"/api/v1/mock/{name}")
            assert response.status_code == 200 and response.json()["_mock"] is True
        assert client.get("/api/v1/mock/unregistered.json").status_code == 404
    with TestClient(create_app(Settings(app_env="production", serve_mocks=True))) as client:
        assert client.get("/api/v1/mock/get_dashboard.json").status_code == 404
        assert client.get("/api/v1/mock/dashboard").status_code == 404

import runpy
from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from openapi_spec_validator import validate

from app.main import create_app

ROOT = Path(__file__).resolve().parents[2]
mock = runpy.run_path(str(ROOT / "scripts/generate-mocks.py"))
app = create_app()
contract = app.openapi()
resolver = mock["resolve"]


def test_openapi_yaml_keys_are_unique():
    class UniqueKeyLoader(yaml.SafeLoader):
        pass

    def construct_mapping(loader, node):
        seen = set()
        for key_node, _ in node.value:
            key = loader.construct_object(key_node)
            assert key not in seen, f"Duplicate OpenAPI key {key!r} at {key_node.start_mark}"
            seen.add(key)
        return yaml.SafeLoader.construct_mapping(loader, node)

    UniqueKeyLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, construct_mapping)
    with (ROOT / "docs/api/openapi.yaml").open(encoding="utf-8") as source:
        yaml.load(source, Loader=UniqueKeyLoader)


def validate_value(schema, value):
    wrapper = {"components": contract["components"], **schema}
    Draft202012Validator(wrapper, format_checker=Draft202012Validator.FORMAT_CHECKER).validate(value)


def test_openapi_and_examples():
    validate(contract)
    operation_ids = set()
    for path, path_item in contract["paths"].items():
        for method, operation in path_item.items():
            assert method in mock["METHODS"]
            assert operation["operationId"] not in operation_ids
            operation_ids.add(operation["operationId"])
            for source in operation.get("requestBody", {}).get("content", {}).values():
                for example in source["examples"].values():
                    validate_value(source["schema"], example["value"])
            for status, ref in operation["responses"].items():
                for mime, source in resolver(contract, ref)["content"].items():
                    for example in source.get("examples", {}).values():
                        example = resolver(contract, example)["value"]
                        validate_value(source["schema"], example)
                        if mime == "text/event-stream":
                            assert example.endswith("\n\n")
                            frames = mock["parse_sse"](example)
                            assert frames[-1]["event"] in {"completed", "failed"}
                            for frame in frames:
                                validate_value(operation["x-sse-frame-schema"], frame)
                        elif not status.startswith("2"):
                            assert contract["x-error-codes"][str(example["code"])]["http_status"] == int(status)
            if operation["x-stage-01"] == "reserved" and not any(operation.get(key) == "live" for key in ("x-stage-02", "x-stage-03", "x-stage-04", "x-stage-05", "x-stage-06")):
                assert "501" in operation["responses"]
    assert len(operation_ids) >= 38


def test_reserved_routes_and_deployed_contract():
    with TestClient(app) as client:
        assert client.get("/openapi.json").json() == contract
        for path, path_item in contract["paths"].items():
            for method, operation in path_item.items():
                if operation["x-stage-01"] != "reserved" or any(operation.get(key) == "live" for key in ("x-stage-02", "x-stage-03", "x-stage-04", "x-stage-05", "x-stage-06")):
                    continue
                params = [resolver(contract, p) for p in operation["parameters"]]
                for param in params:
                    if param["in"] == "path":
                        path = path.replace("{" + param["name"] + "}", "00000000-0000-4000-8000-000000000001")
                response = client.request(method, "/api/v1" + path)
                assert response.status_code == 501
                source = resolver(contract, operation["responses"]["501"])["content"]["application/json"]
                validate_value(source["schema"], response.json())


@pytest.mark.parametrize("ready", [True, False])
def test_live_health_responses_match_schema(monkeypatch, ready):
    from app.api import routes

    expected = {"database": "ok", "redis": "ok", "object_storage": "ok" if ready else "unavailable"}
    monkeypatch.setattr(routes, "readiness_checks", lambda settings: expected)
    with TestClient(app) as client:
        for path in ("/health", "/health/ready"):
            response = client.get("/api/v1" + path)
            operation = contract["paths"][path]["get"]
            source = resolver(contract, operation["responses"][str(response.status_code)])["content"]["application/json"]
            validate_value(source["schema"], response.json())

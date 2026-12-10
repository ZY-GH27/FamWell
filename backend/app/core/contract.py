from functools import lru_cache
from pathlib import Path
from typing import Literal

import yaml
from pydantic import AwareDatetime, ConfigDict, Field, UUID4, create_model

API_DIR = Path(__file__).resolve().parents[3] / "docs/api"


@lru_cache
def load_contract() -> dict:
    return yaml.safe_load((API_DIR / "openapi.yaml").read_text(encoding="utf-8"))


def _field_type(schema: dict):
    if "$ref" in schema:
        return response_model(schema["$ref"].rsplit("/", 1)[1])
    if "const" in schema:
        return Literal[schema["const"]]
    if "enum" in schema:
        return Literal[tuple(schema["enum"])]
    if schema.get("format") == "uuid":
        return UUID4
    if schema.get("format") == "date-time":
        return AwareDatetime
    raise ValueError(f"Unsupported schema in a live health model: {schema}")


@lru_cache
def response_model(name: str):
    """Generate Pydantic response models for the live health operations."""
    schema = load_contract()["components"]["schemas"][name]
    properties = schema["properties"]
    if schema["additionalProperties"] or set(properties) != set(schema["required"]):
        raise ValueError(f"Expected a closed object with required fields: {name}")
    return create_model(name, __config__=ConfigDict(extra="forbid"), **{
        key: (_field_type(value), Field(description=value.get("description")))
        for key, value in properties.items()
    })

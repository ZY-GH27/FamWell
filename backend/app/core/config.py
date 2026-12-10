from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL
from sqlalchemy.engine import make_url


class Settings(BaseSettings):
    app_host: str = "127.0.0.1"
    app_name: str = "FamWell API"
    app_env: Literal["development", "test", "production"] = "development"
    database_url: SecretStr = SecretStr("")
    database_host: str = "localhost"
    database_port: int = 5432
    database_name: str = "famwell"
    database_user: str = "famwell"
    database_password: SecretStr = SecretStr("")
    redis_url: SecretStr = SecretStr("redis://localhost:6379/0")
    object_storage_endpoint: str = "http://localhost:9000"
    object_storage_bucket: str = "famwell-private"
    object_storage_access_key: SecretStr = SecretStr("")
    object_storage_secret_key: SecretStr = SecretStr("")
    agentarts_base_url: str = ""
    agentarts_api_key: SecretStr = SecretStr("")
    agentarts_runtime_name: str = ""
    agentarts_timeout_seconds: int = Field(default=45, ge=1, le=100)
    medication_agent_mode: Literal["local", "disabled", "live"] = "local"
    medication_agent_runtime_name: str = ""
    medication_agent_api_key: SecretStr = SecretStr("")
    monitor_agent_mode: Literal["local", "disabled", "live"] = "local"
    monitor_agent_timeout_seconds: int = Field(default=58, ge=1, le=58)
    monitor_agent_runtime_name: str = ""
    monitor_agent_api_key: SecretStr = SecretStr("")
    orchestration_mode: Literal["local", "disabled", "live"] = Field(
        default_factory=lambda data: "local" if data.get("app_env") == "development" else "disabled"
    )
    orchestration_timeout_seconds: int = Field(default=60, ge=1, le=60)
    orchestration_platform_tools: bool = False
    orchestration_tools_token: SecretStr = SecretStr("")
    orchestration_context_secret: SecretStr = SecretStr("")
    chronic_agent_runtime_name: str = ""
    chronic_agent_api_key: SecretStr = SecretStr("")
    agent_tools_url: str = "http://localhost:8100"
    agent_tools_token: SecretStr = SecretStr("")
    report_ocr_timeout_seconds: int = Field(default=150, ge=1, le=175)
    agentarts_mode: Literal["disabled", "live"] = "disabled"
    cors_origins: list[str] = Field(default_factory=list)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    serve_mocks: bool = False
    jwt_secret: SecretStr = SecretStr("")
    demo_enabled: bool = False
    demo_password: SecretStr = SecretStr("")
    probe_timeout_seconds: int = Field(default=2, ge=1, le=10)

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    @field_validator("cors_origins")
    @classmethod
    def validate_origins(cls, values: list[str]) -> list[str]:
        for value in values:
            url = urlsplit(value)
            if (url.scheme not in {"http", "https"} or not url.hostname or url.username
                    or url.path or url.query or url.fragment or "*" in value):
                raise ValueError("CORS requires explicit HTTP(S) origins without a path")
        return values

    def postgres_url(self) -> URL:
        explicit = self.database_url.get_secret_value()
        if explicit and explicit != "__FILL_ME__":
            return make_url(explicit).set(drivername="postgresql+psycopg")
        password = self.database_password.get_secret_value()
        if not password or password == "__FILL_ME__":
            raise ValueError("PostgreSQL connection is not configured")
        return URL.create(
            "postgresql+psycopg", username=self.database_user, password=password,
            host=self.database_host, port=self.database_port, database=self.database_name,
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()

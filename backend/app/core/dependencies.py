from contextlib import contextmanager

import boto3
from botocore.config import Config
from redis import Redis
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from app.core.config import Settings
from app.core.logging import LOGGER


@contextmanager
def s3_client(settings: Settings):
    access = settings.object_storage_access_key.get_secret_value()
    secret = settings.object_storage_secret_key.get_secret_value()
    if any(value in {"", "__FILL_ME__"} for value in (access, secret)):
        raise ValueError("Object storage is not configured")
    client = boto3.client(
        "s3", endpoint_url=settings.object_storage_endpoint, region_name="us-east-1",
        aws_access_key_id=access, aws_secret_access_key=secret,
        config=Config(
            connect_timeout=settings.probe_timeout_seconds, read_timeout=settings.probe_timeout_seconds,
            retries={"total_max_attempts": 1}, s3={"addressing_style": "path"},
        ),
    )
    try:
        yield client
    finally:
        client.close()


def check_database(settings: Settings) -> None:
    timeout = settings.probe_timeout_seconds
    engine = create_engine(
        settings.postgres_url(), poolclass=NullPool,
        connect_args={"connect_timeout": timeout, "options": f"-c statement_timeout={timeout * 1000} -c timezone=UTC"},
    )
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1")).scalar_one()
    finally:
        engine.dispose()


def check_redis(settings: Settings) -> None:
    timeout = settings.probe_timeout_seconds
    with Redis.from_url(settings.redis_url.get_secret_value(), socket_connect_timeout=timeout, socket_timeout=timeout,
                        retry_on_timeout=False) as client:
        if not client.ping():
            raise RuntimeError("Redis did not acknowledge PING")


def check_object_storage(settings: Settings) -> None:
    with s3_client(settings) as client:
        client.head_bucket(Bucket=settings.object_storage_bucket)


def readiness_checks(settings: Settings) -> dict[str, str]:
    results = {}
    for name, check in (("database", check_database), ("redis", check_redis), ("object_storage", check_object_storage)):
        try:
            check(settings)
        except Exception:
            LOGGER.warning("readiness_probe_failed", extra={"component": name})
            results[name] = "unavailable"
        else:
            results[name] = "ok"
    return results

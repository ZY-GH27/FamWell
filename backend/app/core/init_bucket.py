"""Initialize the dedicated development bucket and reject a pre-existing bucket policy."""
from time import sleep

from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import get_settings
from app.core.dependencies import s3_client
from app.core.logging import LOGGER, configure_logging


def initialize() -> None:
    settings = get_settings()
    bucket = settings.object_storage_bucket
    with s3_client(settings) as client:
        for attempt in range(20):
            try:
                client.head_bucket(Bucket=bucket)
            except ClientError as exc:
                status = exc.response["ResponseMetadata"]["HTTPStatusCode"]
                if status == 404:
                    client.create_bucket(Bucket=bucket)
                    break
                if status not in {500, 502, 503, 504}:
                    raise
            except BotoCoreError:
                pass
            else:
                break
            if attempt < 19:
                sleep(1)
        else:
            raise RuntimeError("Object storage was not reachable during initialization")

        try:
            client.get_bucket_policy(Bucket=bucket)
        except ClientError as exc:
            if exc.response["Error"]["Code"] != "NoSuchBucketPolicy":
                raise
        else:
            raise RuntimeError("The development bucket must have no bucket policy")


if __name__ == "__main__":
    configure_logging(get_settings().log_level)
    try:
        initialize()
    except Exception:
        LOGGER.error("readiness_probe_failed", extra={"component": "object_storage"})
        raise SystemExit(1) from None
    LOGGER.info("bucket_initialized", extra={"component": "object_storage"})

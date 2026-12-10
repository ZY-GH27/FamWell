import uvicorn

from app.core.config import get_settings
from app.core.logging import configure_logging

if __name__ == "__main__":
    settings = get_settings()
    configure_logging(settings.log_level)
    uvicorn.run("app.main:app", host=settings.app_host, port=8000, access_log=False, log_config=None)

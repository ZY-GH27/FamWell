"""External reminder transports are deliberately unconfigured by default."""
from collections.abc import Callable
from uuid import UUID

from app.core.logging import LOGGER


class ReminderChannels:
    def __init__(self, sms: Callable[[UUID], None] | None = None, push: Callable[[UUID], None] | None = None):
        self.sms = sms
        self.push = push

    def send(self, notification_id):
        for adapter in (self.sms, self.push):
            if adapter is not None:
                try:
                    adapter(notification_id)
                except Exception:
                    LOGGER.warning('medication_external_reminder_failed')

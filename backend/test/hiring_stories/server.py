"""Isolated E2E entry point. Clock control exists only in the test process."""

import os
from datetime import datetime
from pathlib import Path
from backend.main import app
from backend.api.static_files import StaticFileMiddleware
from backend.services.academics import offer_records
from backend.services import application

clock = Path(os.environ["HIRING_STORY_CLOCK"])
offer_records.now = lambda: datetime.fromisoformat(clock.read_text())


class ApplicationClock(datetime):
    @classmethod
    def now(cls, tz=None):
        instant = offer_records.now()
        return (
            instant.astimezone(tz)
            if tz
            else instant.astimezone(offer_records.EASTERN).replace(tzinfo=None)
        )


application.datetime = ApplicationClock
for route in app.routes:
    if (
        getattr(route, "path", None) == ""
        and hasattr(route, "app")
        and isinstance(route.app, StaticFileMiddleware)
    ):
        route.app = StaticFileMiddleware(directory=os.environ["HIRING_STORY_BUILD"])

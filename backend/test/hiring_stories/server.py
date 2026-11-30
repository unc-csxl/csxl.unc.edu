"""Isolated E2E entry point. Clock control exists only in the test process."""

import os
from datetime import datetime, tzinfo
from pathlib import Path
from starlette.routing import Mount
from backend.main import app
from backend.api.static_files import StaticFileMiddleware
from backend.services.academics import offer_records
from backend.services import application

clock = Path(os.environ["HIRING_STORY_CLOCK"])
offer_records.now = lambda: datetime.fromisoformat(clock.read_text())


class ApplicationClock(datetime):
    @classmethod
    def now(cls, tz: tzinfo | None = None) -> datetime:
        instant = offer_records.now()
        return (
            instant.astimezone(tz)
            if tz
            else instant.astimezone(offer_records.EASTERN).replace(tzinfo=None)
        )


application.datetime = ApplicationClock
for route in app.routes:
    if (
        isinstance(route, Mount)
        and route.path == ""
        and isinstance(route.app, StaticFileMiddleware)
    ):
        route.app = StaticFileMiddleware(
            directory=Path(os.environ["HIRING_STORY_BUILD"])
        )

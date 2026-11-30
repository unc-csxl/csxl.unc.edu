"""Expire enabled-term offers even when no browser is open."""

import asyncio
import logging
from contextlib import asynccontextmanager
from collections.abc import AsyncGenerator
from fastapi import FastAPI
from sqlalchemy.orm import Session
from backend.database import engine
from backend.services.permission import PermissionService
from .offer_workflow import OfferWorkflow


def sweep() -> int:
    with Session(engine) as session:
        return OfferWorkflow(session, PermissionService(session)).expire_due()


@asynccontextmanager
async def expiry_lifespan(app: FastAPI) -> AsyncGenerator[None]:
    async def worker() -> None:
        while True:
            try:
                count = await asyncio.to_thread(sweep)
            except Exception:
                logging.getLogger(__name__).exception(
                    "Hiring offer expiry sweep failed"
                )
                count = 0
            await asyncio.sleep(0 if count == 500 else 30)

    task = asyncio.create_task(worker())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

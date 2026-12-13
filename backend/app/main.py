"""Dragoman FastAPI app: call records, calendar API, LiveKit tokens."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import db
from .calls import router
from .config import CALL_RETENTION_DAYS, CORS_ORIGINS, validate

logger = logging.getLogger("dragoman.backend")

# Expired calls are purged at startup, on every history read, and periodically
# while the process stays up.
PURGE_INTERVAL_S = 60 * 60


async def _purge_loop() -> None:
    while True:
        await asyncio.sleep(PURGE_INTERVAL_S)
        try:
            removed = await asyncio.to_thread(
                db.purge_expired_calls, CALL_RETENTION_DAYS
            )
        except Exception:  # noqa: BLE001 - keep the loop alive
            logger.exception("call retention purge failed")
            continue
        if removed:
            logger.info(
                "expired %d call(s) older than %d days",
                removed,
                CALL_RETENTION_DAYS,
            )


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate()
    db.init_db()
    removed = db.purge_expired_calls(CALL_RETENTION_DAYS)
    if removed:
        logger.info(
            "expired %d call(s) older than %d days",
            removed,
            CALL_RETENTION_DAYS,
        )

    purger: asyncio.Task | None = None
    if CALL_RETENTION_DAYS > 0:
        purger = asyncio.create_task(_purge_loop())

    try:
        yield
    finally:
        if purger is not None:
            purger.cancel()
            with suppress(asyncio.CancelledError):
                await purger


app = FastAPI(title="Dragoman API", version="0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)


def main() -> None:
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=True)


if __name__ == "__main__":
    main()

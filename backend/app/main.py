"""Dragoman FastAPI app: call records, calendar API, LiveKit tokens."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import db
from .calls import router
from .config import CORS_ORIGINS, validate


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate()
    db.init_db()
    yield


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

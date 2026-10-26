"""SQLite access for the backend.

Owns the `calls` table; reads the `appointments` table that the agent writes.
Both processes point at the same file.
"""

from __future__ import annotations

import datetime as dt
import sqlite3
from pathlib import Path

from .config import DB_PATH


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS calls (
                id            TEXT PRIMARY KEY,
                created_at    TEXT NOT NULL,
                direction     TEXT NOT NULL DEFAULT 'outbound',
                to_number     TEXT,
                company       TEXT,
                target_language   TEXT NOT NULL,
                operator_language TEXT NOT NULL,
                brief         TEXT NOT NULL,
                caller_name   TEXT,
                caller_phone  TEXT,
                timezone      TEXT NOT NULL,
                room_name     TEXT NOT NULL,
                status        TEXT NOT NULL DEFAULT 'ready',
                outcome       TEXT,
                ended_at      TEXT
            );

            CREATE TABLE IF NOT EXISTS appointments (
                id            TEXT PRIMARY KEY,
                call_id       TEXT,
                title         TEXT NOT NULL,
                start_time    TEXT NOT NULL,
                duration_min  INTEGER NOT NULL,
                timezone      TEXT NOT NULL,
                attendee_name TEXT,
                attendee_phone TEXT,
                notes         TEXT,
                status        TEXT NOT NULL DEFAULT 'booked',
                created_at    TEXT NOT NULL
            );
            """
        )


def create_call(record: dict) -> dict:
    with _connect() as conn:
        conn.execute(
            "INSERT INTO calls (id, created_at, direction, to_number, company, "
            " target_language, operator_language, brief, caller_name, caller_phone, "
            " timezone, room_name, status) "
            "VALUES (:id, :created_at, :direction, :to_number, :company, "
            " :target_language, :operator_language, :brief, :caller_name, :caller_phone, "
            " :timezone, :room_name, :status)",
            record,
        )
    return record


def get_call(call_id: str) -> dict | None:
    with _connect() as conn:
        row = conn.execute("SELECT * FROM calls WHERE id = ?", (call_id,)).fetchone()
    return dict(row) if row else None


def list_calls(limit: int = 50) -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM calls ORDER BY created_at DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


def end_call(call_id: str, outcome: str | None = None) -> dict | None:
    with _connect() as conn:
        conn.execute(
            "UPDATE calls SET status = 'ended', outcome = ?, ended_at = ? WHERE id = ?",
            (outcome, dt.datetime.now(dt.timezone.utc).isoformat(), call_id),
        )
    return get_call(call_id)


def list_appointments() -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM appointments ORDER BY start_time ASC"
        ).fetchall()
    return [dict(r) for r in rows]


__all__ = [
    "DB_PATH",
    "init_db",
    "create_call",
    "get_call",
    "list_calls",
    "end_call",
    "list_appointments",
]

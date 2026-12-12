"""The caller's own record of the appointments Dragoman books.

Dragoman is the **caller**: it does not own the other party's calendar. The
business (or the human role-playing it) proposes times; the agent negotiates to
one that fits the caller's preferences, confirms it, and records it here.

So this store is not "availability" — it is what was agreed, so the operator can
see the outcome. There is deliberately no list of free slots to offer, because
the agent has no business offering the other side's diary.
"""

from __future__ import annotations

import datetime as dt
import sqlite3
import uuid
from pathlib import Path


def _connect(db_path: Path | str) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: Path | str) -> None:
    with _connect(db_path) as conn:
        conn.executescript(
            """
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


def record_appointment(
    db_path: Path | str,
    start_time: dt.datetime,
    *,
    title: str,
    attendee_name: str,
    attendee_phone: str = "",
    call_id: str = "",
    duration_min: int = 30,
    timezone: str = "Europe/Berlin",
    notes: str = "",
) -> dict:
    """Save an appointment that the other party proposed and the caller agreed to."""
    init_db(db_path)
    appointment = {
        "id": f"AP_{uuid.uuid4().hex[:10]}",
        "call_id": call_id,
        "title": title,
        "start_time": start_time.isoformat(),
        "duration_min": duration_min,
        "timezone": timezone,
        "attendee_name": attendee_name,
        "attendee_phone": attendee_phone,
        "notes": notes,
        "status": "booked",
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    with _connect(db_path) as conn:
        conn.execute(
            "INSERT INTO appointments "
            "(id, call_id, title, start_time, duration_min, timezone, attendee_name, "
            " attendee_phone, notes, status, created_at) "
            "VALUES (:id, :call_id, :title, :start_time, :duration_min, :timezone, "
            " :attendee_name, :attendee_phone, :notes, :status, :created_at)",
            appointment,
        )
    return appointment

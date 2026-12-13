"""SQLite access for the backend.

Owns the `calls` table and reads the `transcript_lines` / `appointments` tables.
The agent writes transcripts and appointments into the same file.
"""

from __future__ import annotations

import datetime as dt
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager

from .config import DB_PATH


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(str(DB_PATH), timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 10000")
    conn.execute("PRAGMA journal_mode = WAL")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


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

            -- Facts that stay fixed for a user. Single row: this app has no
            -- accounts. Phone numbers are not stored here; the outbound caller
            -- ID belongs to the telephony trunk.
            CREATE TABLE IF NOT EXISTS operator_settings (
                id                INTEGER PRIMARY KEY CHECK (id = 1),
                caller_name       TEXT NOT NULL DEFAULT '',
                timezone          TEXT NOT NULL DEFAULT 'Europe/Berlin',
                operator_language TEXT NOT NULL DEFAULT 'en',
                target_language   TEXT NOT NULL DEFAULT 'de',
                updated_at        TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS transcript_lines (
                id            TEXT PRIMARY KEY,
                call_id       TEXT NOT NULL,
                role          TEXT NOT NULL,
                original      TEXT NOT NULL DEFAULT '',
                english       TEXT NOT NULL DEFAULT '',
                created_at    TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_calls_created
                ON calls(created_at);
            CREATE INDEX IF NOT EXISTS idx_transcript_lines_call
                ON transcript_lines(call_id, created_at);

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

            -- Older agents stored the LiveKit room name ("dragoman-<id>") as
            -- the appointment's call_id. Normalise those to the saved call id
            -- so history and bookings line up.
            UPDATE appointments
               SET call_id = substr(call_id, 10)
             WHERE call_id LIKE 'dragoman-%'
               AND length(call_id) > 9;
            """
        )


DEFAULT_SETTINGS: dict = {
    "caller_name": "",
    "timezone": "Europe/Berlin",
    "operator_language": "en",
    "target_language": "de",
}


def get_settings() -> dict:
    """Return the saved profile, or the defaults before the first save."""
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM operator_settings WHERE id = 1"
        ).fetchone()
    if row is None:
        return {**DEFAULT_SETTINGS, "updated_at": None}
    data = dict(row)
    data.pop("id", None)
    return data


def save_settings(record: dict) -> dict:
    """Upsert the single profile row and return what was stored."""
    updated_at = dt.datetime.now(dt.timezone.utc).isoformat()
    with _connect() as conn:
        conn.execute(
            "INSERT INTO operator_settings "
            "(id, caller_name, timezone, operator_language, target_language, updated_at) "
            "VALUES (1, :caller_name, :timezone, :operator_language, "
            " :target_language, :updated_at) "
            "ON CONFLICT(id) DO UPDATE SET "
            " caller_name = excluded.caller_name,"
            " timezone = excluded.timezone,"
            " operator_language = excluded.operator_language,"
            " target_language = excluded.target_language,"
            " updated_at = excluded.updated_at",
            {**record, "updated_at": updated_at},
        )
    return get_settings()


def create_call(record: dict) -> dict:
    with _connect() as conn:
        conn.execute(
            "INSERT INTO calls (id, created_at, direction, to_number, company, "
            " target_language, operator_language, brief, caller_name, "
            " timezone, room_name, status) "
            "VALUES (:id, :created_at, :direction, :to_number, :company, "
            " :target_language, :operator_language, :brief, :caller_name, "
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
            "SELECT c.*, COUNT(t.id) AS line_count "
            "FROM calls c "
            "LEFT JOIN transcript_lines t ON t.call_id = c.id "
            "GROUP BY c.id "
            "ORDER BY c.created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_transcript(call_id: str) -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT id, role, original, english, created_at "
            "FROM transcript_lines WHERE call_id = ? "
            "ORDER BY created_at ASC, rowid ASC",
            (call_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def purge_expired_calls(retention_days: int) -> int:
    """Delete calls (and their transcripts) older than the retention window.

    `retention_days <= 0` disables expiry. Returns the number of calls removed.
    """
    if retention_days <= 0:
        return 0

    cutoff = (
        dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=retention_days)
    ).isoformat()
    with _connect() as conn:
        conn.execute(
            "DELETE FROM transcript_lines WHERE call_id IN "
            "(SELECT id FROM calls WHERE created_at < ?)",
            (cutoff,),
        )
        removed = conn.execute(
            "DELETE FROM calls WHERE created_at < ?", (cutoff,)
        ).rowcount
    return max(0, removed)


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


def list_appointments_for_call(call_id: str) -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM appointments WHERE call_id = ? ORDER BY start_time ASC",
            (call_id,),
        ).fetchall()
    return [dict(r) for r in rows]


__all__ = [
    "DB_PATH",
    "DEFAULT_SETTINGS",
    "init_db",
    "get_settings",
    "save_settings",
    "create_call",
    "get_call",
    "list_calls",
    "get_transcript",
    "purge_expired_calls",
    "end_call",
    "list_appointments",
    "list_appointments_for_call",
]

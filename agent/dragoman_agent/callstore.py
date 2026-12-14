"""Saved call transcripts.

The agent writes each translated line to the same SQLite file the backend
serves. Appointments already work this way: the agent owns the write side, the
backend owns the read side.

Expiry is enforced by the backend (`DRAGOMAN_CALL_RETENTION_DAYS`); this module
never deletes anything.
"""

from __future__ import annotations

import datetime as dt
import sqlite3
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def _connect(db_path: Path | str) -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(str(db_path), timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 10000")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_callstore(db_path: Path | str) -> None:
    with _connect(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS transcript_lines (
                id            TEXT PRIMARY KEY,
                call_id       TEXT NOT NULL,
                role          TEXT NOT NULL,
                original      TEXT NOT NULL DEFAULT '',
                english       TEXT NOT NULL DEFAULT '',
                created_at    TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_transcript_lines_call
                ON transcript_lines(call_id, created_at);
            """
        )


def record_transcript_line(
    db_path: Path | str,
    *,
    call_id: str,
    role: str,
    original: str,
    english: str,
    created_at: str | None = None,
) -> dict | None:
    """Save one line. Returns None when there is no real call to attach it to."""
    if not call_id:
        return None
    if role not in ("agent", "callee", "operator"):
        raise ValueError(f"unknown transcript role {role!r}")

    line = {
        "id": f"TL_{uuid.uuid4().hex[:12]}",
        "call_id": call_id,
        "role": role,
        "original": original or "",
        "english": english or "",
        "created_at": created_at or dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    with _connect(db_path) as conn:
        conn.execute(
            "INSERT INTO transcript_lines "
            "(id, call_id, role, original, english, created_at) "
            "VALUES (:id, :call_id, :role, :original, :english, :created_at)",
            line,
        )
    return line


def mark_call_dialing(db_path: Path | str, call_id: str) -> None:
    """Record that a real phone is being dialled."""
    if not call_id:
        return
    with _connect(db_path) as conn:
        conn.execute(
            "UPDATE calls SET status = 'dialing' "
            "WHERE id = ? AND status NOT IN ('active', 'ended', 'failed')",
            (call_id,),
        )


def mark_call_active(db_path: Path | str, call_id: str) -> None:
    if not call_id:
        return
    with _connect(db_path) as conn:
        conn.execute(
            "UPDATE calls SET status = 'active' "
            "WHERE id = ? AND status NOT IN ('active', 'ended', 'failed')",
            (call_id,),
        )


def mark_call_failed(db_path: Path | str, call_id: str, outcome: str) -> None:
    """Record a dial failure without letting the shutdown hook overwrite it."""
    if not call_id:
        return
    with _connect(db_path) as conn:
        conn.execute(
            "UPDATE calls SET status = 'failed', outcome = ?, "
            "ended_at = COALESCE(ended_at, ?) "
            "WHERE id = ? AND status != 'ended'",
            (outcome, dt.datetime.now(dt.timezone.utc).isoformat(), call_id),
        )


def mark_call_ended(db_path: Path | str, call_id: str) -> None:
    if not call_id:
        return
    with _connect(db_path) as conn:
        conn.execute(
            "UPDATE calls SET status = 'ended', "
            "ended_at = COALESCE(ended_at, ?) "
            "WHERE id = ? AND status != 'failed'",
            (dt.datetime.now(dt.timezone.utc).isoformat(), call_id),
        )


__all__ = [
    "init_callstore",
    "record_transcript_line",
    "mark_call_dialing",
    "mark_call_active",
    "mark_call_failed",
    "mark_call_ended",
]

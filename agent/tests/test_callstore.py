"""Saved transcript storage and operator-line forwarding."""

from __future__ import annotations

import asyncio
import sqlite3

import pytest

from dragoman_agent import callstore
from dragoman_agent.brief import CallConfig
from dragoman_agent.control import ControlChannel


def _rows(db_path):
    with sqlite3.connect(db_path) as conn:
        conn.row_factory = sqlite3.Row
        return [dict(row) for row in conn.execute(
            "SELECT * FROM transcript_lines ORDER BY created_at ASC, rowid ASC"
        )]


def test_transcript_lines_are_stored_in_order(tmp_path):
    db_path = tmp_path / "calls.db"
    callstore.init_callstore(db_path)
    callstore.record_transcript_line(
        db_path,
        call_id="call-1",
        role="agent",
        original="Guten Tag",
        english="Good day",
        created_at="2026-12-13T10:00:00+00:00",
    )
    callstore.record_transcript_line(
        db_path,
        call_id="call-1",
        role="callee",
        original="Hallo",
        english="Hello",
        created_at="2026-12-13T09:00:00+00:00",
    )

    rows = _rows(db_path)

    assert [row["role"] for row in rows] == ["callee", "agent"]
    assert rows[0]["call_id"] == "call-1"


def test_empty_call_id_is_not_saved(tmp_path):
    db_path = tmp_path / "calls.db"
    callstore.init_callstore(db_path)

    assert callstore.record_transcript_line(
        db_path, call_id="", role="agent", original="x", english="x"
    ) is None
    assert _rows(db_path) == []


def test_unknown_role_is_rejected(tmp_path):
    db_path = tmp_path / "calls.db"
    callstore.init_callstore(db_path)

    with pytest.raises(ValueError):
        callstore.record_transcript_line(
            db_path, call_id="call", role="system", original="x", english="x"
        )


def test_call_status_moves_from_ready_to_ended(tmp_path):
    db_path = tmp_path / "calls.db"
    with sqlite3.connect(db_path) as conn:
        conn.execute(
            "CREATE TABLE calls (id TEXT PRIMARY KEY, status TEXT NOT NULL, ended_at TEXT)"
        )
        conn.execute("INSERT INTO calls VALUES ('call-1', 'ready', NULL)")

    callstore.mark_call_active(db_path, "call-1")
    with sqlite3.connect(db_path) as conn:
        assert conn.execute(
            "SELECT status FROM calls WHERE id = 'call-1'"
        ).fetchone()[0] == "active"

    callstore.mark_call_ended(db_path, "call-1")
    with sqlite3.connect(db_path) as conn:
        status, ended_at = conn.execute(
            "SELECT status, ended_at FROM calls WHERE id = 'call-1'"
        ).fetchone()

    assert status == "ended"
    assert ended_at


def test_failed_call_is_not_overwritten_by_shutdown(tmp_path):
    db_path = tmp_path / "calls.db"
    with sqlite3.connect(db_path) as conn:
        conn.execute(
            "CREATE TABLE calls (id TEXT PRIMARY KEY, status TEXT NOT NULL, "
            "outcome TEXT, ended_at TEXT)"
        )
        conn.execute("INSERT INTO calls VALUES ('call-1', 'dialing', NULL, NULL)")

    callstore.mark_call_failed(db_path, "call-1", "busy")
    callstore.mark_call_ended(db_path, "call-1")

    with sqlite3.connect(db_path) as conn:
        status, outcome, ended_at = conn.execute(
            "SELECT status, outcome, ended_at FROM calls WHERE id = 'call-1'"
        ).fetchone()

    assert status == "failed"
    assert outcome == "busy"
    assert ended_at


class _Reader:
    def __init__(self, text: str) -> None:
        self._text = text

    async def read_all(self) -> str:
        return self._text


def test_operator_lines_are_forwarded_to_persistence():
    seen: list[str] = []

    async def record(text: str) -> None:
        seen.append(text)

    channel = ControlChannel(
        CallConfig(brief="book a table"), on_operator_line=record
    )

    asyncio.run(channel._handle(_Reader("ask about Tuesday"), "operator"))

    assert seen == ["ask about Tuesday"]


def test_a_broken_recorder_does_not_break_control():
    async def record(text: str) -> None:
        raise RuntimeError("database is locked")

    channel = ControlChannel(
        CallConfig(brief="book a table"), on_operator_line=record
    )

    asyncio.run(channel._record_operator("still works"))

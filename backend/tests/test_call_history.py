"""Call history storage and retention."""

from __future__ import annotations

import datetime as dt

import pytest

from app import calls, db


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "calls.db")
    db.init_db()
    return db


def _iso(days_ago: float = 0) -> str:
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days_ago)).isoformat()


def _create(store, call_id: str, created_at: str, status: str = "ended") -> None:
    store.create_call(
        {
            "id": call_id,
            "created_at": created_at,
            "direction": "outbound",
            "to_number": "",
            "company": "Practice",
            "target_language": "de",
            "operator_language": "en",
            "brief": "Book a cleaning.",
            "caller_name": "Mustafa",
            "caller_phone": "",
            "timezone": "Europe/Berlin",
            "room_name": f"dragoman-{call_id}",
            "status": status,
        }
    )


def _add_line(
    store,
    line_id: str,
    call_id: str,
    created_at: str,
    *,
    role: str = "agent",
    original: str = "Hallo",
    english: str = "Hello",
) -> None:
    with store._connect() as conn:
        conn.execute(
            "INSERT INTO transcript_lines "
            "(id, call_id, role, original, english, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (line_id, call_id, role, original, english, created_at),
        )


def _add_appointment(
    store,
    appointment_id: str,
    call_id: str,
    *,
    title: str = "Teeth cleaning",
    start_time: str = "2026-12-20T09:00:00+01:00",
) -> None:
    with store._connect() as conn:
        conn.execute(
            "INSERT INTO appointments "
            "(id, call_id, title, start_time, duration_min, timezone, "
            " attendee_name, attendee_phone, notes, status, created_at) "
            "VALUES (?, ?, ?, ?, 30, 'Europe/Berlin', 'Mustafa', '', '', 'booked', ?)",
            (appointment_id, call_id, title, start_time, _iso()),
        )


def test_purge_removes_old_calls_and_their_transcripts(store):
    _create(store, "old", _iso(days_ago=8))
    _create(store, "fresh", _iso(days_ago=1))
    _add_line(store, "l1", "old", _iso(days_ago=8))
    _add_line(store, "l2", "fresh", _iso(days_ago=1))

    removed = store.purge_expired_calls(7)

    assert removed == 1
    assert store.get_call("old") is None
    assert store.get_transcript("old") == []
    assert store.get_call("fresh") is not None
    assert len(store.get_transcript("fresh")) == 1


def test_purge_is_disabled_for_zero_days(store):
    _create(store, "old", _iso(days_ago=30))

    assert store.purge_expired_calls(0) == 0
    assert store.get_call("old") is not None


def test_list_calls_reports_line_count(store):
    _create(store, "a", _iso(days_ago=2))
    _create(store, "b", _iso(days_ago=1))
    _add_line(store, "l1", "a", _iso(days_ago=2))
    _add_line(store, "l2", "a", _iso(days_ago=2))

    rows = {row["id"]: row for row in store.list_calls()}

    assert rows["a"]["line_count"] == 2
    assert rows["b"]["line_count"] == 0
    assert list(rows) == ["b", "a"]


def test_transcript_is_returned_in_time_order(store):
    _create(store, "call", _iso())
    _add_line(store, "later", "call", "2026-12-13T10:00:00+00:00", original="zwei")
    _add_line(store, "earlier", "call", "2026-12-13T09:00:00+00:00", original="eins")

    lines = store.get_transcript("call")

    assert [line["id"] for line in lines] == ["earlier", "later"]


def test_detail_route_returns_call_and_lines(store):
    _create(store, "call", _iso(days_ago=1))
    _add_line(store, "line", "call", _iso(days_ago=1))
    _add_appointment(store, "appt", "call")

    result = calls.get_call("call")

    assert result["call"]["id"] == "call"
    assert [line["id"] for line in result["lines"]] == ["line"]
    assert [row["id"] for row in result["appointments"]] == ["appt"]


def test_transcript_is_saved_without_an_appointment(store):
    _create(store, "call", _iso(days_ago=1))
    _add_line(store, "line", "call", _iso(days_ago=1))

    result = calls.get_call("call")

    assert [line["id"] for line in result["lines"]] == ["line"]
    assert result["appointments"] == []


def test_detail_route_does_not_mix_appointments_between_calls(store):
    _create(store, "a", _iso(days_ago=1))
    _create(store, "b", _iso(days_ago=1))
    _add_appointment(store, "appt-a", "a")
    _add_appointment(store, "appt-b", "b")

    assert [row["id"] for row in calls.get_call("a")["appointments"]] == ["appt-a"]


def test_legacy_room_name_call_ids_are_normalised(store):
    _add_appointment(store, "legacy", "dragoman-call123")

    store.init_db()

    with store._connect() as conn:
        call_id = conn.execute(
            "SELECT call_id FROM appointments WHERE id = 'legacy'"
        ).fetchone()["call_id"]
    assert call_id == "call123"


def test_detail_route_rejects_expired_calls(store):
    _create(store, "old", _iso(days_ago=8))

    with pytest.raises(calls.HTTPException) as error:
        calls.get_call("old")

    assert error.value.status_code == 404


def test_health_reports_retention(store, monkeypatch):
    monkeypatch.setattr(calls, "CALL_RETENTION_DAYS", 3)

    assert calls.health()["call_retention_days"] == 3

"""Saved profile: defaults, round-trip, and validation."""

from __future__ import annotations

import asyncio

import pytest
from pydantic import ValidationError

from app import calls, db
from app.models import CallCreate, OperatorSettings


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "calls.db")
    db.init_db()
    return db


def test_defaults_before_first_save(store):
    settings = store.get_settings()

    assert settings["caller_name"] == ""
    assert settings["timezone"] == "Europe/Berlin"
    assert settings["operator_language"] == "en"
    assert settings["target_language"] == "de"
    assert settings["updated_at"] is None


def test_save_then_get_round_trip(store):
    store.save_settings(
        {
            "caller_name": "Mustafa",
            "timezone": "Europe/Berlin",
            "operator_language": "en",
            "target_language": "de",
        }
    )

    saved = store.get_settings()
    assert saved["caller_name"] == "Mustafa"
    assert saved["timezone"] == "Europe/Berlin"
    assert saved["updated_at"] is not None


def test_save_is_an_upsert(store):
    base = {
        "caller_name": "Mustafa",
        "timezone": "Europe/Berlin",
        "operator_language": "en",
        "target_language": "de",
    }
    store.save_settings(base)
    store.save_settings({**base, "target_language": "en"})

    assert store.get_settings()["target_language"] == "en"


def test_unknown_timezone_is_rejected():
    with pytest.raises(ValidationError):
        OperatorSettings(timezone="Mars/Olympus_Mons")


def test_name_is_trimmed():
    assert OperatorSettings(caller_name="  Mustafa  ").caller_name == "Mustafa"


def test_create_call_uses_and_snapshots_saved_settings(store, monkeypatch):
    store.save_settings(
        {
            "caller_name": "Mustafa",
            "timezone": "Europe/Berlin",
            "operator_language": "en",
            "target_language": "de",
        }
    )
    monkeypatch.setattr(calls, "operator_token", lambda **_kwargs: "token")
    monkeypatch.setattr(calls, "CALLEE_MODE", "local")
    monkeypatch.setattr(calls, "CALLER_ID", "+49 30 000000")
    monkeypatch.setattr(calls, "TELEPHONY_IMPLEMENTED", False)

    result = calls.create_call(
        CallCreate(brief="Book a cleaning.", company="Practice", to_number="+49 30 1")
    )

    row = store.get_call(result.call_id)
    assert row["caller_name"] == "Mustafa"
    assert row["timezone"] == "Europe/Berlin"
    assert row["target_language"] == "de"
    assert result.caller_id == "+49 30 000000"
    assert result.telephony_implemented is False


def test_create_call_requires_a_saved_name(store, monkeypatch):
    monkeypatch.setattr(calls, "operator_token", lambda **_kwargs: "token")

    with pytest.raises(calls.HTTPException) as error:
        calls.create_call(CallCreate(brief="Book a cleaning."))

    assert error.value.status_code == 400


def test_create_call_requires_a_number_once_telephony_is_live(store, monkeypatch):
    store.save_settings(
        {
            "caller_name": "Mustafa",
            "timezone": "Europe/Berlin",
            "operator_language": "en",
            "target_language": "de",
        }
    )
    monkeypatch.setattr(calls, "operator_token", lambda **_kwargs: "token")
    monkeypatch.setattr(calls, "CALLEE_MODE", "telephony")
    monkeypatch.setattr(calls, "TELEPHONY_IMPLEMENTED", True)

    with pytest.raises(calls.HTTPException) as error:
        calls.create_call(CallCreate(brief="Book a cleaning."))

    assert error.value.status_code == 400


def test_telephony_mode_is_local_until_implemented(monkeypatch):
    monkeypatch.setattr(calls, "CALLEE_MODE", "telephony")

    monkeypatch.setattr(calls, "TELEPHONY_IMPLEMENTED", False)
    assert calls.effective_callee_mode() == "local"

    monkeypatch.setattr(calls, "TELEPHONY_IMPLEMENTED", True)
    assert calls.effective_callee_mode() == "telephony"


def _save_profile(store):
    store.save_settings(
        {
            "caller_name": "Mustafa",
            "timezone": "Europe/Berlin",
            "operator_language": "en",
            "target_language": "de",
        }
    )


def test_telephony_call_binds_sip_identity_and_makes_operator_listen_only(
    store, monkeypatch
):
    _save_profile(store)
    captured: dict = {}

    def fake_token(**kwargs):
        captured.update(kwargs)
        return "token"

    monkeypatch.setattr(calls, "operator_token", fake_token)
    monkeypatch.setattr(calls, "CALLEE_MODE", "telephony")
    monkeypatch.setattr(calls, "TELEPHONY_IMPLEMENTED", True)

    result = calls.create_call(
        CallCreate(brief="Book a cleaning.", to_number="+49 30 123456")
    )

    assert result.callee_mode == "telephony"
    assert captured["can_publish"] is False
    assert captured["call_metadata"]["callee_mode"] == "telephony"
    assert captured["call_metadata"]["callee_identity"] == f"sip-{result.call_id}"


def test_local_mode_keeps_operator_as_callee_even_with_a_trunk(store, monkeypatch):
    _save_profile(store)
    captured: dict = {}

    def fake_token(**kwargs):
        captured.update(kwargs)
        return "token"

    monkeypatch.setattr(calls, "operator_token", fake_token)
    monkeypatch.setattr(calls, "CALLEE_MODE", "local")
    monkeypatch.setattr(calls, "TELEPHONY_IMPLEMENTED", True)

    result = calls.create_call(CallCreate(brief="Book a cleaning."))

    assert result.callee_mode == "local"
    assert captured["can_publish"] is True
    assert captured["call_metadata"]["callee_identity"] == f"operator-{result.call_id}"


def test_end_call_deletes_the_livekit_room(store, monkeypatch):
    _save_profile(store)
    monkeypatch.setattr(calls, "operator_token", lambda **_kwargs: "token")
    monkeypatch.setattr(calls, "TELEPHONY_IMPLEMENTED", False)
    result = calls.create_call(CallCreate(brief="Book a cleaning."))

    deleted: list[str] = []

    async def fake_delete(room_name: str) -> None:
        deleted.append(room_name)

    monkeypatch.setattr(calls, "_delete_room", fake_delete)

    ended = asyncio.run(calls.end_call(result.call_id))

    assert ended["status"] == "ended"
    assert deleted == [result.room]

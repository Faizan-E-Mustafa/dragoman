"""Provider-agnostic outbound dialing: request shape and SIP error mapping."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

from livekit import api

from dragoman_agent import config, dialer
from dragoman_agent.brief import CallConfig


class FakeSip:
    def __init__(self, *, info=None, error: BaseException | None = None):
        self.info = info or api.SIPParticipantInfo(
            participant_identity="sip-call-1", room_name="dragoman-call-1"
        )
        self.error = error
        self.request = None

    async def create_sip_participant(self, request):
        self.request = request
        if self.error is not None:
            raise self.error
        return self.info


def _ctx(sip: FakeSip):
    return SimpleNamespace(
        room=SimpleNamespace(name="dragoman-call-1"),
        api=SimpleNamespace(sip=sip),
    )


def _cfg(**overrides) -> CallConfig:
    values = {
        "brief": "Book a cleaning.",
        "to_number": "+49 30 123456",
        "callee_mode": "telephony",
        "callee_identity": "sip-call-1",
        "call_id": "call-1",
    }
    values.update(overrides)
    return CallConfig(**values)


def _patch_trunk(monkeypatch, trunk: str = "ST_local"):
    monkeypatch.setattr(config, "SIP_TRUNK_ID", trunk)
    monkeypatch.setattr(config, "SIP_NUMBER", "")
    monkeypatch.setattr(config, "SIP_RINGING_TIMEOUT_S", 45)
    monkeypatch.setattr(config, "SIP_MAX_CALL_DURATION_S", 0)


def test_dial_builds_a_provider_agnostic_sip_request(monkeypatch):
    _patch_trunk(monkeypatch)
    sip = FakeSip()

    result = asyncio.run(dialer.dial_callee(_ctx(sip), _cfg()))

    assert result.ok is True
    assert result.identity == "sip-call-1"
    request = sip.request
    assert request.sip_trunk_id == "ST_local"
    assert request.sip_call_to == "+49 30 123456"
    assert request.participant_identity == "sip-call-1"
    assert request.room_name == "dragoman-call-1"
    assert request.wait_until_answered is True
    assert request.ringing_timeout.seconds == 45
    assert request.play_dialtone is True


def test_dial_applies_optional_caller_id_and_duration(monkeypatch):
    _patch_trunk(monkeypatch)
    monkeypatch.setattr(config, "SIP_NUMBER", "+49 30 999999")
    monkeypatch.setattr(config, "SIP_MAX_CALL_DURATION_S", 600)
    sip = FakeSip()

    asyncio.run(dialer.dial_callee(_ctx(sip), _cfg()))

    assert sip.request.sip_number == "+49 30 999999"
    assert sip.request.max_call_duration.seconds == 600


def test_dial_returns_busy_outcome(monkeypatch):
    _patch_trunk(monkeypatch)
    error = api.SipCallError(
        "sip_call_failed",
        "busy",
        status=400,
        metadata={"sip_status_code": "486", "sip_status": "Busy Here"},
    )

    result = asyncio.run(
        dialer.dial_callee(_ctx(FakeSip(error=error)), _cfg())
    )

    assert result.ok is False
    assert result.outcome == dialer.OUTCOME_BUSY
    assert "Busy" in result.detail


def test_dial_returns_no_answer_outcome(monkeypatch):
    _patch_trunk(monkeypatch)
    error = api.SipCallError(
        "sip_call_failed",
        "timeout",
        status=408,
        metadata={"sip_status_code": "408", "sip_status": "Request Timeout"},
    )

    result = asyncio.run(
        dialer.dial_callee(_ctx(FakeSip(error=error)), _cfg())
    )

    assert result.outcome == dialer.OUTCOME_NO_ANSWER


def test_dial_without_trunk_is_a_clean_failure(monkeypatch):
    _patch_trunk(monkeypatch, trunk="")

    result = asyncio.run(dialer.dial_callee(_ctx(FakeSip()), _cfg()))

    assert result.ok is False
    assert result.outcome == dialer.OUTCOME_NO_TRUNK


def test_dial_without_number_is_a_clean_failure(monkeypatch):
    _patch_trunk(monkeypatch)

    result = asyncio.run(
        dialer.dial_callee(_ctx(FakeSip()), _cfg(to_number="  "))
    )

    assert result.ok is False
    assert result.outcome == dialer.OUTCOME_MISSING_NUMBER


def test_call_config_keeps_callee_mode_from_metadata():
    parsed = CallConfig.from_job_metadata(
        '{"brief":"Book a cleaning.","callee_mode":"telephony",'
        '"callee_identity":"sip-call-1","to_number":"+4930123"}'
    )

    assert parsed is not None
    assert parsed.callee_mode == "telephony"
    assert parsed.callee_identity == "sip-call-1"

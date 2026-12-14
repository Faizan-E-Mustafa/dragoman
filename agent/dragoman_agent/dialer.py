"""Outbound telephony: turn a phone number into a LiveKit SIP participant.

The agent owns the dial because it is already in the room, can wait for the
answer, and can bind its session to the participant that actually answered.
The carrier is invisible here: only the LiveKit outbound trunk ID is used.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

from google.protobuf.duration_pb2 import Duration
from livekit import api
from livekit.agents import JobContext

from . import config
from .brief import CallConfig

logger = logging.getLogger("dragoman.dialer")

# Outcomes are stored in SQLite and shown in the dashboard. Keep them stable.
OUTCOME_BUSY = "busy"
OUTCOME_NO_ANSWER = "no_answer"
OUTCOME_BLOCKED = "blocked"
OUTCOME_REJECTED = "rejected"
OUTCOME_TRUNK_ERROR = "trunk_error"
OUTCOME_UNREACHABLE = "unreachable"
OUTCOME_MISSING_NUMBER = "missing_number"
OUTCOME_NO_TRUNK = "no_trunk"


@dataclass(frozen=True)
class DialResult:
    ok: bool
    identity: str
    outcome: str = ""
    detail: str = ""


def classify_sip_error(exc: BaseException) -> tuple[str, str]:
    """Map a LiveKit/SIP error to a stable outcome and a human-readable detail."""
    if isinstance(exc, api.SipCallError):
        code = exc.sip_status_code
        reason = (exc.sip_status or exc.message or "").strip()

        if code == 486:
            return OUTCOME_BUSY, reason or "The line is busy."
        if code in (408, 480):
            return OUTCOME_NO_ANSWER, reason or "The phone was not answered."
        if code in (401, 403):
            return OUTCOME_BLOCKED, reason or "The carrier rejected the call."
        if code is not None and 400 <= code < 500:
            return OUTCOME_REJECTED, reason or f"The call was rejected ({code})."
        if code is not None and 500 <= code < 600:
            return OUTCOME_TRUNK_ERROR, reason or f"The carrier failed ({code})."
        return OUTCOME_REJECTED, reason or str(exc)

    # A timeout with no SIP status usually means the trunk was unreachable.
    return OUTCOME_UNREACHABLE, "Could not reach the telephony trunk."


async def dial_callee(ctx: JobContext, cfg: CallConfig) -> DialResult:
    """Create the SIP participant for this call.

    `wait_until_answered=True` means this returns only after the callee answers
    (or voicemail answers), or raises with a SIP failure. The session is started
    after this returns, so the greeting never plays to a ringing line.
    """
    identity = cfg.callee_identity.strip() or f"sip-{cfg.call_id or ctx.room.name}"
    number = cfg.to_number.strip()

    if not config.SIP_TRUNK_ID:
        return DialResult(False, identity, OUTCOME_NO_TRUNK, "No SIP trunk is configured.")
    if not number:
        return DialResult(False, identity, OUTCOME_MISSING_NUMBER, "No phone number was supplied.")

    kwargs: dict = {
        "room_name": ctx.room.name,
        "participant_identity": identity,
        "participant_name": "Receptionist",
        "sip_trunk_id": config.SIP_TRUNK_ID,
        "sip_call_to": number,
        "wait_until_answered": True,
        "ringing_timeout": Duration(seconds=config.SIP_RINGING_TIMEOUT_S),
        "play_dialtone": True,
    }
    if config.SIP_MAX_CALL_DURATION_S:
        kwargs["max_call_duration"] = Duration(
            seconds=config.SIP_MAX_CALL_DURATION_S
        )
    if config.SIP_NUMBER:
        kwargs["sip_number"] = config.SIP_NUMBER

    logger.info(
        "dialing room=%s identity=%s trunk=%s", ctx.room.name, identity, config.SIP_TRUNK_ID
    )
    try:
        info = await ctx.api.sip.create_sip_participant(
            api.CreateSIPParticipantRequest(**kwargs)
        )
    except (api.SipCallError, api.ServerError) as exc:
        outcome, detail = classify_sip_error(exc)
        logger.warning("dial failed identity=%s outcome=%s detail=%s", identity, outcome, detail)
        return DialResult(False, identity, outcome, detail)
    except Exception as exc:  # noqa: BLE001 - a dial must never crash the worker
        logger.exception("unexpected dial failure identity=%s", identity)
        return DialResult(False, identity, OUTCOME_UNREACHABLE, str(exc))

    answered = getattr(info, "participant_identity", "") or identity
    logger.info("dial answered identity=%s", answered)
    return DialResult(True, answered)


__all__ = [
    "DialResult",
    "classify_sip_error",
    "dial_callee",
    "OUTCOME_BUSY",
    "OUTCOME_NO_ANSWER",
    "OUTCOME_BLOCKED",
    "OUTCOME_REJECTED",
    "OUTCOME_TRUNK_ERROR",
    "OUTCOME_UNREACHABLE",
    "OUTCOME_MISSING_NUMBER",
    "OUTCOME_NO_TRUNK",
]

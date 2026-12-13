"""HTTP routes."""

from __future__ import annotations

import datetime as dt
import uuid

from fastapi import APIRouter, HTTPException

from . import db
from .config import (
    CALLEE_MODE,
    CALLER_ID,
    CALL_RETENTION_DAYS,
    LIVEKIT_URL,
    PROFILE,
    TELEPHONY_IMPLEMENTED,
)
from .models import CallCreate, CallTokenOut, OperatorSettings
from .tokens import operator_token

router = APIRouter(prefix="/api")


def effective_callee_mode() -> str:
    """The mode a call actually runs in.

    `DRAGOMAN_CALLEE_MODE=telephony` is wired ahead of the telephony work, but
    without a trunk it would leave the agent with no real callee. Until the
    trunk is implemented, force local mode so the dashboard cannot claim
    otherwise.
    """
    return CALLEE_MODE if TELEPHONY_IMPLEMENTED else "local"


@router.get("/health")
def health() -> dict:
    return {
        "ok": True,
        "profile": PROFILE,
        "callee_mode": effective_callee_mode(),
        "call_retention_days": CALL_RETENTION_DAYS,
        "telephony_implemented": TELEPHONY_IMPLEMENTED,
        "caller_id": CALLER_ID,
    }


@router.get("/settings")
def get_settings() -> dict:
    return db.get_settings()


@router.put("/settings")
def put_settings(body: OperatorSettings) -> dict:
    return db.save_settings(body.model_dump())


@router.post("/calls", response_model=CallTokenOut)
def create_call(body: CallCreate) -> CallTokenOut:
    """Create a call record and return everything the browser needs to join."""
    settings = db.get_settings()
    caller_name = str(settings["caller_name"]).strip()
    if not caller_name:
        raise HTTPException(
            status_code=400,
            detail="Save your name in Settings before starting a call.",
        )
    if TELEPHONY_IMPLEMENTED and not body.to_number.strip():
        raise HTTPException(
            status_code=400,
            detail="A practice number is required to place the call.",
        )

    call_id = uuid.uuid4().hex[:12]
    room = f"dragoman-{call_id}"
    callee_mode = effective_callee_mode()

    # The call row snapshots the profile: history keeps showing what was used
    # on that call even after the operator edits their settings.
    db.purge_expired_calls(CALL_RETENTION_DAYS)
    db.create_call(
        {
            "id": call_id,
            "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            "direction": body.direction,
            "to_number": body.to_number,
            "company": body.company,
            "target_language": settings["target_language"],
            "operator_language": settings["operator_language"],
            "brief": body.brief,
            "caller_name": caller_name,
            "timezone": settings["timezone"],
            "room_name": room,
            "status": "ready",
        }
    )

    token = operator_token(
        room=room,
        identity=f"operator-{call_id}",
        # The agent must know whose audio is the callee. Locally that is the
        # operator (who role-plays the receptionist); telephony will replace it
        # with the SIP participant's identity once the call is dialled.
        call_metadata={
            **body.model_dump(),
            "caller_name": caller_name,
            "timezone": settings["timezone"],
            "target_language": settings["target_language"],
            "operator_language": settings["operator_language"],
            "call_id": call_id,
            "callee_identity": (
                f"operator-{call_id}" if callee_mode == "local" else ""
            ),
            "callee_mode": callee_mode,
        },
    )
    return CallTokenOut(
        call_id=call_id,
        room=room,
        url=LIVEKIT_URL,
        token=token,
        callee_mode=callee_mode,
        target_language=settings["target_language"],
        operator_language=settings["operator_language"],
        company=body.company,
        to_number=body.to_number,
        caller_id=CALLER_ID,
        telephony_implemented=TELEPHONY_IMPLEMENTED,
    )


@router.get("/calls")
def get_calls() -> list[dict]:
    db.purge_expired_calls(CALL_RETENTION_DAYS)
    return db.list_calls()


@router.get("/calls/{call_id}")
def get_call(call_id: str) -> dict:
    db.purge_expired_calls(CALL_RETENTION_DAYS)
    call = db.get_call(call_id)
    if call is None:
        raise HTTPException(status_code=404, detail="call not found")
    return {
        "call": call,
        "lines": db.get_transcript(call_id),
        "appointments": db.list_appointments_for_call(call_id),
    }


@router.post("/calls/{call_id}/end")
def end_call(call_id: str) -> dict:
    call = db.end_call(call_id)
    if call is None:
        raise HTTPException(status_code=404, detail="call not found")
    return call


@router.get("/appointments")
def get_appointments() -> list[dict]:
    return db.list_appointments()

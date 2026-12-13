"""HTTP routes."""

from __future__ import annotations

import datetime as dt
import uuid

from fastapi import APIRouter, HTTPException

from . import db
from .config import CALLEE_MODE, CALL_RETENTION_DAYS, LIVEKIT_URL, PROFILE
from .models import CallCreate, CallTokenOut
from .tokens import operator_token

router = APIRouter(prefix="/api")


@router.get("/health")
def health() -> dict:
    return {
        "ok": True,
        "profile": PROFILE,
        "callee_mode": CALLEE_MODE,
        "call_retention_days": CALL_RETENTION_DAYS,
    }


@router.post("/calls", response_model=CallTokenOut)
def create_call(body: CallCreate) -> CallTokenOut:
    """Create a call record and return everything the browser needs to join."""
    call_id = uuid.uuid4().hex[:12]
    room = f"dragoman-{call_id}"

    db.purge_expired_calls(CALL_RETENTION_DAYS)
    db.create_call(
        {
            "id": call_id,
            "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            "direction": body.direction,
            "to_number": body.to_number,
            "company": body.company,
            "target_language": body.target_language,
            "operator_language": body.operator_language,
            "brief": body.brief,
            "caller_name": body.caller_name,
            "caller_phone": body.caller_phone,
            "timezone": body.timezone,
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
            "call_id": call_id,
            "callee_identity": (
                f"operator-{call_id}" if CALLEE_MODE == "local" else ""
            ),
            "callee_mode": CALLEE_MODE,
        },
    )
    return CallTokenOut(
        call_id=call_id,
        room=room,
        url=LIVEKIT_URL,
        token=token,
        callee_mode=CALLEE_MODE,
        target_language=body.target_language,
        operator_language=body.operator_language,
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

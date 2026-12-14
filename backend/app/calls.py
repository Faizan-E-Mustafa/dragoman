"""HTTP routes."""

from __future__ import annotations

import datetime as dt
import logging
import uuid

from fastapi import APIRouter, HTTPException
from livekit import api

from . import db
from .config import (
    CALLEE_MODE,
    CALLER_ID,
    CALL_RETENTION_DAYS,
    LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET,
    LIVEKIT_URL,
    PROFILE,
    TELEPHONY_IMPLEMENTED,
)
from .models import CallCreate, CallTokenOut, OperatorSettings
from .tokens import operator_token

logger = logging.getLogger("dragoman.backend.calls")

router = APIRouter(prefix="/api")


def effective_callee_mode() -> str:
    """The mode a call actually runs in.

    Telephony needs an outbound trunk. If none is configured, force local mode
    so the dashboard cannot claim a real phone will answer.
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
    callee_mode = effective_callee_mode()
    telephony = callee_mode == "telephony"
    if telephony and not body.to_number.strip():
        raise HTTPException(
            status_code=400,
            detail="A practice number is required to place the call.",
        )

    call_id = uuid.uuid4().hex[:12]
    room = f"dragoman-{call_id}"
    # The agent binds its session to this identity. In local mode that is the
    # operator role-playing the receptionist; in telephony it is the SIP
    # participant the agent is about to dial.
    callee_identity = f"sip-{call_id}" if telephony else f"operator-{call_id}"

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
        can_publish=not telephony,
        call_metadata={
            **body.model_dump(),
            "caller_name": caller_name,
            "timezone": settings["timezone"],
            "target_language": settings["target_language"],
            "operator_language": settings["operator_language"],
            "call_id": call_id,
            "callee_identity": callee_identity,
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


async def _delete_room(room_name: str) -> None:
    """Drop every participant, including a SIP callee.

    Marking the SQLite row ended is not enough for telephony: the phone leg
    lives in the LiveKit room, so the room must be deleted to send SIP BYE.
    """
    try:
        async with api.LiveKitAPI(
            LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET
        ) as lk:
            await lk.room.delete_room(api.DeleteRoomRequest(room=room_name))
    except Exception:  # noqa: BLE001 - the record is already closed
        logger.warning("could not delete room %s", room_name, exc_info=True)


@router.post("/calls/{call_id}/end")
async def end_call(call_id: str) -> dict:
    call = db.get_call(call_id)
    if call is None:
        raise HTTPException(status_code=404, detail="call not found")
    ended = db.end_call(call_id)
    if ended is None:
        raise HTTPException(status_code=404, detail="call not found")
    await _delete_room(str(ended["room_name"]))
    return ended


@router.get("/appointments")
def get_appointments() -> list[dict]:
    return db.list_appointments()

"""HTTP routes."""

from __future__ import annotations

import datetime as dt
import uuid

from fastapi import APIRouter, HTTPException

from . import db
from .config import LIVEKIT_URL, PROFILE
from .models import CallCreate, CallTokenOut
from .tokens import operator_token

router = APIRouter(prefix="/api")


@router.get("/health")
def health() -> dict:
    return {"ok": True, "profile": PROFILE}


@router.post("/calls", response_model=CallTokenOut)
def create_call(body: CallCreate) -> CallTokenOut:
    """Create a call record and return everything the browser needs to join."""
    call_id = uuid.uuid4().hex[:12]
    room = f"behalf-{call_id}"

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
        call_metadata=body.model_dump(),
    )
    return CallTokenOut(call_id=call_id, room=room, url=LIVEKIT_URL, token=token)


@router.get("/calls")
def get_calls() -> list[dict]:
    return db.list_calls()


@router.post("/calls/{call_id}/end")
def end_call(call_id: str) -> dict:
    call = db.end_call(call_id)
    if call is None:
        raise HTTPException(status_code=404, detail="call not found")
    return call


@router.get("/appointments")
def get_appointments() -> list[dict]:
    return db.list_appointments()

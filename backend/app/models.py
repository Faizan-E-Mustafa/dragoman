"""Request/response schemas."""

from __future__ import annotations

from pydantic import BaseModel, Field


class CallCreate(BaseModel):
    brief: str = Field(..., min_length=3, description="What the agent should do, in the operator's language")
    caller_name: str = "the caller"
    caller_phone: str = ""
    company: str = Field("", description="Who is being called")
    to_number: str = ""
    target_language: str = Field("de", description="Language spoken on the call")
    operator_language: str = Field("en", description="Language the operator writes in")
    timezone: str = "Europe/Berlin"
    direction: str = "outbound"


class CallOut(CallCreate):
    id: str
    room_name: str
    status: str
    created_at: str


class CallTokenOut(BaseModel):
    call_id: str
    room: str
    url: str
    token: str
    callee_mode: str
    target_language: str
    operator_language: str

"""Request/response schemas."""

from __future__ import annotations

from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field, field_validator

LanguageCode = Literal["de", "en"]


class OperatorSettings(BaseModel):
    """Facts that stay the same for every call, saved once.

    The operator's name is used for the AI disclosure; the timezone for
    interpreting "next week"; the two languages define the direction of every
    call. Phone numbers are deliberately absent: the outbound caller ID belongs
    to the telephony trunk, and the practice number changes per call.
    """

    caller_name: str = Field(
        "", max_length=120, description="Used in the AI disclosure"
    )
    timezone: str = "Europe/Berlin"
    operator_language: LanguageCode = Field(
        "en", description="Language the operator writes and reads"
    )
    target_language: LanguageCode = Field(
        "de", description="Language spoken on the call"
    )

    @field_validator("caller_name")
    @classmethod
    def _trim_name(cls, value: str) -> str:
        return value.strip()

    @field_validator("timezone")
    @classmethod
    def _valid_timezone(cls, value: str) -> str:
        value = value.strip() or "Europe/Berlin"
        try:
            ZoneInfo(value)
        except Exception as exc:  # noqa: BLE001 - any lookup failure is invalid
            raise ValueError(f"unknown timezone {value!r}") from exc
        return value


class CallCreate(BaseModel):
    """The parts of a call that change each time.

    Settings supply the caller's name, timezone and languages. The practice
    number is per call (telephony will dial it); it is optional while calls run
    in local test mode.
    """

    brief: str = Field(
        ..., min_length=3, description="What the agent should do, in the operator's language"
    )
    company: str = Field("", description="Who is being called")
    to_number: str = Field("", description="Practice number to dial")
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
    company: str = ""
    to_number: str = ""
    caller_id: str = ""
    telephony_implemented: bool = False

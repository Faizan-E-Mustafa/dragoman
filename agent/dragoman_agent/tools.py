"""The agent's function tools plus the per-call userdata container.

Dragoman is the caller, so there is deliberately **no** "list available slots"
tool: the agent does not own the other party's diary and must never present times
as if they were its own to offer. It asks for availability, and once a specific
time is agreed, it records it.
"""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field
from zoneinfo import ZoneInfo

from livekit.agents import RunContext, ToolError, function_tool

from .brief import CallConfig
from .calendar import record_appointment


@dataclass
class AgentData:
    """Per-session state. `userdata=` this into the AgentSession."""

    cfg: CallConfig
    tz: ZoneInfo
    db_path: str
    call_id: str = ""
    booked: dict | None = None

    def now(self) -> dt.datetime:
        return dt.datetime.now(self.tz)


class BookingTools:
    """Mixed into the agent. `@function_tool` methods are auto-collected."""

    @function_tool
    async def get_current_time(self, ctx: RunContext[AgentData]) -> str:
        """Get the current date and time.

        Call this whenever you need to reason about dates, for example to
        interpret a request like "next week" or to check whether a date the
        other person mentioned has already passed.
        """
        now = ctx.userdata.now()
        return f"The current date and time is {now:%A, %B %d, %Y at %H:%M} ({ctx.userdata.tz})."

    @function_tool
    async def record_appointment(
        self,
        ctx: RunContext[AgentData],
        start_time: str,
        duration_min: int = 30,
        notes: str = "",
    ) -> str:
        """Record the appointment the other person has offered and agreed to.

        Call this ONLY once the other person has stated a specific date and time
        and you have confirmed it back to them. Never call it with a time that
        was not actually said out loud on the call.

        Args:
            start_time: The agreed start, as ISO 8601 with a UTC offset,
                e.g. "2026-11-03T10:00:00+01:00". Use get_current_time first if
                you need to work out the date.
            duration_min: Length of the appointment in minutes, if stated.
            notes: Anything useful to remember (who you spoke to, room, etc.).
        """
        data = ctx.userdata
        try:
            parsed = dt.datetime.fromisoformat(start_time)
        except ValueError:
            raise ToolError(
                f"error: start_time {start_time!r} is not ISO 8601. Use e.g. "
                '"2026-11-03T10:00:00+01:00".'
            ) from None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=data.tz)

        appointment = record_appointment(
            data.db_path,
            parsed,
            title=data.cfg.brief.strip()[:120] or "Appointment",
            attendee_name=data.cfg.caller_name,
            attendee_phone=data.cfg.caller_phone,
            call_id=data.call_id,
            duration_min=duration_min,
            timezone=str(data.tz),
            notes=notes or data.cfg.brief.strip(),
        )
        data.booked = appointment

        local = parsed.astimezone(data.tz)
        return f"Recorded: {local.strftime('%A, %B %d at %H:%M')}."

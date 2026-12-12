"""Dragoman agent entrypoint.

Production path (dashboard):
    the FastAPI backend mints an operator token carrying the brief as explicit
    agent-dispatch metadata, then the operator connects → room is created →
    this agent is dispatched into it with `agent_name="dragoman"`.

Local path (no server, no phone):
    python -m dragoman_agent.agent console
"""

from __future__ import annotations

import asyncio
import logging
from zoneinfo import ZoneInfo

from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    ConversationItemAddedEvent,
    JobContext,
    cli,
    llm,
)
from livekit.agents.beta import EndCallTool
from livekit.agents.voice.room_io import RoomOptions
from livekit.plugins import silero

from . import config
from .brief import (
    CallConfig,
    build_greeting_instructions,
    build_instructions,
    default_call_config,
)
from .calendar import init_db
from .control import ControlChannel
from .providers import build_instruction_stt, build_models
from .tools import AgentData, BookingTools
from .translation import build_translator

logger = logging.getLogger("dragoman")

server = AgentServer()


class DragomanAgent(BookingTools, Agent):
    """Speaks one language entirely; booking tools come from BookingTools."""

    def __init__(self, data: AgentData) -> None:
        self.data = data
        super().__init__(
            instructions=build_instructions(data.cfg),
            tools=[
                EndCallTool(
                    # The tool result is fed back to the model, which then writes
                    # the closing line. Be explicit: some models otherwise
                    # narrate the end ("That was the end of the conversation")
                    # instead of saying goodbye.
                    end_instructions=(
                        "Say one short, natural goodbye in the call language. "
                        "Say nothing else: do not describe the call and do not "
                        "announce that the conversation has ended."
                    )
                )
            ],
        )

    async def on_enter(self) -> None:
        # The first line discloses the AI, in the target language.
        self.session.generate_reply(
            instructions=build_greeting_instructions(self.data.cfg)
        )


@server.rtc_session(agent_name=config.AGENT_NAME)
async def dragoman_agent(ctx: JobContext) -> None:
    ctx.log_context_fields = {"room": ctx.room.name, "route": config.PROFILE}
    config.validate()

    cfg = CallConfig.from_job_metadata(ctx.job.metadata) or default_call_config()

    # A second STT, in the operator's language, for spoken instructions. The
    # session's STT is busy streaming the callee in the call language and cannot
    # be reused. If it cannot be built, typed instructions still work.
    instruction_stt = None
    try:
        instruction_stt = build_instruction_stt(cfg.operator)
    except Exception:  # noqa: BLE001
        logger.exception(
            "voice instructions disabled: could not build the operator STT"
        )

    # Register the operator channel before anything slow happens. Building the
    # session (loading the VAD model, opening provider connections) takes a
    # moment, and LiveKit does not buffer text streams — a line typed in that
    # window has no handler to land on. Registering first lets us buffer it and
    # replay it via `mark_ready()` once the session is actually running.
    control = ControlChannel(cfg, instruction_stt=instruction_stt)
    control.register(ctx.room)

    await ctx.connect()
    init_db(config.DB_PATH)

    data = AgentData(
        cfg=cfg,
        tz=ZoneInfo(cfg.timezone),
        db_path=str(config.DB_PATH),
        call_id=ctx.room.name,
    )

    target = cfg.target
    models = build_models(target)
    session: AgentSession[AgentData] = AgentSession(
        userdata=data,
        stt=models.stt,
        llm=models.llm,
        tts=models.tts,
        vad=silero.VAD.load(),
    )

    control.attach(session)

    translator = build_translator()

    background: set[asyncio.Task] = set()

    def _spawn(coro) -> None:
        task = asyncio.create_task(coro)
        background.add(task)
        task.add_done_callback(background.discard)

    @session.on("conversation_item_added")
    def _on_item(ev: ConversationItemAddedEvent) -> None:
        message = ev.item
        if not isinstance(message, llm.ChatMessage):
            return

        # Per-turn latency, straight from the message that was just produced.
        timings = {
            key: round(value, 3)
            for key, value in (message.metrics or {}).items()
            if isinstance(value, (int, float))
            and key.endswith(("_ttft", "_ttfb", "_delay", "_latency", "_ttfs"))
        }
        logger.info("turn role=%s latency=%s", message.role, timings)

        text = (message.text_content or "").strip()
        if not text:
            return
        role = "agent" if message.role == "assistant" else "callee"
        _spawn(_translate_and_publish(role, text))

    async def _translate_and_publish(role: str, text: str) -> None:
        english = await translator.to_english(text, target.name)
        control.publish_transcript(
            ctx.room, role=role, original=text, english=english or text
        )

    async def _log_usage() -> None:
        logger.info(
            "call ended room=%s lang=%s usage=%s",
            ctx.room.name,
            target.code,
            session.usage,
        )

    ctx.add_shutdown_callback(_log_usage)

    # Bind the agent's ears to the callee, not just "whoever joined first".
    # Local testing points this at the operator (who role-plays the callee);
    # telephony will point it at the SIP participant. Without it, the operator
    # would win the race and the agent would never hear the real callee.
    start_kwargs = {}
    if cfg.callee_identity:
        start_kwargs["room_options"] = RoomOptions(
            participant_identity=cfg.callee_identity
        )

    await session.start(
        agent=DragomanAgent(data),
        room=ctx.room,
        **start_kwargs,
    )

    # The session is running now: release any operator lines typed while we were
    # still booting.
    control.mark_ready()


if __name__ == "__main__":
    cli.run_app(server)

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

from . import callstore, config, dialer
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
                    # The model says its own goodbye in the same turn as the
                    # hang-up call, and no tool reply is generated. With
                    # end_instructions set, the model would say a second
                    # goodbye after the tool returned.
                    end_instructions=None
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
    # Set by the backend dispatch metadata. Empty in console mode, where there
    # is no saved call record to attach a transcript to.
    call_id = cfg.call_id.strip()

    async def _save_operator_line(text: str) -> None:
        await asyncio.to_thread(
            callstore.record_transcript_line,
            config.DB_PATH,
            call_id=call_id,
            role="operator",
            original=text,
            english=text,
        )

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
    #
    # The schema is opened first so a line arriving immediately still has a
    # transcript table to write to.
    init_db(config.DB_PATH)
    callstore.init_callstore(config.DB_PATH)

    control = ControlChannel(
        cfg,
        instruction_stt=instruction_stt,
        on_operator_line=_save_operator_line if call_id else None,
    )
    control.register(ctx.room)

    await ctx.connect()

    telephony = cfg.callee_mode == "telephony"
    callee_identity = cfg.callee_identity

    if telephony:
        # The phone leg is the call. Wait for it to answer before starting the
        # session, so the greeting is never spoken into a ringing line.
        if call_id:
            try:
                await asyncio.to_thread(
                    callstore.mark_call_dialing, config.DB_PATH, call_id
                )
            except Exception:  # noqa: BLE001
                logger.exception("failed to mark call %s dialing", call_id)
        await control.publish_call_status(ctx.room, state="dialing")

        result = await dialer.dial_callee(ctx, cfg)
        if not result.ok:
            await control.publish_call_status(
                ctx.room,
                state="failed",
                outcome=result.outcome,
                detail=result.detail,
            )
            if call_id:
                try:
                    await asyncio.to_thread(
                        callstore.mark_call_failed,
                        config.DB_PATH,
                        call_id,
                        result.outcome,
                    )
                except Exception:  # noqa: BLE001
                    logger.exception("failed to mark call %s failed", call_id)
            # Drop the operator and any half-created SIP participant. The
            # dashboard sees the failed status and returns to a clean state.
            await asyncio.sleep(0.25)
            await ctx.delete_room()
            return

        callee_identity = result.identity
        await control.publish_call_status(ctx.room, state="active")

    if call_id:
        try:
            await asyncio.to_thread(
                callstore.mark_call_active, config.DB_PATH, call_id
            )
        except Exception:  # noqa: BLE001 - a status write must not break audio
            logger.exception("failed to mark call %s active", call_id)

    data = AgentData(
        cfg=cfg,
        tz=ZoneInfo(cfg.timezone),
        db_path=str(config.DB_PATH),
        call_id=call_id or ctx.room.name,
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

    if telephony:
        @ctx.room.on("participant_disconnected")
        def _on_participant_disconnected(participant) -> None:
            if participant.identity != callee_identity:
                return
            logger.info("SIP callee disconnected; ending the session")
            session.shutdown()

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
        english = english or text
        control.publish_transcript(
            ctx.room, role=role, original=text, english=english
        )
        if call_id:
            try:
                await asyncio.to_thread(
                    callstore.record_transcript_line,
                    config.DB_PATH,
                    call_id=call_id,
                    role=role,
                    original=text,
                    english=english,
                )
            except Exception:  # noqa: BLE001 - saving must not break the call
                logger.exception("failed to save transcript line")

    async def _on_shutdown() -> None:
        logger.info(
            "call ended room=%s lang=%s usage=%s",
            ctx.room.name,
            target.code,
            session.usage,
        )
        if call_id:
            try:
                await asyncio.to_thread(
                    callstore.mark_call_ended, config.DB_PATH, call_id
                )
            except Exception:  # noqa: BLE001
                logger.exception("failed to mark call %s ended", call_id)

        if telephony:
            # Marking the row ended does not drop the phone leg. Deleting the
            # room disconnects the SIP participant and sends BYE to the carrier.
            try:
                await ctx.delete_room()
            except Exception:  # noqa: BLE001
                logger.exception("failed to delete telephony room %s", ctx.room.name)

    ctx.add_shutdown_callback(_on_shutdown)

    # Bind the agent's ears to the callee, not just "whoever joined first".
    # Local testing points this at the operator (who role-plays the callee);
    # telephony points it at the SIP participant. Without it, the operator
    # would win the race and the agent would never hear the real callee.
    start_kwargs = {}
    if callee_identity:
        start_kwargs["room_options"] = RoomOptions(
            participant_identity=callee_identity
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

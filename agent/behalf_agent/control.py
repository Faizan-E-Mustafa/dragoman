"""The operator channel: typed control input and the translated transcript.

Two custom text-stream topics — never `lk.chat`, which on a phone call is wired
to the callee and would corrupt the conversation history.

    operator.control        operator -> agent    (typed commands)
    operator.transcript.en  agent -> operator    (English transcript, JSON)

Command grammar:
    <text>          say it on the call, in the target language
    /note <text>    add context silently; do not speak
    /end            end the call

Bare text is how the operator makes the agent speak — there is no `/say` verb.
Spoken lines queue behind whatever the agent is currently saying, so a sentence
already in progress is never cut off mid-word.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time

from livekit import rtc
from livekit.agents import AgentSession

from .brief import CallConfig

logger = logging.getLogger("behalf.control")

CONTROL_TOPIC = "operator.control"
TRANSCRIPT_TOPIC = "operator.transcript.en"


class ControlChannel:
    def __init__(self, cfg: CallConfig) -> None:
        self._cfg = cfg
        # The session is attached once it has been built, and `mark_ready()` is
        # called once it is actually running. Before that, incoming lines are
        # buffered: `session.generate_reply()` raises while the session is not
        # running, so dispatching early would silently drop the operator's text.
        self._session: AgentSession | None = None
        self._ready = False
        self._pending: list[tuple[str, str]] = []
        # asyncio keeps only weak refs to tasks; hold strong ones so the GC
        # cannot cancel an in-flight send.
        self._tasks: set[asyncio.Task] = set()

    def attach(self, session: AgentSession) -> None:
        self._session = session

    def mark_ready(self) -> None:
        """Flush operator lines that arrived before the session was running."""
        self._ready = True
        pending, self._pending = self._pending, []
        if pending:
            logger.info(
                "flushing %d operator line(s) buffered while the agent was starting",
                len(pending),
            )
        for identity, text in pending:
            self._spawn(self._run_dispatch(identity, text))

    def _spawn(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    # ---- inbound: operator -> agent -------------------------------------

    def register(self, room: rtc.Room) -> None:
        room.register_text_stream_handler(CONTROL_TOPIC, self._on_stream_opened)

    def _on_stream_opened(self, reader: rtc.TextStreamReader, identity: str) -> None:
        # The SDK calls this synchronously and ignores the return value, so the
        # async work has to be scheduled explicitly.
        self._spawn(self._handle(reader, identity))

    async def _handle(self, reader: rtc.TextStreamReader, identity: str) -> None:
        try:
            text = (await reader.read_all()).strip()
        except Exception as exc:  # noqa: BLE001
            logger.warning("failed reading control stream: %s", exc)
            return
        if not text:
            return
        logger.info("control from %s: %r", identity, text)
        if not self._ready or self._session is None:
            # The agent has joined the room but its session is still coming up.
            # Hold the line; `mark_ready()` replays it once the session runs.
            logger.info("session not running yet; buffering the operator line")
            self._pending.append((identity, text))
            return
        await self._run_dispatch(identity, text)

    async def _run_dispatch(self, identity: str, text: str) -> None:
        if not self._ready or self._session is None:
            self._pending.append((identity, text))
            return
        try:
            await self._dispatch(text)
        except Exception:  # noqa: BLE001
            # Never fail silently: a broken operator command used to vanish here.
            logger.exception("control command failed: %r", text)

    async def _dispatch(self, text: str) -> None:
        session = self._session
        if session is None:
            raise RuntimeError("control dispatched before the session was attached")

        if text.startswith("/end"):
            session.shutdown()
            return

        if text.startswith("/note"):
            note = text[len("/note") :].strip()
            if not note:
                return
            agent = session.current_agent
            if agent is None:
                logger.warning("no current agent; cannot attach note")
                return
            # `agent.chat_ctx` is a read-only view; copy, mutate, then publish.
            ctx = agent.chat_ctx.copy()
            ctx.add_message(
                role="system",
                content=(
                    "Operator note — this is background for you, do not read it aloud "
                    f"and do not mention it unless relevant: {note}"
                ),
            )
            agent.update_chat_ctx(ctx)
            logger.info(
                "operator note applied (%d chars); context now %d items",
                len(note),
                len(agent.chat_ctx.items),
            )
            return

        # Anything that isn't a known command is something the operator wants said
        # on the call. It queues behind the agent's current speech (the framework
        # default) so nothing is cut off mid-sentence.
        if session.current_speech is not None:
            logger.info("agent is speaking; the operator's line will be queued behind it")

        # The operator writes in their own language; the agent speaks the target
        # language on the call, so route through the LLM to translate + rephrase.
        #
        # `allow_interruptions=False` is deliberate: a normal-priority speech is
        # held until the turn detector believes the other side has stopped
        # speaking. When that detector is wrong (VAD noise, speaker→mic echo on a
        # real call) the line waits forever and is never spoken. An operator line
        # must not depend on that signal, so it is scheduled uninterruptibly.
        session.generate_reply(
            instructions=(
                f"An internal operator (never mention them) is directing you right "
                f"now and you must act on it immediately. Carry out what they ask by "
                f"speaking to the person on the call in {self._cfg.target.name}, as one "
                f"or two short natural sentences. Do not read the operator's wording "
                f"back verbatim, do not repeat your previous sentences or the reason "
                f"for the call, and do not restate this instruction. What the operator "
                f"says: {text}"
            ),
            allow_interruptions=False,
        )

    # ---- outbound: agent -> operator ------------------------------------

    def publish_transcript(self, room: rtc.Room, *, role: str, original: str, english: str) -> None:
        payload = json.dumps(
            {
                "role": role,  # "agent" | "callee"
                "original": original,
                "english": english,
                "ts": time.time(),
            },
            ensure_ascii=False,
        )
        self._spawn(self._send(room, payload, role))

    async def _send(self, room: rtc.Room, payload: str, role: str) -> None:
        try:
            await room.local_participant.send_text(payload, topic=TRANSCRIPT_TOPIC)
            logger.info("published transcript role=%s bytes=%d", role, len(payload))
        except Exception as exc:  # noqa: BLE001
            logger.warning("failed to publish transcript: %s", exc)

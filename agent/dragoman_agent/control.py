"""The operator channel: typed and spoken instructions, plus the transcript.

Never `lk.chat`, which on a phone call is wired to the callee and would corrupt
the conversation history. Custom topics keep the two directions separate:

    operator.control            operator -> agent    (typed commands)
    operator.instruction.audio  operator -> agent    (spoken instruction, bytes)
    operator.instruction.text   agent -> operator    (what was heard, JSON)
    operator.transcript.en      agent -> operator    (English transcript, JSON)

Typed command grammar:
    <text>          say it on the call, in the target language
    /note <text>    add context silently; do not speak
    /end            end the call

Spoken instructions are **not** parsed: the browser tags each clip with a mode
(`say` or `note`), so a stray "/end" in a transcript can never end the call.
Bare text is how the operator makes the agent speak — there is no `/say` verb.
Lines queue behind whatever the agent is currently saying, so a sentence already
in progress is never cut off mid-word.
"""

from __future__ import annotations

import asyncio
import contextlib
import io
import json
import logging
import time
from collections.abc import Awaitable, Callable

import av
from livekit import rtc
from livekit.agents import AgentSession, stt

from .brief import CallConfig

logger = logging.getLogger("dragoman.control")

CONTROL_TOPIC = "operator.control"
INSTRUCTION_AUDIO_TOPIC = "operator.instruction.audio"
INSTRUCTION_TEXT_TOPIC = "operator.instruction.text"
TRANSCRIPT_TOPIC = "operator.transcript.en"
CALL_STATUS_TOPIC = "operator.call.status"

# Browsers record at 48 kHz; STT providers want 16 kHz mono. `av` resamples in
# one step while decoding WebM/Opus, MP4/AAC, or WAV.
INSTRUCTION_SAMPLE_RATE = 16_000

# Inference STT has no batch API, so its one-shot transcription is a streaming
# call fed from the clip. Ending the input the instant the last frame is queued
# truncates the tail; a short drain lets the provider catch up.
STREAM_DRAIN_S = 0.5
STREAM_TIMEOUT_S = 15.0


def decode_audio(raw: bytes) -> list[rtc.AudioFrame]:
    """Decode a browser clip into 16 kHz mono PCM16 frames."""
    frames: list[rtc.AudioFrame] = []

    with av.open(io.BytesIO(raw)) as container:
        stream = next(
            (s for s in container.streams if s.type == "audio"), None
        )
        if stream is None:
            raise ValueError("clip has no audio stream")

        resampler = av.AudioResampler(
            format="s16", layout="mono", rate=INSTRUCTION_SAMPLE_RATE
        )

        def collect(resampled) -> None:
            if resampled is None:
                return
            outputs = resampled if isinstance(resampled, list) else [resampled]
            for output in outputs:
                samples = output.samples
                data = bytes(output.planes[0])[: samples * 2]
                if data:
                    frames.append(
                        rtc.AudioFrame(
                            data, INSTRUCTION_SAMPLE_RATE, 1, samples
                        )
                    )

        for frame in container.decode(stream):
            collect(resampler.resample(frame))
        collect(resampler.resample(None))

    return frames


async def transcribe(
    model: stt.STT, frames: list[rtc.AudioFrame], language: str
) -> str:
    """Transcribe a completed clip, using batch STT when the provider has it."""
    if model.capabilities.offline_recognize:
        event = await model.recognize(frames, language=language)
        return " ".join(
            alternative.text.strip()
            for alternative in event.alternatives
            if alternative.text
        ).strip()

    # Inference (cloud route) only exposes streaming, so run a one-shot stream.
    stream = model.stream(language=language)
    finals: list[str] = []

    async def consume() -> None:
        async for event in stream:
            if event.type != stt.SpeechEventType.FINAL_TRANSCRIPT:
                continue
            text = (event.alternatives[0].text or "").strip()
            if text:
                finals.append(text)

    consumer = asyncio.create_task(consume())
    try:
        for frame in frames:
            stream.push_frame(frame)
        await asyncio.sleep(STREAM_DRAIN_S)
        stream.end_input()
        await asyncio.wait_for(consumer, timeout=STREAM_TIMEOUT_S)
    except asyncio.TimeoutError:
        logger.warning("streaming transcription timed out")
    finally:
        await stream.aclose()
        if not consumer.done():
            consumer.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await consumer

    return " ".join(finals).strip()


class ControlChannel:
    def __init__(
        self,
        cfg: CallConfig,
        *,
        instruction_stt: stt.STT | None = None,
        on_operator_line: Callable[[str], Awaitable[None]] | None = None,
    ) -> None:
        self._cfg = cfg
        self._instruction_stt = instruction_stt
        # Optional persistence hook: every typed/spoken operator line is handed
        # to this callback so the saved transcript includes the operator side.
        self._on_operator_line = on_operator_line
        # The session is attached once it has been built, and `mark_ready()` is
        # called once it is actually running. Before that, incoming lines are
        # buffered: `session.generate_reply()` raises while the session is not
        # running, so dispatching early would silently drop the operator's text.
        self._session: AgentSession | None = None
        self._room: rtc.Room | None = None
        self._ready = False
        # (identity, text, voice mode). The mode is None for typed input, which
        # goes through the `/` command grammar; voice modes never do.
        self._pending: list[tuple[str, str, str | None]] = []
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
        for identity, text, voice_mode in pending:
            self._spawn(self._run_dispatch(identity, text, voice_mode))

    def _spawn(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    # ---- inbound: operator -> agent -------------------------------------

    def register(self, room: rtc.Room) -> None:
        self._room = room
        room.register_text_stream_handler(CONTROL_TOPIC, self._on_stream_opened)
        room.register_byte_stream_handler(
            INSTRUCTION_AUDIO_TOPIC, self._on_instruction_opened
        )

    def _on_stream_opened(self, reader: rtc.TextStreamReader, identity: str) -> None:
        # The SDK calls this synchronously and ignores the return value, so the
        # async work has to be scheduled explicitly.
        self._spawn(self._handle(reader, identity))

    def _on_instruction_opened(
        self, reader: rtc.ByteStreamReader, identity: str
    ) -> None:
        self._spawn(self._handle_instruction(reader, identity))

    async def _handle(self, reader: rtc.TextStreamReader, identity: str) -> None:
        try:
            text = (await reader.read_all()).strip()
        except Exception as exc:  # noqa: BLE001
            logger.warning("failed reading control stream: %s", exc)
            return
        if not text:
            return
        logger.info("control from %s: %r", identity, text)
        await self._record_operator(text)
        await self._run_dispatch(identity, text)

    async def _handle_instruction(
        self, reader: rtc.ByteStreamReader, identity: str
    ) -> None:
        mode = (reader.info.attributes or {}).get("mode", "say")
        if mode not in ("say", "note"):
            mode = "say"

        try:
            raw = b"".join([chunk async for chunk in reader])
        except Exception as exc:  # noqa: BLE001
            logger.warning("failed reading instruction audio: %s", exc)
            self._publish_instruction(
                mode=mode, error="Could not receive the audio. Try again."
            )
            return

        if self._instruction_stt is None:
            self._publish_instruction(
                mode=mode,
                error="Voice instructions are not configured for this route.",
            )
            return

        if not raw:
            self._publish_instruction(mode=mode, error="That clip was empty.")
            return

        try:
            frames = decode_audio(raw)
            if not frames:
                raise ValueError("no decodable audio")
            text = (
                await transcribe(
                    self._instruction_stt,
                    frames,
                    self._cfg.operator.stt_language,
                )
            ).strip()
        except Exception:  # noqa: BLE001
            logger.exception("instruction transcription failed")
            self._publish_instruction(
                mode=mode, error="Could not transcribe that. Try again."
            )
            return

        if not text:
            self._publish_instruction(
                mode=mode, error="Didn't catch that. Try again."
            )
            return

        logger.info("voice instruction from %s mode=%s: %r", identity, mode, text)
        await self._record_operator(text)
        # Echo what was heard so the dashboard can show it, then act.
        self._publish_instruction(text=text, mode=mode)
        await self._run_dispatch(identity, text, mode)

    async def _record_operator(self, text: str) -> None:
        callback = self._on_operator_line
        if callback is None or not text.strip():
            return
        try:
            await callback(text)
        except Exception:  # noqa: BLE001
            logger.exception("failed to save operator transcript line")

    async def _run_dispatch(
        self, identity: str, text: str, voice_mode: str | None = None
    ) -> None:
        if not self._ready or self._session is None:
            logger.info("session not running yet; buffering the operator line")
            self._pending.append((identity, text, voice_mode))
            return
        try:
            await self._dispatch(text, voice_mode=voice_mode)
        except Exception:  # noqa: BLE001
            # Never fail silently: a broken operator command used to vanish here.
            logger.exception("control command failed: %r", text)

    async def _dispatch(self, text: str, *, voice_mode: str | None = None) -> None:
        session = self._session
        if session is None:
            raise RuntimeError("control dispatched before the session was attached")

        # Voice is routed by its explicit mode, never by its contents. Only
        # typed input can reach the `/` grammar below.
        if voice_mode == "note":
            self._apply_note(text)
            return
        if voice_mode == "say":
            self._say(text)
            return

        if text.startswith("/end"):
            session.shutdown()
            return

        if text.startswith("/note"):
            self._apply_note(text[len("/note") :].strip())
            return

        # Anything that isn't a known command is something the operator wants said
        # on the call.
        self._say(text)

    def _apply_note(self, note: str) -> None:
        session = self._session
        if session is None:
            raise RuntimeError("control dispatched before the session was attached")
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

    def _say(self, text: str) -> None:
        session = self._session
        if session is None:
            raise RuntimeError("control dispatched before the session was attached")

        # This queues behind the agent's current speech (the framework default)
        # so nothing is cut off mid-sentence.
        if session.current_speech is not None:
            logger.info("agent is speaking; the operator's line will be queued behind it")

        # The operator speaks/writes in their own language; the agent speaks the
        # target language on the call, so route through the LLM to rephrase.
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
                f"or two short natural sentences. Your first words must be the new "
                f"question or request itself: do not open with an acknowledgement, "
                f"thanks, or a comment on the other person's last turn. Do not read "
                f"the operator's wording back verbatim, do not repeat your previous "
                f"sentences or the reason for the call, and do not restate this "
                f"instruction. What the operator says: {text}"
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
        self._spawn(
            self._send(room, payload, TRANSCRIPT_TOPIC, f"transcript role={role}")
        )

    async def publish_call_status(
        self,
        room: rtc.Room,
        *,
        state: str,
        outcome: str = "",
        detail: str = "",
    ) -> None:
        """Tell the dashboard what the phone leg is doing.

        States are deliberately small: dialing, active, failed, ended. The
        dashboard should never have to infer a dial failure from silence.
        """
        payload = json.dumps(
            {
                "state": state,
                "outcome": outcome,
                "detail": detail,
                "ts": time.time(),
            },
            ensure_ascii=False,
        )
        await self._send(room, payload, CALL_STATUS_TOPIC, f"call status={state}")

    def _publish_instruction(
        self, *, text: str = "", mode: str = "say", error: str | None = None
    ) -> None:
        room = self._room
        if room is None:
            return
        payload: dict[str, str] = {"mode": mode}
        if error:
            payload["error"] = error
        else:
            payload["text"] = text
        self._spawn(
            self._send(
                room,
                json.dumps(payload, ensure_ascii=False),
                INSTRUCTION_TEXT_TOPIC,
                "instruction",
            )
        )

    async def _send(
        self, room: rtc.Room, payload: str, topic: str, label: str
    ) -> None:
        try:
            await room.local_participant.send_text(payload, topic=topic)
            logger.info("published %s bytes=%d", label, len(payload))
        except Exception as exc:  # noqa: BLE001
            logger.warning("failed to publish %s: %s", label, exc)

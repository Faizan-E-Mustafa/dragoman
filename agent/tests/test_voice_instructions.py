"""Spoken operator instructions: decode, transcribe, and dispatch.

No microphone and no provider call: the audio is synthesised and the STT is
faked, so this runs in CI.
"""

from __future__ import annotations

import asyncio
import io
import wave

import pytest
from livekit.agents import llm, stt

from dragoman_agent import config, control
from dragoman_agent.brief import CallConfig
from dragoman_agent.control import ControlChannel, decode_audio, transcribe
from dragoman_agent.providers import build_instruction_stt


def _wav(seconds: float = 0.3, rate: int = 48_000) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(b"\x00\x00" * int(rate * seconds))
    return buffer.getvalue()


def test_decode_audio_resamples_to_16k_mono():
    frames = decode_audio(_wav(seconds=0.3, rate=48_000))
    assert frames
    assert all(frame.sample_rate == 16_000 for frame in frames)
    assert all(frame.num_channels == 1 for frame in frames)
    samples = sum(frame.samples_per_channel for frame in frames)
    assert 0.25 * 16_000 < samples < 0.35 * 16_000


class FakeSession:
    def __init__(self) -> None:
        self.current_speech = None
        self.current_agent = None
        self.replies: list[tuple[str, bool]] = []
        self.shut = False

    def generate_reply(self, *, instructions: str, allow_interruptions: bool) -> None:
        self.replies.append((instructions, allow_interruptions))

    def shutdown(self) -> None:
        self.shut = True


class FakeAgent:
    def __init__(self) -> None:
        self.chat_ctx = llm.ChatContext()

    def update_chat_ctx(self, ctx: llm.ChatContext) -> None:
        self.chat_ctx = ctx


class FakeReader:
    def __init__(self, data: bytes, *, mode: str = "say") -> None:
        self._data = data
        self.info = type("Info", (), {"attributes": {"mode": mode}})()

    def __aiter__(self):
        return self

    async def __anext__(self) -> bytes:
        if not self._data:
            raise StopAsyncIteration
        data, self._data = self._data, b""
        return data


class FakeSTT:
    def __init__(self, text: str, *, offline: bool = True) -> None:
        self.text = text
        self.calls: list[tuple[int, str]] = []
        self.capabilities = type(
            "Capabilities", (), {"offline_recognize": offline}
        )()

    async def recognize(self, buffer, *, language: str):
        self.calls.append((len(buffer), language))
        alternative = type("Alternative", (), {"text": self.text})()
        return type("Event", (), {"alternatives": [alternative]})()


def _channel() -> ControlChannel:
    cfg = CallConfig(brief="book a table", target_language="de", operator_language="en")
    channel = ControlChannel(cfg)
    channel.attach(FakeSession())
    channel._ready = True
    return channel


def test_voice_say_bypasses_the_command_parser():
    channel = _channel()
    asyncio.run(channel._dispatch("/end", voice_mode="say"))
    assert channel._session.shut is False
    assert channel._session.replies
    assert "/end" in channel._session.replies[0][0]


def test_voice_note_updates_context_without_speaking():
    channel = _channel()
    channel._session.current_agent = FakeAgent()
    asyncio.run(channel._dispatch("they sound busy", voice_mode="note"))
    assert channel._session.replies == []
    items = channel._session.current_agent.chat_ctx.items
    assert items and items[-1].role == "system"
    assert "they sound busy" in items[-1].text_content


def test_instruction_is_transcribed_and_spoken():
    channel = _channel()
    channel._instruction_stt = FakeSTT("ask if Tuesday works")
    asyncio.run(channel._handle_instruction(FakeReader(_wav()), "operator"))

    assert channel._instruction_stt.calls
    assert channel._instruction_stt.calls[0][1] == "en-US"
    assert channel._session.replies
    instructions, interruptible = channel._session.replies[0]
    assert "ask if Tuesday works" in instructions
    assert "Your first words must be the new question or request itself" in instructions
    assert interruptible is False


def test_empty_transcript_dispatches_nothing():
    channel = _channel()
    channel._instruction_stt = FakeSTT("   ")
    asyncio.run(channel._handle_instruction(FakeReader(_wav()), "operator"))
    assert channel._session.replies == []


class FakeStream:
    def __init__(self, finals: list[str]) -> None:
        self.finals = finals
        self.pushed = 0

    def push_frame(self, frame) -> None:
        self.pushed += 1

    def end_input(self) -> None:
        pass

    async def aclose(self) -> None:
        pass

    async def __aiter__(self):
        for text in self.finals:
            alternative = type("Alternative", (), {"text": text})()
            yield type(
                "Event",
                (),
                {
                    "type": stt.SpeechEventType.FINAL_TRANSCRIPT,
                    "alternatives": [alternative],
                },
            )()


class FakeStreamingSTT:
    def __init__(self, finals: list[str]) -> None:
        self.finals = finals
        self.capabilities = type(
            "Capabilities", (), {"offline_recognize": False}
        )()
        self.streamed: FakeStream | None = None

    def stream(self, *, language: str) -> FakeStream:
        self.streamed = FakeStream(self.finals)
        return self.streamed


def test_streaming_transcription_joins_final_segments(monkeypatch):
    monkeypatch.setattr(control, "STREAM_DRAIN_S", 0)
    model = FakeStreamingSTT(["ask if Tuesday", "works"])
    text = asyncio.run(transcribe(model, decode_audio(_wav()), "en-US"))
    assert text == "ask if Tuesday works"
    assert model.streamed is not None
    assert model.streamed.pushed > 0


def test_batch_transcription_uses_recognize_when_available():
    model = FakeSTT("ask if Tuesday works")
    text = asyncio.run(transcribe(model, decode_audio(_wav()), "en-US"))
    assert text == "ask if Tuesday works"
    assert model.calls
    assert model.calls[0][1] == "en-US"


def test_operator_language_falls_back_to_english():
    cfg = CallConfig(brief="x", operator_language="xx")
    assert cfg.operator.code == "en"


@pytest.fixture
def cloud_keys(monkeypatch):
    monkeypatch.setattr(config, "PROFILE", "cloud")
    monkeypatch.setattr(config, "LIVEKIT_URL", "wss://demo.livekit.cloud")
    monkeypatch.setattr(config, "LIVEKIT_API_KEY", "k" * 32)
    monkeypatch.setattr(config, "LIVEKIT_API_SECRET", "s" * 32)


@pytest.fixture
def selfhosted_keys(monkeypatch):
    monkeypatch.setattr(config, "PROFILE", "selfhosted")
    monkeypatch.setattr(config, "DEEPGRAM_API_KEY", "dg")


def test_instruction_stt_cloud_uses_operator_language(cloud_keys):
    stt_model = build_instruction_stt(config.language("en"), profile="cloud")
    assert stt_model._opts.language == "en-US"


def test_instruction_stt_selfhosted_uses_operator_language(selfhosted_keys):
    stt_model = build_instruction_stt(config.language("en"), profile="selfhosted")
    assert stt_model._opts.language == "en-US"
    assert stt_model._opts.model == "nova-3"


def test_instruction_stt_rejects_unknown_route():
    with pytest.raises(ValueError):
        build_instruction_stt(config.language("en"), profile="nope")

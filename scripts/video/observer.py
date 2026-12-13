"""Silent observer for a Dragoman demo call.

Joins the LiveKit room with its own identity, subscribes to the agent's audio
and the callee's audio, and records each track to a WAV file with wall-clock
metadata. Also captures the translation stream and transcriptions.

Spawned by capture_demo.mjs; writes into video/out/observer/.
"""

from __future__ import annotations

import asyncio
import json
import os
import signal
import sys
import time
import wave
from pathlib import Path

from livekit import api, rtc

ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = ROOT / "agent" / ".env.local"
OUT = ROOT / "video" / "out" / "observer"
STOP = OUT / "stop"

SAMPLE_RATE = 48000
CHANNELS = 1
MAX_SECONDS = 240


def env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if value:
        return value
    for line in ENV_FILE.read_text().splitlines():
        line = line.strip()
        if line.startswith(f"{name}="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit(f"{name} missing")


def mint(room: str) -> str:
    return (
        api.AccessToken(env("LIVEKIT_API_KEY"), env("LIVEKIT_API_SECRET"))
        .with_identity("observer")
        .with_name("Observer")
        .with_grants(
            api.VideoGrants(
                room_join=True,
                room=room,
                can_publish=False,
                can_subscribe=True,
                can_publish_data=True,
            )
        )
        .to_jwt()
    )


class Recorder:
    def __init__(self, participant: str, kind: str, directory: Path) -> None:
        self.participant = participant
        self.kind = kind
        self.path = directory / f"{kind}-{participant}.wav"
        self.start_wall = time.time()
        self.first_sound_wall: float | None = None
        self.last_sound_wall: float | None = None
        self.frames = 0
        self._wav = wave.open(str(self.path), "wb")
        self._wav.setnchannels(CHANNELS)
        self._wav.setsampwidth(2)
        self._wav.setframerate(SAMPLE_RATE)

    def write(self, frame) -> None:
        data = bytes(frame.data)
        self._wav.writeframes(data)
        self.frames += 1
        now = time.time()
        # Cheap gross-energy check; enough to find the first utterance.
        peak = max(abs(int.from_bytes(data[i:i + 2], "little", signed=True))
                   for i in range(0, min(len(data), 1920), 2)) if data else 0
        if peak > 350:
            if self.first_sound_wall is None:
                self.first_sound_wall = now
            self.last_sound_wall = now

    def close(self) -> dict:
        self._wav.close()
        return {
            "participant": self.participant,
            "kind": self.kind,
            "file": str(self.path.relative_to(ROOT)),
            "start_wall": self.start_wall,
            "first_sound_wall": self.first_sound_wall,
            "last_sound_wall": self.last_sound_wall,
            "duration": round(self.frames * 0.01, 3),
        }


async def main() -> None:
    call = json.loads((ROOT / "video" / "out" / "call.json").read_text())
    OUT.mkdir(parents=True, exist_ok=True)
    if STOP.exists():
        STOP.unlink()

    room = rtc.Room()
    recorders: dict[str, Recorder] = {}
    tasks: set[asyncio.Task] = set()
    transcript: list[dict] = []
    connected_wall: float | None = None
    stop = asyncio.Event()

    def on_signal(*_args) -> None:
        stop.set()

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)

    async def pump(track: rtc.Track, participant: str, kind: str) -> None:
        recorder = Recorder(participant, kind, OUT)
        recorders[f"{kind}-{participant}"] = recorder
        try:
            stream = rtc.AudioStream(track, sample_rate=SAMPLE_RATE,
                                     num_channels=CHANNELS)
            async for event in stream:
                recorder.write(event.frame)
                if stop.is_set():
                    break
        except Exception as exc:  # noqa: BLE001
            print(f"[observer] {kind}/{participant} stream ended: {exc}",
                  file=sys.stderr)
        finally:
            recorder.close()

    @room.on("track_subscribed")
    def _on_track(track, publication, participant) -> None:
        if track.kind != rtc.TrackKind.KIND_AUDIO:
            return
        kind = "agent" if participant.kind == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT else "callee"
        task = asyncio.create_task(pump(track, participant.identity, kind))
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    @room.on("transcription_received")
    def _on_transcription(segments, participant, _publication) -> None:
        for seg in segments:
            if not seg.final:
                continue
            transcript.append({
                "wall": time.time(),
                "from": participant.identity,
                "role": "agent" if participant.kind == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT else "callee",
                "language": "de",
                "text": seg.text,
            })

    def _on_stream(reader: rtc.TextStreamReader, identity: str) -> None:
        async def read() -> None:
            try:
                payload = json.loads(await reader.read_all())
            except Exception:  # noqa: BLE001
                return
            if payload.get("english"):
                transcript.append({
                    "wall": time.time(),
                    "from": identity,
                    "role": "agent",
                    "language": "en",
                    "text": payload["english"],
                })

        task = asyncio.create_task(read())
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    room.register_text_stream_handler("operator.transcript.en", _on_stream)

    await room.connect(call["url"], mint(call["room"]))
    connected_wall = time.time()
    print(f"[observer] connected to {call['room']}", flush=True)

    async def watch() -> None:
        deadline = time.time() + MAX_SECONDS
        while time.time() < deadline:
            if STOP.exists():
                break
            await asyncio.sleep(0.25)
        stop.set()

    watcher = asyncio.create_task(watch())
    await stop.wait()
    watcher.cancel()
    for task in list(tasks):
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    try:
        await room.disconnect()
    except Exception:  # noqa: BLE001
        pass

    meta = {
        "room": call["room"],
        "url": call["url"],
        "connected_wall": connected_wall,
        # recorders are closed when their pump task exits; read their state here.
        "tracks": [
        {
            "participant": r.participant, "kind": r.kind,
            "file": str(r.path.relative_to(ROOT)),
            "start_wall": r.start_wall,
            "first_sound_wall": r.first_sound_wall,
            "last_sound_wall": r.last_sound_wall,
        }
        for r in recorders.values()
    ],
    }
    (OUT / "meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False))
    print(f"[observer] wrote {len(recorders)} track(s), {len(transcript)} transcript events",
          flush=True)


if __name__ == "__main__":
    asyncio.run(main())

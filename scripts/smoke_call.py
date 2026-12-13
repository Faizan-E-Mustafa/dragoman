"""End-to-end smoke test for Dragoman — no browser, no phone, no microphone.

Places a call through the backend, joins as the callee (headless), and checks:

  1. the agent speaks the target language (transcript arrives),
  2. the English translation flows on `operator.transcript.en`,
  3. a typed instruction on `operator.control` makes the agent speak again.

Usage (backend + livekit-server + agent worker must already be running):

    cd agent && uv run python ../scripts/smoke_call.py
"""

from __future__ import annotations

import asyncio
import json

import aiohttp
from livekit import rtc

API = "http://127.0.0.1:8000"
TRANSCRIPT_TOPIC = "operator.transcript.en"
CONTROL_TOPIC = "operator.control"

GREETING_WAIT_S = 18
INJECT_WAIT_S = 18

BRIEF = (
    "Call a dental practice and book a teeth-cleaning appointment for next week, "
    "preferably in the morning."
)

SETTINGS = {
    "caller_name": "Mustafa",
    "timezone": "Europe/Berlin",
    "target_language": "de",
    "operator_language": "en",
}


async def save_settings() -> None:
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=20)) as client:
        async with client.put(f"{API}/api/settings", json=SETTINGS) as resp:
            if resp.status != 200:
                raise SystemExit(
                    f"save settings failed: {resp.status} {await resp.text()}"
                )


async def create_call() -> dict:
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=20)) as client:
        async with client.post(
            f"{API}/api/calls",
            json={
                "brief": BRIEF,
                "company": "Zahnarztpraxis",
                "to_number": "",
            },
        ) as resp:
            if resp.status != 200:
                raise SystemExit(f"create call failed: {resp.status} {await resp.text()}")
            return await resp.json()


async def main() -> None:
    await save_settings()
    call = await create_call()
    print(f"call_id={call['call_id']} room={call['room']}\n" + "-" * 60)

    room = rtc.Room()
    heard_de: set[str] = set()
    heard_en: set[str] = set()
    # asyncio only weakly references tasks; hold them or the GC kills the read.
    pending: set[asyncio.Task] = set()

    @room.on("transcription_received")
    def _on_transcript(segments, participant, _publication) -> None:
        for seg in segments:
            if seg.final and seg.text not in heard_de:
                heard_de.add(seg.text)
                print(f"[DE] {seg.text}")

    def _on_stream(reader: rtc.TextStreamReader, _identity: str) -> None:
        async def _read() -> None:
            try:
                data = json.loads(await reader.read_all())
            except Exception:  # noqa: BLE001
                return
            english = data.get("english")
            if english and english not in heard_en:
                heard_en.add(english)
                print(f"[EN] {english}")

        task = asyncio.create_task(_read())
        pending.add(task)
        task.add_done_callback(pending.discard)

    room.register_text_stream_handler(TRANSCRIPT_TOPIC, _on_stream)

    await room.connect(call["url"], call["token"])
    print(f"connected as {room.local_participant.identity}; waiting for the agent...\n")

    await asyncio.sleep(GREETING_WAIT_S)

    command = "Ask if they have anything free earlier in the week"
    print(f"\n>>> injecting: {command}\n")
    await room.local_participant.send_text(command, topic=CONTROL_TOPIC)

    await asyncio.sleep(INJECT_WAIT_S)
    await room.disconnect()

    print("-" * 60)
    print(f"German turns: {len(heard_de)}   English turns: {len(heard_en)}")

    ok = True
    if not heard_de:
        print("FAIL: the agent never spoke")
        ok = False
    if not heard_en:
        print("FAIL: no English translation arrived")
        ok = False
    if len(heard_de) < 2:
        print("FAIL: the injected instruction produced no reply")
        ok = False
    print("RESULT:", "OK" if ok else "FAILED")


if __name__ == "__main__":
    asyncio.run(main())

"""Build the static assets for the in-app demo call.

Reuses the captured call in ``video/out`` and the recorded operator instruction
in ``video/audio`` to produce:

  frontend/public/demo/call.opus   54 s, mono, the call bed with the
                                   operator instruction mixed in
  frontend/public/demo/demo.json   turns, notes, timings and the booking

The dashboard only reads those two files, so the demo works without
microphone, keys, LiveKit or the video build. This script is a dev tool: it
needs the local capture (``video/out``) and the demo call row in
``dragoman.db``.

Run from the repo root:

    python3 scripts/video/build_demo_assets.py
"""

from __future__ import annotations

import json
import sqlite3
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))

DB = REPO_ROOT / "dragoman.db"
CALL_ID = "4cf99098dad4"
OUT_DIR = REPO_ROOT / "frontend" / "public" / "demo"
OPUS_BITRATE = "48k"
TITLE_EN = "Dental cleaning with check-up"

# One line per turn, in the order of S3. The fourth turn is the instruction.
NOTES = [
    "Discloses it is an AI calling for you",
    "Answers in German — you read it in English",
    "Reads the slot back before booking",
    "Only the agent hears this",
    "Answers your follow-up in German",
    "Confirms the appointment",
    "Call ends — the booking is saved",
]


def fail(message: str) -> None:
    raise SystemExit(f"build_demo_assets: {message}")


for _required in (
    REPO_ROOT / "video" / "out" / "session.json",
    REPO_ROOT / "video" / "out" / "observer" / "meta.json",
    REPO_ROOT / "video" / "audio" / "manifest.json",
):
    if not _required.exists():
        fail(f"missing {_required.relative_to(REPO_ROOT)}; record the call first")

from build_variants import (  # noqa: E402
    MANIFEST,
    S3,
    call_audio,
    cut_plan,
    duration,
)


def load_rows():
    if not DB.exists():
        fail(f"{DB} not found")
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    call = con.execute(
        "select brief, company, target_language, operator_language, caller_name, timezone "
        "from calls where id = ?",
        (CALL_ID,),
    ).fetchone()
    lines = con.execute(
        "select role, original, english from transcript_lines "
        "where call_id = ? order by created_at",
        (CALL_ID,),
    ).fetchall()
    booking = con.execute(
        "select title, notes, start_time, duration_min, timezone, attendee_name, status "
        "from appointments where call_id = ? order by start_time limit 1",
        (CALL_ID,),
    ).fetchone()
    con.close()

    if call is None:
        fail(f"call {CALL_ID} is not in {DB.name}")
    if len(lines) != len(S3):
        fail(f"expected {len(S3)} transcript lines, found {len(lines)}")
    if booking is None:
        fail(f"no appointment for call {CALL_ID}")
    return call, lines, booking


def build() -> None:
    call, lines, booking = load_rows()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    starts, _ = cut_plan(S3)
    steer_at = starts[3]
    instruction_at = steer_at + 0.3
    resume_at = starts[4]

    bed = OUT_DIR / "call-bed.wav"
    call_audio(S3, [(MANIFEST["i1"]["file"], instruction_at, 1.0)], bed)

    # Normalise in two passes. Encoding straight from the loudnorm filter can
    # overshoot into clipping; a PCM round-trip keeps the peaks predictable.
    normalised = OUT_DIR / "call-norm.wav"
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(bed),
            "-af", "loudnorm=I=-17:TP=-2.5:LRA=11,volume=1.5dB,aresample=48000",
            "-ac", "1", "-c:a", "pcm_s16le",
            str(normalised),
        ],
        check=True,
    )

    opus = OUT_DIR / "call.opus"
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(normalised),
            "-c:a", "libopus", "-b:a", OPUS_BITRATE, "-application", "voip",
            str(opus),
        ],
        check=True,
    )
    bed.unlink()
    normalised.unlink()
    audio_seconds = round(duration(opus), 2)

    turns = []
    for index, (row, (a, b)) in enumerate(zip(lines, S3)):
        start = starts[index]
        end = start + (b - a)
        if row["role"] == "operator":
            start = instruction_at
            end = instruction_at + MANIFEST["i1"]["duration"]
        turns.append(
            {
                "start": round(start, 2),
                "end": round(end, 2),
                "role": row["role"],
                "original": row["original"],
                "english": row["english"],
                "note": NOTES[index],
            }
        )

    if turns[3]["role"] != "operator":
        fail("the fourth turn is not the operator instruction")

    data = {
        "call_id": CALL_ID,
        "company": call["company"],
        "brief": call["brief"],
        "caller_name": call["caller_name"],
        "target_language": call["target_language"],
        "operator_language": call["operator_language"],
        "duration": audio_seconds,
        "steer_at": round(steer_at, 2),
        "instruction_at": round(instruction_at, 2),
        "resume_at": round(resume_at, 2),
        "instruction": lines[3]["english"],
        "turns": turns,
        "booking": {
            "title": booking["notes"] or booking["title"],
            "title_en": TITLE_EN,
            "start_time": booking["start_time"],
            "duration_min": booking["duration_min"],
            "timezone": booking["timezone"],
            "attendee_name": booking["attendee_name"],
            "status": booking["status"],
        },
    }
    json_path = OUT_DIR / "demo.json"
    json_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")

    print(
        f"wrote {opus.relative_to(REPO_ROOT)} "
        f"({audio_seconds:.2f}s, {opus.stat().st_size / 1024:.0f} KB)"
    )
    print(f"wrote {json_path.relative_to(REPO_ROOT)} ({len(turns)} turns)")


if __name__ == "__main__":
    build()

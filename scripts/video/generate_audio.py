"""Render video/script.json to speech and write a duration manifest.

    python scripts/video/generate_audio.py

Voices:
  narration   aura-2-thalia-en    (the presenter)
  callee      aura-2-julius-de    (the receptionist the agent calls)
  instruction aura-2-arcas-en     (the operator steering the call by voice)
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tts_deepgram import synthesize  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "video" / "script.json"
AUDIO = ROOT / "video" / "audio"

VOICE = {
    "narration": "aura-2-thalia-en",
    "callee": "aura-2-julius-de",
    "instruction": "aura-2-arcas-en",
}


def duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    )
    return round(float(out.stdout.strip()), 3)


def main() -> None:
    parser = argparse.ArgumentParser(description="Render video/script.json to speech.")
    parser.add_argument(
        "--only",
        default="",
        help="comma-separated clip ids to regenerate; other manifest entries stay",
    )
    args = parser.parse_args()
    only = {part.strip() for part in args.only.split(",") if part.strip()}

    script = json.loads(SCRIPT.read_text())
    manifest: dict[str, dict] = {}
    if only:
        path = AUDIO / "manifest.json"
        if path.exists():
            manifest = json.loads(path.read_text())
    seen: set[str] = set()
    for section, items in script.items():
        voice = VOICE[section]
        for item in items:
            if only and item["id"] not in only:
                continue
            seen.add(item["id"])
            out = AUDIO / f"{item['id']}.wav"
            synthesize(item["text"], voice, out, encoding="linear16",
                       sample_rate=48000)
            manifest[item["id"]] = {
                "text": item["text"],
                "voice": voice,
                "file": str(out.relative_to(ROOT)),
                "duration": duration(out),
            }
            print(f"{item['id']:4} {manifest[item['id']]['duration']:6.2f}s  {item['text'][:60]}")
    if only and only - seen:
        raise SystemExit(f"unknown clip ids: {', '.join(sorted(only - seen))}")
    (AUDIO / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False))
    total = sum(v["duration"] for v in manifest.values())
    print(f"\n{len(manifest)} clips, {total:.1f}s of speech -> {AUDIO / 'manifest.json'}")


if __name__ == "__main__":
    main()

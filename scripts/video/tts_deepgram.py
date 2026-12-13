"""Synthesize speech with Deepgram Aura-2, using the project's DEEPGRAM_API_KEY.

Reads the key from agent/.env.local (or the environment) and never prints it.

    python scripts/video/tts_deepgram.py "Some line" -o out.wav -v aura-2-thalia-en
    python scripts/video/tts_deepgram.py --list
"""

from __future__ import annotations

import argparse
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = ROOT / "agent" / ".env.local"

# Voices worth trying for this project. Aura-2 names end in the language code.
VOICES = {
    # English narration
    "narrator-f": "aura-2-thalia-en",
    "narrator-f2": "aura-2-andromeda-en",
    "narrator-f3": "aura-2-helena-en",
    "narrator-m": "aura-2-apollo-en",
    "narrator-m2": "aura-2-arcas-en",
    # German callee (the agent itself uses aura-2-viktoria-de)
    "callee-m": "aura-2-julius-de",
    "callee-f": "aura-2-viktoria-de",
}


def load_key() -> str:
    key = os.environ.get("DEEPGRAM_API_KEY", "").strip()
    if key:
        return key
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text().splitlines():
            line = line.strip()
            if line.startswith("DEEPGRAM_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    sys.exit("DEEPGRAM_API_KEY not found in the environment or agent/.env.local")


def synthesize(text: str, voice: str, out: Path, encoding: str = "mp3",
               sample_rate: int | None = None) -> Path:
    params = {"model": voice, "encoding": encoding}
    if sample_rate:
        params["sample_rate"] = str(sample_rate)
    if encoding == "linear16":
        params["container"] = "wav"
    url = "https://api.deepgram.com/v1/speak?" + urlencode(params)
    body = ('{"text": ' + _json_string(text) + "}").encode()
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Token {load_key()}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            audio = resp.read()
    except urllib.error.HTTPError as exc:
        sys.exit(f"Deepgram TTS failed: {exc.code} {exc.read().decode(errors='replace')}")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(audio)
    return out


def _json_string(value: str) -> str:
    import json

    return json.dumps(value)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("text", nargs="?")
    ap.add_argument("-o", "--out", type=Path, default=Path("voice.mp3"))
    ap.add_argument("-v", "--voice", default="aura-2-thalia-en",
                    help=f"Deepgram voice id, or shorthand: {', '.join(VOICES)}")
    ap.add_argument("--list", action="store_true")
    args = ap.parse_args()

    if args.list:
        for name, voice in VOICES.items():
            print(f"{name:14} {voice}")
        return
    if not args.text:
        sys.exit("give some text, or --list")

    voice = VOICES.get(args.voice, args.voice)
    path = synthesize(args.text, voice, args.out)
    print(path)


if __name__ == "__main__":
    main()

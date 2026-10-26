"""Environment + language configuration.

Kept deliberately small: everything here is either an API key, a model slug,
or a per-language mapping for STT/TTS.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

# `agent/` directory, regardless of the current working directory.
AGENT_DIR = Path(__file__).resolve().parents[1]
# Repository root (`behalf/`).
ROOT = AGENT_DIR.parent

# .env.local is the file the operator fills in; .env is a conventional fallback.
load_dotenv(AGENT_DIR / ".env.local")
load_dotenv(AGENT_DIR / ".env")


def _split(value: str) -> list[str]:
    return [part.strip() for part in value.split(",") if part.strip()]


DEEPGRAM_API_KEY = os.getenv("DEEPGRAM_API_KEY", "")
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "")

OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "google/gemini-2.5-flash-lite")
OPENROUTER_FALLBACK_MODELS = _split(
    os.getenv(
        "OPENROUTER_FALLBACK_MODELS",
        "openai/gpt-4o-mini,openai/gpt-4.1-nano",
    )
)

# Route each model to the lowest-latency provider that actually supports every
# parameter we send (notably tool calling). A reasoning model or a queued free
# tier is what made the first build slow.
OPENROUTER_PROVIDER = {"sort": "latency", "require_parameters": True}

# Live transcript translation (target language -> English). Kept on a cheap,
# fast paid model: it fires once per utterance, so a free-tier daily cap would
# be exhausted quickly.
TRANSLATION_MODEL = os.getenv("BEHALF_TRANSLATION_MODEL", "openai/gpt-oss-20b")

# The backend dispatches the agent under this name (explicit dispatch).
AGENT_NAME = os.getenv("BEHALF_AGENT_NAME", "behalf")

# Shared SQLite file. Absolute, or relative to the repository root.
_db = os.getenv("BEHALF_DB", "")
DB_PATH = Path(_db) if _db else ROOT / "behalf.db"
if not DB_PATH.is_absolute():
    DB_PATH = (ROOT / DB_PATH).resolve()


@dataclass(frozen=True)
class LanguageProfile:
    """Everything needed to hear and speak one language."""

    code: str  # short code used on the wire, e.g. "de"
    name: str  # human name used in the prompt, e.g. "German"
    stt_language: str  # Deepgram STT language code
    tts_voice: str  # Deepgram Aura-2 voice slug


LANGUAGES: dict[str, LanguageProfile] = {
    "de": LanguageProfile(
        code="de",
        name="German",
        stt_language="de",
        tts_voice=os.getenv("DEEPGRAM_TTS_VOICE_DE", "aura-2-viktoria-de"),
    ),
    "en": LanguageProfile(
        code="en",
        name="English",
        stt_language="en-US",
        tts_voice=os.getenv("DEEPGRAM_TTS_VOICE_EN", "aura-2-andromeda-en"),
    ),
}
DEFAULT_LANGUAGE = "de"


def language(code: str | None) -> LanguageProfile:
    """Resolve a language code to a profile, falling back to the default."""
    return LANGUAGES.get((code or DEFAULT_LANGUAGE).lower(), LANGUAGES[DEFAULT_LANGUAGE])

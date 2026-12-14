"""Environment + language configuration.

Kept deliberately small: everything here is either an API key, a model slug,
or a per-language mapping for STT/TTS.

Two routes share this file:

  cloud       LiveKit Cloud for media + LiveKit Inference for models.
              Requires only LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET.
  selfhosted  Your own LiveKit server for media + Deepgram & OpenRouter for
              models. Requires LIVEKIT_* plus DEEPGRAM_API_KEY and
              OPENROUTER_API_KEY.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

# `agent/` directory, regardless of the current working directory.
AGENT_DIR = Path(__file__).resolve().parents[1]
# Repository root (`dragoman/`).
ROOT = AGENT_DIR.parent

# .env.local is the file the operator fills in; .env is a conventional fallback.
load_dotenv(AGENT_DIR / ".env.local")
load_dotenv(AGENT_DIR / ".env")


def _split(value: str) -> list[str]:
    return [part.strip() for part in value.split(",") if part.strip()]


PROFILES = ("cloud", "selfhosted")
PROFILE = (os.getenv("DRAGOMAN_PROFILE") or "selfhosted").strip().lower()

LIVEKIT_URL = os.getenv("LIVEKIT_URL", "").strip()
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "").strip()
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "").strip()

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
TRANSLATION_MODEL = os.getenv("DRAGOMAN_TRANSLATION_MODEL", "openai/gpt-oss-20b")

# LiveKit Inference models used by the `cloud` route. Gemini 2.5 Flash-Lite is
# retired in Inference, so the default is the current cheap non-reasoning model.
INFERENCE_STT_MODEL = os.getenv("DRAGOMAN_INFERENCE_STT_MODEL", "deepgram/nova-3")
INFERENCE_LLM_MODEL = os.getenv(
    "DRAGOMAN_INFERENCE_LLM_MODEL", "google/gemini-3.1-flash-lite"
)
INFERENCE_TTS_MODEL = os.getenv("DRAGOMAN_INFERENCE_TTS_MODEL", "deepgram/aura-2")
INFERENCE_TRANSLATION_MODEL = os.getenv(
    "DRAGOMAN_INFERENCE_TRANSLATION_MODEL", "google/gemini-3.1-flash-lite"
)

# The backend dispatches the agent under this name (explicit dispatch).
AGENT_NAME = os.getenv("DRAGOMAN_AGENT_NAME", "dragoman")

# Provider-agnostic telephony. The agent only needs the LiveKit outbound trunk
# ID; carrier address and credentials live inside that trunk. Empty means
# telephony is disabled and calls stay in local test mode.
SIP_TRUNK_ID = os.getenv("DRAGOMAN_SIP_TRUNK_ID", "").strip()
SIP_NUMBER = os.getenv("DRAGOMAN_SIP_NUMBER", "").strip()


def _int_env(name: str, default: int) -> int:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


# LiveKit caps ringing_timeout at 80 seconds. Keep a sane default that leaves
# room for carrier signalling.
SIP_RINGING_TIMEOUT_S = min(
    80, max(1, _int_env("DRAGOMAN_SIP_RINGING_TIMEOUT_S", 45))
)
# 0 disables the explicit cap.
SIP_MAX_CALL_DURATION_S = max(
    0, _int_env("DRAGOMAN_SIP_MAX_CALL_DURATION_S", 0)
)

# Shared SQLite file. Absolute, or relative to the repository root.
_db = os.getenv("DRAGOMAN_DB", "")
DB_PATH = Path(_db) if _db else ROOT / "dragoman.db"
if not DB_PATH.is_absolute():
    DB_PATH = (ROOT / DB_PATH).resolve()


def is_local_livekit(url: str | None = None) -> bool:
    """True for a LiveKit server on this machine (or no URL at all)."""
    value = (url if url is not None else LIVEKIT_URL).strip().lower()
    return value == "" or value.startswith(
        ("ws://localhost", "ws://127.0.0.1", "ws://0.0.0.0", "ws://[::1]")
    )


def validation_errors() -> list[str]:
    """Return every missing/invalid setting for the selected route."""
    errors: list[str] = []

    if PROFILE not in PROFILES:
        errors.append(
            f"DRAGOMAN_PROFILE must be one of {', '.join(PROFILES)} (got {PROFILE!r})"
        )
        return errors

    if PROFILE == "cloud":
        if not LIVEKIT_URL:
            errors.append("LIVEKIT_URL is required for the cloud route")
        elif not LIVEKIT_URL.startswith("wss://"):
            errors.append(
                "LIVEKIT_URL must start with wss:// for the cloud route "
                f"(got {LIVEKIT_URL!r})"
            )
        if not LIVEKIT_API_KEY:
            errors.append("LIVEKIT_API_KEY is required for the cloud route")
        if not LIVEKIT_API_SECRET:
            errors.append("LIVEKIT_API_SECRET is required for the cloud route")
        return errors

    # selfhosted: models are always Deepgram + OpenRouter.
    if not DEEPGRAM_API_KEY:
        errors.append(
            "DEEPGRAM_API_KEY is required for the selfhosted route "
            "(STT + TTS)"
        )
    if not OPENROUTER_API_KEY:
        errors.append("OPENROUTER_API_KEY is required for the selfhosted route (LLM)")

    # LiveKit is only optional for console mode (no server, no browser).
    if LIVEKIT_URL and not is_local_livekit():
        if not LIVEKIT_API_KEY:
            errors.append("LIVEKIT_API_KEY is required for a remote selfhosted server")
        if not LIVEKIT_API_SECRET:
            errors.append("LIVEKIT_API_SECRET is required for a remote selfhosted server")

    return errors


def validate() -> None:
    """Fail fast with one actionable message instead of a broken first call."""
    errors = validation_errors()
    if errors:
        detail = "\n".join(f"  - {error}" for error in errors)
        raise RuntimeError(
            f"Invalid Dragoman configuration for session route {PROFILE!r}:\n{detail}"
        )


@dataclass(frozen=True)
class LanguageProfile:
    """Everything needed to hear and speak one language."""

    code: str  # short code used on the wire, e.g. "de"
    name: str  # human name used in the prompt, e.g. "German"
    stt_language: str  # Deepgram STT language code
    tts_voice: str  # Deepgram Aura-2 voice slug
    tts_language: str  # language code Inference needs alongside the voice


LANGUAGES: dict[str, LanguageProfile] = {
    "de": LanguageProfile(
        code="de",
        name="German",
        stt_language="de",
        tts_voice=os.getenv("DEEPGRAM_TTS_VOICE_DE", "aura-2-viktoria-de"),
        tts_language="de",
    ),
    "en": LanguageProfile(
        code="en",
        name="English",
        stt_language="en-US",
        tts_voice=os.getenv("DEEPGRAM_TTS_VOICE_EN", "aura-2-andromeda-en"),
        tts_language="en-US",
    ),
}
DEFAULT_LANGUAGE = "de"


def language(code: str | None, default: str = DEFAULT_LANGUAGE) -> LanguageProfile:
    """Resolve a language code to a profile, falling back to `default`."""
    return LANGUAGES.get((code or default).lower(), LANGUAGES[default])

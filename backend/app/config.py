"""Backend configuration.

Shares the LiveKit route + credentials and SQLite file with the agent.
The backend itself does not use model credentials, so it only validates the
LiveKit side; the agent validates the full route.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT = BACKEND_DIR.parent

# Load the agent's env file (single source of truth for keys), then a local one.
load_dotenv(ROOT / "agent" / ".env.local")
load_dotenv(BACKEND_DIR / ".env.local")
load_dotenv(BACKEND_DIR / ".env")

PROFILES = ("cloud", "selfhosted")
PROFILE = (os.getenv("DRAGOMAN_PROFILE") or "selfhosted").strip().lower()

LIVEKIT_URL = os.getenv("LIVEKIT_URL", "").strip()
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "").strip()
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "").strip()

AGENT_NAME = os.getenv("DRAGOMAN_AGENT_NAME", "dragoman")

# How the callee joins the room. `local` means the operator's own mic is the
# callee (role-play); `telephony` means a real phone participant joins as a
# LiveKit SIP participant.
CALLEE_MODES = ("local", "telephony")
CALLEE_MODE = (os.getenv("DRAGOMAN_CALLEE_MODE") or "local").strip().lower()

# Provider-agnostic telephony. The app only knows the LiveKit outbound trunk
# ID; the carrier address, credentials and caller ID live in that trunk. An
# empty ID keeps every call in local test mode, so the app still runs without
# any carrier account.
SIP_TRUNK_ID = os.getenv("DRAGOMAN_SIP_TRUNK_ID", "").strip()
SIP_NUMBER = os.getenv("DRAGOMAN_SIP_NUMBER", "").strip()
TELEPHONY_IMPLEMENTED = bool(SIP_TRUNK_ID)

# Outbound caller ID shown in the dashboard. The signalling caller ID is the
# trunk's number; this is display-only and may be overridden explicitly.
CALLER_ID = os.getenv("DRAGOMAN_CALLER_ID", "").strip() or SIP_NUMBER

_db = os.getenv("DRAGOMAN_DB", "")
DB_PATH = Path(_db) if _db else ROOT / "dragoman.db"
if not DB_PATH.is_absolute():
    DB_PATH = (ROOT / DB_PATH).resolve()

# How long saved calls and their transcripts are kept. 0 disables expiry.
_raw_retention = (os.getenv("DRAGOMAN_CALL_RETENTION_DAYS") or "").strip()
try:
    _retention = int(_raw_retention) if _raw_retention else 7
except ValueError:
    _retention = 7
CALL_RETENTION_DAYS = max(0, _retention)

# Where the Vite dev server runs.
CORS_ORIGINS = os.getenv(
    "DRAGOMAN_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
).split(",")


def validation_errors() -> list[str]:
    errors: list[str] = []

    if PROFILE not in PROFILES:
        errors.append(
            f"DRAGOMAN_PROFILE must be one of {', '.join(PROFILES)} (got {PROFILE!r})"
        )
        return errors

    if CALLEE_MODE not in CALLEE_MODES:
        errors.append(
            "DRAGOMAN_CALLEE_MODE must be one of "
            f"{', '.join(CALLEE_MODES)} (got {CALLEE_MODE!r})"
        )

    if not LIVEKIT_URL:
        errors.append("LIVEKIT_URL is required")
    elif PROFILE == "cloud" and not LIVEKIT_URL.startswith("wss://"):
        errors.append(
            "LIVEKIT_URL must start with wss:// for the cloud route "
            f"(got {LIVEKIT_URL!r})"
        )
    if not LIVEKIT_API_KEY:
        errors.append("LIVEKIT_API_KEY is required")
    if not LIVEKIT_API_SECRET:
        errors.append("LIVEKIT_API_SECRET is required")

    return errors


def validate() -> None:
    errors = validation_errors()
    if errors:
        detail = "\n".join(f"  - {error}" for error in errors)
        raise RuntimeError(
            f"Invalid Dragoman configuration for session route {PROFILE!r}:\n{detail}"
        )

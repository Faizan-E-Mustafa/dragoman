"""Backend configuration.

Shares the LiveKit credentials and SQLite file with the agent.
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

LIVEKIT_URL = os.getenv("LIVEKIT_URL", "ws://localhost:7880")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "devkey")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "secret")
AGENT_NAME = os.getenv("BEHALF_AGENT_NAME", "behalf")

_db = os.getenv("BEHALF_DB", "")
DB_PATH = Path(_db) if _db else ROOT / "behalf.db"
if not DB_PATH.is_absolute():
    DB_PATH = (ROOT / DB_PATH).resolve()

# Where the Vite dev server runs.
CORS_ORIGINS = os.getenv(
    "BEHALF_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
).split(",")

"""Model wiring for the two Behalf routes.

  cloud       STT/LLM/TTS through LiveKit Inference (auth = LiveKit Cloud keys).
  selfhosted  Deepgram + OpenRouter plugins (auth = their own provider keys).
"""

from __future__ import annotations

from dataclasses import dataclass

from livekit.agents import inference, llm, stt, tts
from livekit.plugins import deepgram, openai

from . import config
from .config import LanguageProfile


@dataclass(frozen=True)
class Models:
    stt: stt.STT
    llm: llm.LLM
    tts: tts.TTS


def build_models(
    target: LanguageProfile, profile: str | None = None
) -> Models:
    """Build the speech + language stack for one route."""
    route = (profile or config.PROFILE).strip().lower()

    if route == "cloud":
        return Models(
            stt=inference.STT(
                model=config.INFERENCE_STT_MODEL,
                language=target.stt_language,
                api_key=config.LIVEKIT_API_KEY,
                api_secret=config.LIVEKIT_API_SECRET,
            ),
            llm=inference.LLM(
                model=config.INFERENCE_LLM_MODEL,
                api_key=config.LIVEKIT_API_KEY,
                api_secret=config.LIVEKIT_API_SECRET,
            ),
            tts=inference.TTS(
                model=config.INFERENCE_TTS_MODEL,
                voice=target.tts_voice,
                language=target.tts_language,
                api_key=config.LIVEKIT_API_KEY,
                api_secret=config.LIVEKIT_API_SECRET,
            ),
        )

    if route == "selfhosted":
        return Models(
            stt=deepgram.STT(
                model="nova-3",
                language=target.stt_language,
            ),
            llm=openai.LLM.with_openrouter(
                model=config.OPENROUTER_MODEL,
                fallback_models=config.OPENROUTER_FALLBACK_MODELS,
                provider=config.OPENROUTER_PROVIDER,
                api_key=config.OPENROUTER_API_KEY,
            ),
            tts=deepgram.TTS(model=target.tts_voice),
        )

    raise ValueError(
        f"unknown BEHALF_PROFILE {route!r}; expected one of {config.PROFILES}"
    )

"""Live translation for the operator's English transcript.

The callee hears the agent's native target-language speech — this module never
touches the audio path. It only produces an English rendering of each utterance
for the operator's screen. Failures are non-fatal: a dropped translation must
never break a live call.

Nothing here is persisted. Translations exist only inside the live session.

Both routes expose the same `Translator` protocol:

  cloud       LiveKit Inference (no OpenRouter key needed).
  selfhosted  OpenRouter, using the same provider configuration as the agent.
"""

from __future__ import annotations

import logging
from typing import Protocol

from livekit.agents import inference, llm
from openai import AsyncOpenAI

from . import config

logger = logging.getLogger("dragoman.translation")

_SYSTEM = (
    "You are a real-time telephone interpreter. Translate the user's message "
    "from {source} into {target}. Output ONLY the translation: no quotes, no "
    "preamble, no commentary, no notes. Keep the tone and register natural for "
    "a phone call. If the message is already in {target}, return it unchanged. "
    "A farewell is translated as a farewell; never add that the call or "
    "conversation has ended."
)


class Translator(Protocol):
    async def to_english(self, text: str, source_language: str) -> str: ...


def _system_prompt(source_language: str) -> str:
    return _SYSTEM.format(source=source_language, target="English")


class OpenRouterTranslator:
    """Selfhosted route: direct OpenRouter chat completions."""

    def __init__(self, api_key: str, model: str) -> None:
        self._client = AsyncOpenAI(
            api_key=api_key,
            base_url="https://openrouter.ai/api/v1",
            timeout=10.0,
            max_retries=1,
        )
        self._model = model

    async def to_english(self, text: str, source_language: str) -> str:
        text = (text or "").strip()
        if not text:
            return ""
        try:
            resp = await self._client.chat.completions.create(
                model=self._model,
                temperature=0,
                messages=[
                    {"role": "system", "content": _system_prompt(source_language)},
                    {"role": "user", "content": text},
                ],
            )
            return (resp.choices[0].message.content or "").strip()
        except Exception as exc:  # noqa: BLE001 - never break the call
            logger.warning("translation failed: %s", exc)
            return ""


class InferenceTranslator:
    """Cloud route: translation through LiveKit Inference."""

    def __init__(
        self,
        model: str,
        api_key: str | None = None,
        api_secret: str | None = None,
    ) -> None:
        self._model = inference.LLM(
            model=model,
            api_key=api_key,
            api_secret=api_secret,
        )

    async def to_english(self, text: str, source_language: str) -> str:
        text = (text or "").strip()
        if not text:
            return ""

        chat_ctx = llm.ChatContext()
        chat_ctx.add_message(role="system", content=_system_prompt(source_language))
        chat_ctx.add_message(role="user", content=text)

        try:
            stream = self._model.chat(chat_ctx=chat_ctx)
            parts: list[str] = []
            async for chunk in stream:
                delta = chunk.delta
                if delta and delta.content:
                    parts.append(delta.content)
            return "".join(parts).strip()
        except Exception as exc:  # noqa: BLE001 - never break the call
            logger.warning("translation failed: %s", exc)
            return ""


def build_translator(
    profile: str | None = None, inference_model: str | None = None
) -> Translator:
    route = (profile or config.PROFILE).strip().lower()
    if route == "cloud":
        return InferenceTranslator(
            inference_model or config.INFERENCE_TRANSLATION_MODEL,
            api_key=config.LIVEKIT_API_KEY,
            api_secret=config.LIVEKIT_API_SECRET,
        )
    if route == "selfhosted":
        return OpenRouterTranslator(config.OPENROUTER_API_KEY, config.TRANSLATION_MODEL)
    raise ValueError(
        f"unknown DRAGOMAN_PROFILE {route!r}; expected one of {config.PROFILES}"
    )

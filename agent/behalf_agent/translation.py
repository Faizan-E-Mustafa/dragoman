"""Live translation for the operator's English transcript.

The callee hears the agent's native target-language speech — this module never
touches the audio path. It only produces an English rendering of each utterance
for the operator's screen. Failures are non-fatal: a dropped translation must
never break a live call.

Nothing here is persisted. Translations exist only inside the live session.
"""

from __future__ import annotations

import logging

from openai import AsyncOpenAI

logger = logging.getLogger("behalf.translation")

_SYSTEM = (
    "You are a real-time telephone interpreter. Translate the user's message "
    "from {source} into {target}. Output ONLY the translation: no quotes, no "
    "preamble, no commentary, no notes. Keep the tone and register natural for "
    "a phone call. If the message is already in {target}, return it unchanged."
)


class Translator:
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
                    {
                        "role": "system",
                        "content": _SYSTEM.format(source=source_language, target="English"),
                    },
                    {"role": "user", "content": text},
                ],
            )
            return (resp.choices[0].message.content or "").strip()
        except Exception as exc:  # noqa: BLE001 - never break the call
            logger.warning("translation failed: %s", exc)
            return ""

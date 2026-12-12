"""Route selection + validation, without any network calls."""

from __future__ import annotations

import pytest

from dragoman_agent import config
from dragoman_agent.providers import build_models
from dragoman_agent.translation import (
    InferenceTranslator,
    OpenRouterTranslator,
    build_translator,
)


@pytest.fixture
def cloud_keys(monkeypatch):
    monkeypatch.setattr(config, "PROFILE", "cloud")
    monkeypatch.setattr(config, "LIVEKIT_URL", "wss://demo.livekit.cloud")
    monkeypatch.setattr(config, "LIVEKIT_API_KEY", "k" * 32)
    monkeypatch.setattr(config, "LIVEKIT_API_SECRET", "s" * 32)


@pytest.fixture
def selfhosted_keys(monkeypatch):
    monkeypatch.setattr(config, "PROFILE", "selfhosted")
    monkeypatch.setattr(config, "DEEPGRAM_API_KEY", "dg")
    monkeypatch.setattr(config, "OPENROUTER_API_KEY", "or")


def test_local_url_detection():
    assert config.is_local_livekit("")
    assert config.is_local_livekit("ws://localhost:7880")
    assert config.is_local_livekit("ws://127.0.0.1:7880")
    assert not config.is_local_livekit("wss://demo.livekit.cloud")


def test_cloud_route_valid(cloud_keys):
    assert config.validation_errors() == []


def test_cloud_route_requires_wss(cloud_keys, monkeypatch):
    monkeypatch.setattr(config, "LIVEKIT_URL", "ws://localhost:7880")
    errors = config.validation_errors()
    assert any("wss://" in error for error in errors)


def test_cloud_route_requires_livekit_credentials(cloud_keys, monkeypatch):
    monkeypatch.setattr(config, "LIVEKIT_API_KEY", "")
    errors = config.validation_errors()
    assert any("LIVEKIT_API_KEY" in error for error in errors)


def test_selfhosted_requires_provider_keys(selfhosted_keys, monkeypatch):
    monkeypatch.setattr(config, "DEEPGRAM_API_KEY", "")
    errors = config.validation_errors()
    assert any("DEEPGRAM_API_KEY" in error for error in errors)


def test_selfhosted_local_console_does_not_require_livekit(
    selfhosted_keys, monkeypatch
):
    monkeypatch.setattr(config, "LIVEKIT_URL", "")
    assert config.validation_errors() == []


def test_selfhosted_remote_requires_livekit_credentials(
    selfhosted_keys, monkeypatch
):
    monkeypatch.setattr(config, "LIVEKIT_URL", "wss://livekit.example.com")
    monkeypatch.setattr(config, "LIVEKIT_API_KEY", "")
    errors = config.validation_errors()
    assert any("remote selfhosted" in error for error in errors)


def test_build_models_cloud(cloud_keys, monkeypatch):
    monkeypatch.setenv("LIVEKIT_API_KEY", config.LIVEKIT_API_KEY)
    monkeypatch.setenv("LIVEKIT_API_SECRET", config.LIVEKIT_API_SECRET)

    models = build_models(config.language("de"), profile="cloud")
    assert type(models.stt).__name__ == "STT"
    assert type(models.llm).__name__ == "LLM"
    assert type(models.tts).__name__ == "TTS"

    # Inference rejects a German voice without a matching language code, and
    # reports it as a misleading AUTHENTICATION_ERROR.
    assert models.tts._opts.language == "de"
    assert models.tts._opts.voice == config.language("de").tts_voice


def test_build_models_selfhosted(selfhosted_keys, monkeypatch):
    monkeypatch.setenv("DEEPGRAM_API_KEY", config.DEEPGRAM_API_KEY)

    models = build_models(config.language("de"), profile="selfhosted")
    assert type(models.stt).__name__ == "STT"
    assert type(models.llm).__name__ == "LLM"
    assert type(models.tts).__name__ == "TTS"


def test_unknown_profile_rejected():
    with pytest.raises(ValueError):
        build_models(config.language("de"), profile="nope")


def test_translator_factory(cloud_keys):
    assert isinstance(build_translator(profile="cloud"), InferenceTranslator)


def test_translator_factory_selfhosted(selfhosted_keys):
    assert isinstance(
        build_translator(profile="selfhosted"), OpenRouterTranslator
    )

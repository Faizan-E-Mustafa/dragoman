"""The spoken prompt discloses the AI without naming the product.

The brand belongs in the UI and the repo, never in what the callee hears. The
agent has no name to say, and these assertions keep a prompt edit from giving it
one. "on behalf of" is normal English and stays; "You are Behalf" or "You are
Dragoman" is a name and must not come back.
"""

from dragoman_agent.brief import (
    CallConfig,
    build_greeting_instructions,
    build_instructions,
)


def _cfg() -> CallConfig:
    return CallConfig(
        brief="Book a dental cleaning next week, preferably in the morning.",
        caller_name="Mustafa",
        target_language="de",
        operator_language="en",
        company="Zahnarztpraxis",
    )


def test_instructions_disclose_ai_without_a_brand_name():
    text = build_instructions(_cfg())
    lowered = text.lower()

    assert "AI assistant" in text
    assert "on behalf of Mustafa" in text
    assert "you are behalf" not in lowered
    assert "you are dragoman" not in lowered
    assert "dragoman" not in lowered


def test_greeting_discloses_ai_without_a_brand_name():
    text = build_greeting_instructions(_cfg())
    lowered = text.lower()

    assert "AI assistant" in text
    assert "you are behalf" not in lowered
    assert "you are dragoman" not in lowered
    assert "dragoman" not in lowered

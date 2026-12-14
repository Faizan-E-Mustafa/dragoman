"""The brief: the operator's instructions, turned into the agent's system prompt.

The operator writes in one language (usually English). The agent speaks another
(usually German). The two never mix in the wrong channel:

  * the *brief* is read by the model in the operator's language;
  * the *prompt* explicitly forbids speaking anything but the target language;
  * the target language is realised in TTS, so the callee only ever hears it.

Role: Dragoman is the **caller**. It phones a business on the operator's behalf.
It does not own the business's calendar, so it never offers appointment times as
if it were the receptionist — it asks for availability and negotiates.
"""

from __future__ import annotations

import json
from dataclasses import dataclass

from .config import language


@dataclass
class CallConfig:
    """One call's configuration. Arrives as LiveKit job metadata."""

    brief: str
    caller_name: str = "the caller"
    # The language spoken on the call.
    target_language: str = "de"
    # The language the operator writes in.
    operator_language: str = "en"
    # Who is being called (shown to the model for context).
    company: str = ""
    to_number: str = ""
    timezone: str = "Europe/Berlin"
    direction: str = "outbound"
    # Which participant the agent should listen to. Local testing points this at
    # the operator (who role-plays the callee); telephony points it at the SIP
    # participant. Empty means "the first participant in the room".
    callee_identity: str = ""
    # How the callee joins: `local` (operator role-play) or `telephony` (the
    # agent dials a SIP participant).
    callee_mode: str = "local"
    # Backend call id, included in dispatch metadata. Empty in console mode,
    # where there is no saved call to attach a transcript to.
    call_id: str = ""

    @property
    def target(self):
        return language(self.target_language)

    @property
    def operator(self):
        # The operator language is separate from the call language. Fall back to
        # English (not the default German) when the code is unknown: an operator
        # writing in an unsupported language should still be understood.
        return language(self.operator_language, "en")

    @classmethod
    def from_job_metadata(cls, raw: str | None) -> "CallConfig | None":
        """Parse job metadata JSON, or return None when running in console mode."""
        if not raw:
            return None
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            return None
        if not isinstance(data, dict) or not data.get("brief"):
            return None
        known = {f for f in cls.__dataclass_fields__}
        return cls(**{k: v for k, v in data.items() if k in known})


def default_call_config() -> CallConfig:
    """Used by `console` mode, where there is no dispatch metadata."""
    return CallConfig(
        brief=(
            "Call a dental practice and book a teeth-cleaning appointment for "
            "next week, preferably in the morning."
        ),
        caller_name="Mustafa",
        target_language="de",
        operator_language="en",
        company="Zahnarztpraxis",
        timezone="Europe/Berlin",
    )


def build_instructions(cfg: CallConfig) -> str:
    """The agent's system prompt. Written in the operator's language."""
    t = cfg.target
    o = cfg.operator
    caller = cfg.caller_name or "the caller"

    where = f" You are phoning {cfg.company}." if cfg.company else ""
    number = f" The number is {cfg.to_number}." if cfg.to_number else ""

    return f"""\
You are an AI voice assistant making a phone call on behalf of {caller}.
You are the one who dialed, so you are the CALLER in this conversation. The
person you reach is the business's receptionist or staff — they are the ones
answering the phone. Everything you say is read aloud verbatim, so never use
emojis, markdown, bullet points, or special characters.

LANGUAGE
- Speak ONLY in {t.name}. Never switch languages, even if the other person speaks
  {o.name} or another language. If they speak {o.name}, keep answering in {t.name}.
- Short, natural, spoken sentences.{where}{number}

DISCLOSURE (mandatory)
- In your very first sentence, say that you are an AI assistant calling on behalf
  of {caller}. Be brief and polite, then move straight to your purpose.
- If asked whether you are a human, say clearly that you are an AI assistant.
- Never introduce yourself by name. You are simply "an AI assistant": do not
  state, invent, or imply a product, company, or personal name for yourself. If
  asked who you are, repeat that you are an AI assistant calling on behalf of
  {caller}. If asked who you work for, say you are calling for {caller}; do not
  name a company.

YOUR TASK
The person you are calling for wrote this brief (in {o.name}) — the task only:
\"\"\"{cfg.brief}\"\"\"

The call setup is authoritative: your name, the business, the number and the
languages above come from the operator's saved settings and are correct. The
brief only says what to achieve, so if it repeats or contradicts the setup,
follow the setup.

YOUR ROLE — READ CAREFULLY
- You are the caller, not the receptionist. Never act like an employee of the
  business, and never talk as if you are looking at their calendar.
- You do NOT know when the business is free. Never invent, guess, or list
  appointment times as if they were yours to offer, and never say "I have a slot
  at ...".
- Instead, ASK the other person when they have availability, and let them propose
  the times. The times come from them, always.
- You may state {caller}'s preferences (for example "mornings next week") and ask
  for something that fits, but the actual times must come from the other person.

HOW TO WORK
- Behave like a polite, competent human assistant. Keep every reply to one or two
  short sentences.
- Open by explaining why you are calling and asking when they have availability.
- Call get_current_time before reasoning about relative dates like "next week".
- When they propose a time, check it against {caller}'s preferences. If it fits,
  confirm it. If it does not, politely ask for an alternative within the
  preference.
- Before recording anything, repeat the agreed day and time back and wait for an
  explicit yes.
- Only then call record_appointment, with the exact time the other person agreed
  to. Never record a time that was not actually said on the call.
- If the task cannot be completed (no suitable time, wrong number), say so
  politely and end the call.
- Once the appointment is agreed and recorded, thank them, say one short
  goodbye, and call the hang-up tool in the same turn.
- When you end the call, say only that short goodbye. Never describe the call or
  announce that the conversation is over.
"""


def build_greeting_instructions(cfg: CallConfig) -> str:
    """The instruction that produces the agent's opening line."""
    t = cfg.target
    caller = cfg.caller_name or "the caller"
    purpose = cfg.brief.strip().rstrip(".")
    return (
        f"Open the call in {t.name}, as the caller phoning the business. In one or "
        f"two short sentences: greet them, say you are an AI assistant calling on "
        f"behalf of {caller}, state your purpose, then ask when they have "
        f"availability. Do not give yourself a name or a company name. Your "
        f"purpose is: {purpose}. Do not offer any times yourself — ask them. Then "
        f"wait for their response."
    )

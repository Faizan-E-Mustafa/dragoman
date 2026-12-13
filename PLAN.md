# Dragoman — Plan

An AI voice agent that places a phone call on your behalf **in a different language than you write in**.
You brief it in English; it holds the whole conversation in German (and vice versa), negotiates, and books the appointment.

Status: **Phase 0 + Phase 1 implemented** (console mode + local browser dashboard). Telephony (Phase 2) is deliberately deferred. See "Implementation notes (as built)" at the end for the small deviations from this plan.

---

## 1. Goal

Write instructions in English → the agent calls a German-speaking business, talks in German, books an appointment, and reports back.

Concretely:

- Input: a free-text **brief** in English (`Call Dr. Müller's practice, book a dental cleaning next week, mornings only, name is Mustafa`).
- The agent is the **caller**. It phones the business; the business's receptionist (a real person, or the human role-playing one) is the callee.
- The agent runs the call **entirely in German** — it does not translate live, the model just speaks German natively.
- It announces up front that it is an AI calling on your behalf.
- It **asks when they have availability**; the other party proposes the times. The agent checks those against the caller's preferences, confirms one, and records it.
- Later: you watch an English translation of the call live and can type corrections that the agent says in German.

Direction is per-call config: English brief → German call, or German brief → English call.

## 2. Non-goals (for now)

- Real telephony (no PSTN dialing yet)
- Live interpreter mode (you speaking on the call yourself)
- Third-party calendars (Cal.com / Google Calendar)
- Multi-user accounts, auth, billing
- Recording or storing conversations

## 3. Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Voice framework | LiveKit Agents (Python) | Handles realtime audio, turn detection, interruptions, SIP later, text streams for the operator UI |
| Interaction model | Autonomous, brief-driven, dials immediately | Simplest useful product; oversight via typed instructions |
| Language approach | Multilingual LLM speaks German natively | No translation layer for speech → no added latency, no double cost |
| Transport | **LiveKit server, self-hosted locally** | Free, open source; no cloud account needed for testing |
| LLM | **OpenRouter** | Official LiveKit plugin; one key, 400+ models, provider routing. A **fast, non-reasoning paid model** (`google/gemini-2.5-flash-lite`) with cheap fallbacks — a free reasoning model added seconds to every turn |
| STT | **Deepgram Nova-3** (streaming, German) | Streaming partials required for realtime; German supported; $200 signup credit |
| TTS | **Deepgram Aura-2** (German) | German supported; shares the same Deepgram key and credit as STT |
| Booking backend | **Local calendar store + dashboard** | The caller's own record of what was agreed; zero cost, zero setup. The agent does **not** hold the business's availability |
| Compliance | Announce AI; **no audio recording**; transcripts persisted with a configurable TTL (default 7 days) | Sidesteps German recording-consent law; the transcript TTL bounds retention |
| Operator oversight (Phase 1) | Live English transcript + typed text injection | Matches "watch and correct", not "take over" |

### Why OpenRouter is LLM-only (verified)

OpenRouter **does** expose Deepgram — `deepgram/nova-3` is listed as an STT model and is served by Deepgram's own endpoints (provider tag `deepgram`). So "you can't reach Deepgram through OpenRouter" is **false**. The real constraint is **streaming vs batch**:

- OpenRouter's transcription endpoint (`POST /api/v1/audio/transcriptions`) is request/response only. You send a whole clip — base64 JSON, an ≤25 MB multipart file, or a `source_url` — and receive a single JSON object back.
- There is **no `stream` parameter** (`supported_parameters: []`), no websocket, and no realtime/streaming STT endpoint anywhere in OpenRouter's API.
- Upstream providers time out after **60 s per request**, so the endpoint is designed for clips, not continuous calls.
- A realtime voice agent needs **streaming partial transcripts** with low latency so turn detection can fire. That is Deepgram's WebSocket API, which LiveKit's `deepgram.STT` plugin speaks directly.
- LiveKit ships an OpenRouter **LLM** plugin only (`openai.LLM.with_openrouter`); there is no OpenRouter STT or TTS plugin.

Additional reason to go direct: the **$200 Deepgram credit only applies on Deepgram's own account**. Routing through OpenRouter bills OpenRouter credits instead (Deepgram via OpenRouter is token-priced at ~$0.0000717/unit), so using OpenRouter for STT would forfeit the free allowance.

Conclusion: OpenRouter is the LLM gateway. Speech in/out goes straight to Deepgram's streaming APIs. This is a batch-vs-streaming design constraint, not a limitation of Deepgram.

### Why a cheap paid model is used, not the free tier

Free OpenRouter models are queued on a shared capacity pool and the strong ones
are reasoning models — measured at 68–214 reasoning tokens and ~3–4 s to first
token. For a voice agent that is fatal: every turn is dead air. A low-latency
non-reasoning model (~$0.05/M in, ~$0.20/M out) cuts time-to-first-token to
~0.8 s for a fraction of a cent per call, so the free tier is not worth the
latency. Debug and develop in **`console` mode** (no server, no phone) and
in-browser WebRTC; there is still no PSTN cost until Phase 2.

## 4. Architecture

```
Phase 0 (console mode):        mic ──► agent worker (State) ──► speakers
                                      STT → LLM → TTS + booking tools

Phase 1 (browser):             ┌──────────────┐
                               │ React         │  WebRTC room
                               │ dashboard     │◄──────────────┐
                               └──────┬───────┘               │
                                      │ REST                  │
                               ┌──────▼───────┐        ┌──────▼────────┐
                               │ FastAPI      │◄──────►│ LiveKit server │
                               │ - calls      │  API   │ (self-hosted)  │
                               │ - tokens     │        └──────┬─────────┘
                               │ - calendar   │               │ room join
                               └──────────────┘        ┌──────▼─────────┐
                                                       │ Agent worker   │
                                                       │ (German call)  │
                                                       └────────────────┘

Phase 2 (deferred):            LiveKit SIP ◄──► Telnyx trunk ◄──► +49 number ◄──► PSTN
```

## 5. Language design (the core mechanic)

There are two languages in the system and they never get mixed in the wrong channel.

| Channel | Language | Mechanism |
|---|---|---|
| Your brief → agent's task | English | system prompt |
| Agent → callee | German | German TTS voice (Aura-2) |
| Callee speech → agent | German | Deepgram Nova-3 streaming |
| Callee speech → your screen | German → English | final STT segments translated by the LLM, published on a custom text-stream topic (Phase 1) |
| Your typed instruction → callee | English → German | sent on a dedicated `operator.control` topic, agent speaks it in German (Phase 1) |

Rules that matter:

- **The agent speaks German only.** The brief is in English; the instruction to the model is explicit about the output language.
- **The first utterance in German discloses the AI.** e.g. *"Guten Tag, ich bin ein KI-Assistent und rufe im Auftrag von … an."*
- **No audio recording. Transcripts are persisted server-side** with a
  configurable TTL (`DRAGOMAN_CALL_RETENTION_DAYS`, default 7 days; `0` keeps
  them indefinitely). The live transcript stream is unchanged.
- **Operator commands must NOT use `lk.chat`.** On a phone call `lk.chat` is wired to the callee, so operator text there would be treated as the callee's words and corrupt the conversation history. Use a dedicated topic handled separately.

### Command grammar (Phase 1)

| Input | Effect |
|---|---|
| `<text>` | Say it to the callee in German (queued behind any agent speech) |
| `/note <text>` | Add context silently, don't speak |
| `/end` | Hang up |

## 6. Stack

| Layer | Choice | Config |
|---|---|---|
| Transport | LiveKit server (self-hosted) | `livekit-server --dev`, `infra/livekit.yaml` |
| Agent worker | `livekit-agents` (Python ≥3.10) | `AgentServer` + `@server.rtc_session` |
| STT | Deepgram Nova-3 | `livekit-plugins-deepgram`, `deepgram.STT` |
| TTS | Deepgram Aura-2 (German) | `livekit-plugins-deepgram`, `deepgram.TTS` |
| LLM | OpenRouter | `openai.LLM.with_openrouter(model="google/gemini-2.5-flash-lite", fallback_models=[...], provider={"sort": "latency", "require_parameters": True})` |
| VAD | Silero | `livekit-plugins-silero` |
| Turn detection | LiveKit multilingual turn model | `livekit-plugins-turn-detector` |
| Backend | FastAPI (Phase 1) | REST + LiveKit JWT minting |
| Frontend | React + Vite + TypeScript (Phase 1) | `@livekit/components-react` |
| Store | SQLite dev → Postgres later | bookings + call records |

Notes:
- Deepgram covers STT **and** TTS under one key and one $200 credit. The credit has **no expiry** but is one-time and non-renewing.
- Deepgram bills per minute of audio **streamed, including silence** — scope the stream to the session and make sure calls end.
- The LLM is pinned to a **fast, non-reasoning paid model** (`google/gemini-2.5-flash-lite`), with `provider={"sort": "latency", "require_parameters": True}` so OpenRouter routes to the lowest-latency provider that supports tool calling, and two cheap fallbacks. Override with `OPENROUTER_MODEL` / `OPENROUTER_FALLBACK_MODELS`.

## 7. Repository layout

```
dragoman/
├─ PLAN.md
├─ README.md
├─ agent/                        # LiveKit Agents worker (Python)
│  ├─ pyproject.toml
│  ├─ .env.local
│  └─ dragoman_agent/
│     ├─ agent.py                # DragomanAgent: German conversation + AI disclosure
│     ├─ brief.py                # English brief → German-only system prompt
│     ├─ tools.py                # get_current_time, record_appointment, hangup
│     ├─ calendar.py             # caller's record of agreed appointments
│     ├─ translation.py          # DE→EN transcript for operator      (Phase 1)
│     └─ control.py              # operator.control text-stream handler (Phase 1)
├─ backend/                      # FastAPI                            (Phase 1)
│  ├─ pyproject.toml
│  └─ app/
│     ├─ main.py
│     ├─ calls.py
│     ├─ calendar.py
│     ├─ tokens.py
│     └─ models.py
├─ frontend/                     # React + Vite + TS                (Phase 1)
│  └─ src/
│     ├─ NewCall.tsx
│     ├─ LiveCall.tsx
│     ├─ History.tsx
│     ├─ Appointments.tsx
│     ├─ Settings.tsx
│     └─ lib/livekit.ts
└─ infra/
   └─ livekit.yaml
```

## 8. Phase 0 — console mode

**Deliverable:** the full voice pipeline running in the terminal, no server, no phone.

Build:

1. `agent/pyproject.toml` — `livekit-agents[silero,turn-detector,deepgram,openai]`, `python-dotenv`.
2. `agent/.env.local` — Deepgram + OpenRouter keys.
3. `brief.py` — takes `{ brief, caller_name, caller_number, target_language, operator_language }`, returns the system prompt. Enforces: speak `target_language` only; open by disclosing AI; **act as the caller, never as the receptionist**; never invent or offer appointment times; ask for availability, confirm the agreed time, then record it.
4. `calendar.py` — `record_appointment(start_time, name, phone, notes)` writes what the other party offered and the caller agreed to. There is no availability list: the agent does not own the business's diary. SQLite-backed.
5. `tools.py` — `get_current_time` and `record_appointment`, plus the hang-up tool.
6. `agent.py` — `DragomanAgent`; `AgentSession(stt=…, llm=…, tts=…, vad=…)`; `AgentServer` + `@server.rtc_session`.

Run:

```bash
cd agent
python -m dragoman_agent.agent console
```

**Acceptance criteria:**
- Agent speaks German end to end, with a German TTS voice.
- First line discloses it is an AI calling on your behalf.
- The agent **asks when the other party is free** and never offers times itself.
- After a time is agreed and confirmed, `record_appointment` is called and a valid row lands in SQLite.
- You can role-play the German receptionist, propose a time, and complete the booking.

## 9. Phase 1 — local server + dashboard

**Deliverable:** browser-based operator experience, still no phone.

Build:

1. `infra/livekit.yaml` — local LiveKit server config; run with `livekit-server --dev`.
2. `backend/` — call records CRUD, calendar API, LiveKit JWT minting for the operator, agent dispatch on demand.
3. `agent/translation.py` — intercept final STT segments, translate DE→EN, publish to a custom topic (e.g. `operator.transcript.en`). Original German stays available on `lk.transcription`.
4. `agent/control.py` — register a handler on `operator.control`; parse the command grammar; bare text routes through `generate_reply(instructions=…)` so the agent speaks it in German; never touches `lk.chat`.
5. `frontend/` — new-call form (number, direction, brief, your details), live-call view (English transcript + inject box + end-call), appointments list, availability settings. Operator joins the room as a muted participant.

**Acceptance criteria:**
- Start a call from the dashboard; agent joins the room.
- English transcript appears live while the agent speaks German.
- A typed instruction (e.g. `ask for a morning slot`) is spoken in German by the agent.
- Booking is visible in the appointments UI.

## 10. Phase 2 — telephony (deferred)

Bolt-on only; the call flow and data model above do not change.

The dashboard is **already shaped for telephony**: New call asks for the practice
number and shows the calling line, and the Live view labels every call as
*Local test* or *Telephony*. Only the trunk is missing. A single backend flag
(`TELEPHONY_IMPLEMENTED`, currently `False`) drives the "not connected" notices
and makes the practice number required once it is `True`. The same flag forces
`callee_mode="local"` even if `DRAGOMAN_CALLEE_MODE=telephony` is set, so the
switch cannot put the agent on a call with no callee.

Two numbers are deliberately kept out of the saved profile:

- **Outbound caller ID** — the number the business sees. It belongs to the
  telephony trunk, not the operator.
- **Personal callback number** — not collected at all. The booking record leaves
  `attendee_phone` empty until the trunk can supply the caller ID.

- Telnyx account → outbound SIP trunk + German (+49) number.
- German number requires **identity/address verification (KYC)** — allow a few days.
- `CreateSIPParticipant` with the trunk + `wait_until_answered=True`; wait for the callee to join before starting the session; let the callee speak first.
- Handle outcomes: no answer, busy, rejected, voicemail (answering-machine detection), mid-call disconnects.
- LiveKit Phone Numbers cannot sell German numbers — a third-party trunk is required.

## 11. Data model

```
operator_settings                     # fixed per user, saved once
  id (=1), caller_name, timezone, operator_language, target_language, updated_at

calls                                 # one row per call (snapshot)
  id, created_at, direction, to_number,
  target_language, operator_language,
  brief, caller_name, timezone,
  status, outcome, duration_s, room_name, sip_call_id

appointments
  id, call_id, title, start_time, duration_min, timezone,
  attendee_name, attendee_phone, notes, status
```

`operator_settings` holds only what does not change per call: the operator's
name, timezone, and the language pair. Phone numbers are not stored there — the
practice number is per call, and the outbound caller ID belongs to the telephony
trunk. The New call form asks only for the brief, who is called, and the practice
number.

Each `calls` row **snapshots** the profile values used at call time, so History
keeps showing the right name/timezone after the profile is edited. The legacy
`calls.caller_phone` column is left in place for old rows but is no longer
written.

`appointments` is the **caller's** record of what was agreed on the call — not the
business's availability. There is no `availability_slots` table: Dragoman never
owns the other party's diary, so there is nothing for it to offer.

No conversation content is stored anywhere.

## 12. Config / environment

```
# agent/.env.local
DEEPGRAM_API_KEY=...
OPENROUTER_API_KEY=...

# Phase 1
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
```

## 13. Compliance

- Always announce the AI and on whose behalf, as the agent's first utterance.
- No audio recording; transcript persistence is bounded by a configurable TTL,
  so the recording-consent obligation is still avoided.
- Store only call metadata and the resulting booking.
- If this ever leaves the test phase: consider EU data residency and the legality of automated calls to businesses in Germany (not legal advice).

## 14. Cost

| Item | Cost |
|---|---|
| LiveKit server (self-hosted) | $0 |
| Deepgram STT + TTS | $0 within one-time $200 credit (no expiry, non-renewing) |
| OpenRouter LLM | ~$0.05/M in, ~$0.20/M out on a fast model; fractions of a cent per call |
| Telephony | deferred; later ~$0.005–0.02/min + ~$1/mo number |
| **Fixed monthly** | **$0** |

## 15. Risks

| Risk | Mitigation |
|---|---|
| Latency from a free/reasoning model | Fast non-reasoning paid model + lowest-latency provider routing (`sort: latency`) |
| Provider hiccup or model outage | `fallback_models` set to two cheap, proven models |
| Deepgram credit burn from open streams | Scope STT stream to session; ensure calls terminate |
| German TTS quality on Aura-2 | Swap to Cartesia (20k credits/mo) or ElevenLabs (~10 min/mo free) behind the same interface |
| German number KYC delay (Phase 2) | Deferred; start KYC early when Phase 2 begins |
| Businesses wary of an AI caller | Careful German disclosure script; keep it brief and polite |

## 16. Open items

- [ ] Deepgram API key (free signup) — covers STT + TTS — **only remaining blocker to hear it speak**
- [x] OpenRouter API key (already held)
- [x] Pin model slugs — main: `google/gemini-2.5-flash-lite` (fallbacks `openai/gpt-4o-mini`, `openai/gpt-4.1-nano`); translation on `openai/gpt-oss-20b`
- [x] Confirm German TTS voice slug — `aura-2-viktoria-de` (masculine alternative `aura-2-julius-de`)

## 17. Implementation notes (as built)

Built and verified against the real APIs (versions in use: `livekit-agents 1.8.9`,
`livekit-server 1.13.11`). Deviations from the plan above, all deliberate:

- **Latency is almost entirely the LLM.** The first build used a free 120B
  *reasoning* model: ~3–4 s to first token, with 68–214 reasoning tokens emitted
  before every spoken line. Swapping to a fast non-reasoning paid model with
  lowest-latency provider routing cut it to ~0.8 s TTFT and ~1.1 s to first
  audio. Per-turn latency is logged from `ChatMessage.metrics` (non-deprecated),
  not the deprecated `metrics_collected` event.
- **Both custom topics use text streams, not data packets.** Operator control
  (`operator.control`) and the English transcript (`operator.transcript.en`)
  use LiveKit text streams. Still custom topics; still never `lk.chat`.
- **Translation is a direct OpenRouter call**, not the agent's own LLM, so it
  can run on a different (cheaper) model and never blocks the conversation.
  Failures are swallowed — a dropped translation must not break a call.
- **Dispatch carries the brief.** The backend mints the operator token with the
  brief as explicit `RoomAgentDispatch` metadata; the agent reads it from job
  context. Chosen over automatic dispatch precisely so the brief can travel.
- **Phase 1 added a second, operator view only.** The dashboard renders the
  English transcript from `operator.transcript.en` (which carries both the
  original and the translation), so no separate correlation with
  `lk.transcription` is needed.
- **Dragoman is the caller, not the receptionist.** This was wrong in the first
  build: the agent had a `list_available_slots` tool and a prompt that told it
  to offer times, which made it behave like a front desk reading out its own
  diary. Fixed by deleting the availability tool entirely and rewriting the
  prompt around the caller role — ask for availability, let the other party
  propose, confirm, then `record_appointment`. The `availability_slots` table,
  the `/api/slots` endpoint and the backend seeder all went with it.
- **`livekit-server` is a local binary** (`infra/bin`), not Docker — this is
  what LiveKit recommends for local dev. Docker is only for production
  self-hosting.
- **Fire-and-forget tasks need a strong reference.** asyncio keeps only weak
  references to tasks, so the transcript publisher and the control-stream
  handler hold their tasks in a set. Without this the publisher's task was
  silently garbage-collected and the English transcript never arrived — this
  cost a debugging round during the first live call.
- **Operator lines have three ways to disappear; all three are closed.** A
  typed line can be lost (a) before the agent joins the room — LiveKit does not
  buffer text streams, so the browser holds it until an agent participant
  appears (`ParticipantKind.AGENT`) and then sends it; (b) between the agent
  joining and its session actually running — `session.generate_reply()` raises
  `RuntimeError` while the session is not running, so the agent registers the
  control handler before the slow session build and buffers incoming lines until
  `mark_ready()` after `session.start()`; and (c) when the turn detector wrongly
  believes the other party is still speaking — a normal-priority speech waits on
  the SDK's "user silence" event and can wait forever, so operator lines are
  scheduled with `allow_interruptions=False`, which skips that wait. Case (c) is
  the one that reproduced as "the agent was idle and simply didn't say it": no
  error, no turn, nothing.
- **Fixed profile vs per-call input.** Name, timezone and both languages are
  saved once in `operator_settings`; the brief is task-only. `create_call`
  snapshots the profile into the call row. The personal phone number was dropped
  entirely: the outbound caller ID belongs to the telephony trunk, and the
  practice number is per call.
- **Telephony-shaped UI, honest notices.** New call asks for the practice number
  and shows the calling line, as the finished product will. The single backend
  flag `TELEPHONY_IMPLEMENTED` (currently `False`) drives the "not connected"
  notice, the Settings telephony card, and when the practice number becomes
  required — so the UI cannot claim the trunk exists before it does.

Verified: worker registers as `agent_name="dragoman"`; the minted operator token
carries the brief in `room_config.agents`; the agent's only tools are
`get_current_time`, `record_appointment` and the hang-up tool; the opening line
asks for availability rather than offering times; a recorded appointment written
by the agent is readable by the backend; the frontend type-checks and builds.


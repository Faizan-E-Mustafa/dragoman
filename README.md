# Dragoman

An AI voice agent that places a phone call **in a language you didn't write in**.

You write a brief in English. The agent dials the business as your **caller**: it
discloses that it's an AI on your behalf, asks when they have availability,
negotiates in German (or the other way round), and records what gets agreed. You
watch a live English transcript and can type or speak corrections mid-call.

Status: **Phase 0 + Phase 1 implemented** (console mode and local browser
dashboard), with two routes: LiveKit Cloud + Inference, or self-hosted LiveKit +
Deepgram/OpenRouter. The dashboard is already shaped for telephony, but the trunk
is deliberately deferred — no real phone calls yet.

---

## How it works

```
brief (English) ──► system prompt ──► agent speaks German (Aura-2 TTS)
                                          ▲
callee speech ──► Deepgram Nova-3 STT ────┘
                                          │
final segments ──► LLM translate ──► operator.transcript.en ──► your screen
typed instruction ──► operator.control ──► agent speaks it in German
spoken instruction ──► operator.instruction.audio ──► operator STT ──┘
```

- **LLM / STT / TTS**: depends on the route you pick (see below).
- **Transport**: depends on the route you pick (see below).
- **Booking**: local SQLite calendar, mirrored in the dashboard.
- No audio recording. English transcripts are saved to SQLite and auto-deleted
  after the retention window (default 7 days).

## Routes

Testers run the whole app on their own device. Pick one route in
`agent/.env.local` with `DRAGOMAN_PROFILE`:

| Route | Media | Models | You need |
|---|---|---|---|
| `cloud` | LiveKit Cloud | LiveKit Inference | 3 LiveKit values |
| `selfhosted` | Your LiveKit server | Deepgram + OpenRouter | 5 values |

`selfhosted` can use a local LiveKit server (started by `dev.sh`) or a remote one
(`wss://…`, run by you). It is still your own server either way — not LiveKit
Cloud.

Calls and transcripts are saved in `dragoman.db`. Set
`DRAGOMAN_CALL_RETENTION_DAYS` (default `7`; `0` keeps them forever) to control
how long they are kept. Expired calls are purged at startup, hourly, and before
the history API returns data.

## Prerequisites

- Python 3.12 (`uv` will fetch it if missing) and [`uv`](https://docs.astral.sh/uv/)
- Node 18+ and npm

Then, depending on the route:

- **`cloud`**: a [LiveKit Cloud](https://cloud.livekit.io) project (free tier is fine).
- **`selfhosted`**: a [Deepgram](https://console.deepgram.com) key (STT + TTS),
  an [OpenRouter](https://openrouter.ai/keys) key (LLM), and a LiveKit server
  (local or remote).

## Setup

1. **Keys.** OpenCode is configured to refuse reading/editing `.env*`, so create
   this file yourself:

   ```bash
   cp agent/.env.example agent/.env.local
   ```

   **Cloud route** — only these:

   ```dotenv
   # agent/.env.local
   DRAGOMAN_PROFILE=cloud
   LIVEKIT_URL=wss://your-project.livekit.cloud
   LIVEKIT_API_KEY=...
   LIVEKIT_API_SECRET=...
   ```

   **Selfhosted route** — LiveKit, Deepgram, and OpenRouter:

   ```dotenv
   # agent/.env.local
   DRAGOMAN_PROFILE=selfhosted
   LIVEKIT_URL=ws://localhost:7880      # or wss://your-server
   LIVEKIT_API_KEY=devkey               # your server's key
   LIVEKIT_API_SECRET=secret
   DEEPGRAM_API_KEY=...
   OPENROUTER_API_KEY=...
   ```

2. **Install dependencies** (once):

   ```bash
   (cd agent && uv sync)
   (cd backend && uv sync)
   (cd frontend && npm install)
   ```

3. **LiveKit server** — only for `selfhosted` with a local server. The binary is
   already downloaded to `infra/bin`. If it's missing:

   ```bash
   curl -sSL https://get.livekit.io | bash   # installs livekit-server
   ```

## Run

One command starts the stack, prefixes the logs, and stops everything on Ctrl-C:

```bash
./scripts/dev.sh --profile cloud        # LiveKit Cloud + Inference
./scripts/dev.sh --profile selfhosted   # own LiveKit + Deepgram + OpenRouter
```

`--profile` overrides `DRAGOMAN_PROFILE`. In `cloud` mode the script does not start
a local LiveKit server. In `selfhosted` mode it starts the bundled server only
when `LIVEKIT_URL` is local; a remote `wss://` URL is left alone.

Then open <http://localhost:5173>. The script fails fast with an actionable
message if keys, dependencies, or the route are wrong.

### Or run the services yourself

Each in its own terminal. Set `DRAGOMAN_PROFILE` and the matching keys first.

```bash
# selfhosted, local LiveKit
./infra/bin/livekit-server --dev --bind 127.0.0.1

cd agent
DRAGOMAN_PROFILE=selfhosted \
LIVEKIT_URL=ws://localhost:7880 LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=secret \
  uv run python -m dragoman_agent.agent dev

cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
cd frontend && npm run dev
```

For the cloud route, skip the LiveKit server and use the same `LIVEKIT_*` values
from your `.env.local` with `DRAGOMAN_PROFILE=cloud` for both the agent and backend.

> `dev` prints a deprecation notice pointing at `lk agent dev` (the LiveKit CLI).
> It still works and the CLI isn't installed here. `console` has no such notice.

## Verify it works (no browser, no mic)

With all three services running, this places a real call and checks that the
agent speaks the target language, that the English translation flows, and that a
typed instruction makes the agent speak again:

```bash
cd agent && uv run python ../scripts/smoke_call.py
```

## Using the dashboard

The live panel shows a **Local test** or **Telephony** badge and a one-line
explanation of who the callee is:

- **Local test** (default) — you are the callee. Answer out loud as the
  receptionist, then hold *Hold to speak* when you want to direct the agent.
- **Telephony** (Phase 2) — a real person answers on the phone. You observe and
  direct; the callee hears only the agent. The switch is wired now
  (`DRAGOMAN_CALLEE_MODE=telephony`), but the SIP trunk is not built, so the
  backend forces local mode until it is.

Microphone capture needs a secure context: `localhost` (as served by Vite) or
HTTPS. Opening the dashboard over plain HTTP from another machine will block both
your call mic and *Hold to speak*.

1. **Settings** — save your name, timezone and the two languages once. They are
   reused for every call; the New call form never asks for them again.
2. **New call** — write the brief (the task only), set who's being called, and
   enter the practice number. *Start call*.
3. You join the room as the **callee** (local test): answer out loud as if you
   were the receptionist. The agent is the *caller* — it discloses it's an AI on
   your behalf, says why it's calling, and asks when you have availability.
   Propose a time; it will confirm it back and then record it.
4. **Live** shows an English transcript (German original underneath). Direct the
   agent by voice or text:
   - **Hold to speak** — hold the button, say it in *your* language, release. The
     agent says it in the call language. Your mic is muted while you hold, and
     local playback is muted too, so the agent's voice cannot leak into the
     instruction transcript. (The callee still hears the agent normally.)
   - **Say / Note** — *Say* makes the agent speak your instruction; *Note* keeps
     it as silent context the agent can use later.
   - `<text>` — the typed equivalent of Say; `/note <text>` is the typed
     equivalent of Note; `/end` hangs up.
   - Spoken instructions can never trigger `/end`: only typed text is parsed as
     a command.
5. **History** lists saved calls and their transcripts — agent, callee and your
   own typed/spoken lines. Open a call to read it and to see any appointment that
   was booked during it. Calls are written to the local SQLite file and deleted
   after `DRAGOMAN_CALL_RETENTION_DAYS` (default 7; set `0` to keep them).
6. **Appointments** lists what got booked. Each call ID links back to its saved
   transcript. After a call ends, the **Live** tab stays available and keeps the
   transcript on screen until you start another call or reload; the same call is
   in **History**.

The New call screen is already shaped for real calls: the practice number is a
normal field and the panel shows the calling line. **Telephony itself is not
connected yet** — the trunk arrives in Phase 2. Until then every call runs in
local test mode, where your mic plays the receptionist.

## Console mode (no server, no browser, no phone)

The whole voice pipeline in your terminal:

```bash
cd agent
uv run python -m dragoman_agent.agent console
```

It uses a built-in demo brief (see `brief.py:default_call_config`). Speak as the
receptionist and it will book into SQLite. It uses whichever route
`DRAGOMAN_PROFILE` selects; `selfhosted` needs Deepgram + OpenRouter keys, `cloud`
needs LiveKit Cloud keys.

## Repository layout

```
agent/        LiveKit Agents worker (the voice agent)
  dragoman_agent/
    agent.py        wiring: session, dispatch metadata, transcript publish
    brief.py        English brief -> German-only system prompt
    tools.py        booking function tools
    calendar.py     SQLite calendar (system of record)
    control.py      typed + spoken operator channel, transcript topic
    providers.py    model wiring per route (Inference vs Deepgram/OpenRouter)
    translation.py  target language -> English for the operator
    config.py       route, env, validation + language/voice mapping
backend/      FastAPI: call records, calendar API, LiveKit tokens
frontend/     React + Vite operator dashboard
infra/        livekit.yaml + the local livekit-server binary
```

## Notes on the design

- **Custom topics, never `lk.chat`.** On a call, `lk.chat` is the callee's
  channel; operator text there would corrupt the conversation history.
- **Dispatch carries the brief.** The backend mints the operator token with the
  brief as explicit agent-dispatch metadata; the agent reads it from job context.
  No shared global state.
- **The agent listens to a named callee.** Dispatch metadata also carries
  `callee_identity`, so the session binds to the intended participant instead of
  whoever joined the room first. Locally it points at the operator; telephony
  will point it at the SIP participant.
- **No storage of conversations.** Only call metadata and the resulting booking.

See `PLAN.md` for the full design and the phased roadmap (Phase 2 = Telnyx trunk
and a real German number).

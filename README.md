# Behalf

An AI voice agent that places a phone call **in a language you didn't write in**.

You write a brief in English. The agent dials the business as your **caller**: it
discloses that it's an AI on your behalf, asks when they have availability,
negotiates in German (or the other way round), and records what gets agreed. You
watch a live English transcript and can type corrections mid-call.

Status: **Phase 0 + Phase 1 implemented** (console mode and local browser
dashboard), with two routes: LiveKit Cloud + Inference, or self-hosted LiveKit +
Deepgram/OpenRouter. Telephony is deliberately deferred — no real phone calls yet.

---

## How it works

```
brief (English) ──► system prompt ──► agent speaks German (Aura-2 TTS)
                                          ▲
callee speech ──► Deepgram Nova-3 STT ────┘
                                          │
final segments ──► LLM translate ──► operator.transcript.en ──► your screen
typed instruction ──► operator.control ──► agent speaks it in German
```

- **LLM / STT / TTS**: depends on the route you pick (see below).
- **Transport**: depends on the route you pick (see below).
- **Booking**: local SQLite calendar, mirrored in the dashboard.
- No recording, no transcript storage — announcement only.

## Routes

Testers run the whole app on their own device. Pick one route in
`agent/.env.local` with `BEHALF_PROFILE`:

| Route | Media | Models | You need |
|---|---|---|---|
| `cloud` | LiveKit Cloud | LiveKit Inference | 3 LiveKit values |
| `selfhosted` | Your LiveKit server | Deepgram + OpenRouter | 5 values |

`selfhosted` can use a local LiveKit server (started by `dev.sh`) or a remote one
(`wss://…`, run by you). It is still your own server either way — not LiveKit
Cloud.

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
   BEHALF_PROFILE=cloud
   LIVEKIT_URL=wss://your-project.livekit.cloud
   LIVEKIT_API_KEY=...
   LIVEKIT_API_SECRET=...
   ```

   **Selfhosted route** — LiveKit, Deepgram, and OpenRouter:

   ```dotenv
   # agent/.env.local
   BEHALF_PROFILE=selfhosted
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

`--profile` overrides `BEHALF_PROFILE`. In `cloud` mode the script does not start
a local LiveKit server. In `selfhosted` mode it starts the bundled server only
when `LIVEKIT_URL` is local; a remote `wss://` URL is left alone.

Then open <http://localhost:5173>. The script fails fast with an actionable
message if keys, dependencies, or the route are wrong.

### Or run the services yourself

Each in its own terminal. Set `BEHALF_PROFILE` and the matching keys first.

```bash
# selfhosted, local LiveKit
./infra/bin/livekit-server --dev --bind 127.0.0.1

cd agent
BEHALF_PROFILE=selfhosted \
LIVEKIT_URL=ws://localhost:7880 LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=secret \
  uv run python -m behalf_agent.agent dev

cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
cd frontend && npm run dev
```

For the cloud route, skip the LiveKit server and use the same `LIVEKIT_*` values
from your `.env.local` with `BEHALF_PROFILE=cloud` for both the agent and backend.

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

1. **New call** — write the brief, set who's being called, pick the call language
   (German) and your language (English). *Start call*.
2. You join the room as the **callee**: answer out loud as if you were the
   receptionist. The agent is the *caller* — it discloses it's an AI on your
   behalf, says why it's calling, and asks when you have availability. Propose a
   time; it will confirm it back and then record it.
3. **Live** shows an English transcript (German original underneath). Type in the
   box to steer the agent:
   - `<text>` — the agent says it, in German (queued behind whatever it's saying)
   - `/note <text>` — silent context, not spoken
   - `/end` — hang up
4. **Appointments** lists what got booked.

## Console mode (no server, no browser, no phone)

The whole voice pipeline in your terminal:

```bash
cd agent
uv run python -m behalf_agent.agent console
```

It uses a built-in demo brief (see `brief.py:default_call_config`). Speak as the
receptionist and it will book into SQLite. It uses whichever route
`BEHALF_PROFILE` selects; `selfhosted` needs Deepgram + OpenRouter keys, `cloud`
needs LiveKit Cloud keys.

## Repository layout

```
agent/        LiveKit Agents worker (the voice agent)
  behalf_agent/
    agent.py        wiring: session, dispatch metadata, transcript publish
    brief.py        English brief -> German-only system prompt
    tools.py        booking function tools
    calendar.py     SQLite calendar (system of record)
    control.py      operator.control + operator.transcript.en topics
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
- **No storage of conversations.** Only call metadata and the resulting booking.

See `PLAN.md` for the full design and the phased roadmap (Phase 2 = Telnyx trunk
and a real German number).

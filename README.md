# Dragoman

An AI voice agent that places a phone call **in a language you didn't write in**.

You write what you want in English. The agent calls the business as your **caller**: it
discloses that it is an AI calling on your behalf, asks when they have
availability, negotiates in German (or the other way round), and records what
gets agreed. You watch a live English transcript and can type or speak
corrections mid-call.

[![Watch the recorded Dragoman call](video/dragoman-thumbnail.png)](https://github.com/Faizan-E-Mustafa/dragoman/raw/main/video/dragoman-linkedin-v2.mp4)

**▶ Watch the recorded call:** [16:9 video](https://github.com/Faizan-E-Mustafa/dragoman/raw/main/video/dragoman-linkedin-v2.mp4) · [9:16 video](https://github.com/Faizan-E-Mustafa/dragoman/raw/main/video/dragoman-telephony-9x16.mp4)

## Status

Working today: the **local browser dashboard**, which is the preferred way to
use Dragoman, plus a terminal **console mode** for quick pipeline checks. Both
run on either LiveKit Cloud + LiveKit Inference or self-hosted LiveKit + Deepgram
+ OpenRouter. Calls run in local test mode, where your microphone plays the
receptionist. A **recorded demo** is available from *New call → Watch the
recorded call*; the video is at the top. It shows the full flow without
telephony.

Still open:

- **Telephony** — no real phone calls yet. The UI already asks for the practice
  number and shows the calling line, but there is no SIP trunk behind it.
- **Personal calendar integration** — bookings live only in the local SQLite
  calendar and the dashboard. Nothing is synced to Google Calendar, Cal.com, or
  another personal calendar yet.

---

## How it works

```
brief (operator language) ──► system prompt ──► agent speaks target language
                                                      ▲
callee speech ──► Deepgram Nova-3 STT ────────────────┘
                                                      │
final turns ──► translator ──► operator.transcript.en ──► your screen
typed instruction ──► operator.control ──────────────────┘
spoken instruction ──► operator.instruction.audio ──► operator STT ──┘
```

- **The agent is the caller.** It does not own the business's calendar, so it
  never offers times itself. It asks for availability, lets the other party
  propose, confirms the agreed slot, then records it.
- **Languages stay separated.** You write and read in your language; the agent
  speaks the call language natively. The English transcript is produced by a
  separate translation model, not by the conversational LLM.
- **The first line discloses the AI.** Every call opens by saying that it is an
  AI assistant calling on your behalf.
- **No audio is recorded.** Transcripts are saved in SQLite and deleted after
  the retention window (default 7 days).
- **Booking** is a local record of what was agreed, mirrored in the dashboard.

## Routes

Pick one route in `agent/.env.local` with `DRAGOMAN_PROFILE`:

| Route | Media | Models | You need |
|---|---|---|---|
| `cloud` | LiveKit Cloud | LiveKit Inference | 3 LiveKit values |
| `selfhosted` | Your LiveKit server | Deepgram + OpenRouter | LiveKit + Deepgram + OpenRouter keys |

`selfhosted` can use a local LiveKit server (started by `scripts/dev.sh`) or a
remote one (`wss://…`, run by you). It is still your own server either way, not
LiveKit Cloud.

Calls and transcripts are saved in `dragoman.db`. Set
`DRAGOMAN_CALL_RETENTION_DAYS` (default `7`; `0` keeps them forever) to control
how long they are kept. Expired calls are purged at startup, hourly, and before
the history API returns data.

## Prerequisites

- Python 3.12 (`uv` will fetch it if missing) and [`uv`](https://docs.astral.sh/uv/)
- Node 18+ and npm

Then, depending on the route:

- **`cloud`**: a [LiveKit Cloud](https://cloud.livekit.io) project (free tier is
  fine).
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
   already downloaded to `infra/bin`. If it is missing:

   ```bash
   curl -sSL https://get.livekit.io | bash   # installs livekit-server
   ```

## Run the dashboard (preferred)

One command starts the stack, prefixes the logs, and stops everything on Ctrl-C:

```bash
./scripts/dev.sh --profile cloud        # LiveKit Cloud + Inference
./scripts/dev.sh --profile selfhosted   # own LiveKit + Deepgram + OpenRouter
```

`--profile` overrides `DRAGOMAN_PROFILE`. In `cloud` mode the script does not
start a local LiveKit server. In `selfhosted` mode it starts the bundled server
only when `LIVEKIT_URL` is local; a remote `wss://` URL is left alone.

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
from your `.env.local` with `DRAGOMAN_PROFILE=cloud` for both the agent and
backend.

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

- **Local test** (the only working mode) — you are the callee. Answer out loud
  as the receptionist, then hold *Hold to speak* when you want to direct the
  agent.
- **Telephony** (open task) — a real person would answer on the phone. You
  observe and direct; the callee hears only the agent. The switch is wired
  (`DRAGOMAN_CALLEE_MODE=telephony`), but the SIP trunk is not built, so the
  backend forces local mode until it is.

Microphone capture needs a secure context: `localhost` (as served by Vite) or
HTTPS. Opening the dashboard over plain HTTP from another machine will block both
your call mic and *Hold to speak*.

### See the demo call

**New call → Watch the recorded call** replays a recorded one-minute call inside the dashboard:
the request, the German audio, the English transcript, the mid-call steering step
and the booking. It is not a live line and uses no microphone, keys or LiveKit;
telephony is still the open task. The player is also available from the empty
**Live** tab.

The player reads two static files, `frontend/public/demo/call.opus` and
`demo.json`. Regenerate them from the local capture with:

```bash
python3 scripts/video/build_demo_assets.py
```

The script needs `video/out/`, `video/audio/` and the demo call in `dragoman.db`;
the committed files are what ships.

### Deploy the standalone demo

The player is static: no backend, microphone, keys or GitHub. Build a folder you
can upload to any host:

```bash
./scripts/build-demo.sh
```

`demo-dist/` contains `index.html`, `assets/`, `demo/` and `favicon.svg`.
Upload it as the site root, or copy it into a demo path on an existing site
(Netlify, Vercel, Cloudflare Pages, S3, nginx). For a subpath, set the base:

```bash
VITE_BASE=/demo/ ./scripts/build-demo.sh
```

1. **Settings** — save your name, timezone and the two languages once. They are
   reused for every call; the New call form never asks for them again.
2. **New call** — write what you want (the task only), set who is being called, and
   enter the practice number. *Start call*.
3. You join the room as the **callee** (local test): answer out loud as if you
   were the receptionist. The agent is the *caller* — it discloses it is an AI
   on your behalf, says why it is calling, and asks when you have availability.
   Propose a time; it will confirm it back and then record it.
4. **Live** shows an English transcript (the original language underneath).
   Direct the agent by voice or text:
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
   own typed/spoken lines. Open a call to read it and to see any appointment
   that was booked during it. Calls are written to the local SQLite file and
   deleted after `DRAGOMAN_CALL_RETENTION_DAYS` (default 7; set `0` to keep
   them).
6. **Appointments** lists what got booked. Each call ID links back to its saved
   transcript. After a call ends, the **Live** tab stays available and keeps the
   transcript on screen until you start another call or reload; the same call is
   in **History**.

## Console mode (optional, for quick checks)

Use the dashboard for normal use: it gives you the live English transcript,
typed and spoken steering, saved call history, and the appointments view.
Console mode is a terminal-only fallback when you just want to hear the voice
pipeline without starting the server or browser:

```bash
cd agent
uv run python -m dragoman_agent.agent console
```

It uses a built-in demo task (see `brief.py:default_call_config`). Speak as the
receptionist and it will book into SQLite. It uses whichever route
`DRAGOMAN_PROFILE` selects; `selfhosted` needs Deepgram + OpenRouter keys, `cloud`
needs LiveKit Cloud keys.

## Repository layout

```
agent/        LiveKit Agents worker (the voice agent)
  dragoman_agent/
    agent.py        session wiring, dispatch metadata, transcript persistence
    brief.py        operator brief -> target-language system prompt
    tools.py        booking function tools
    calendar.py     SQLite calendar (system of record)
    callstore.py    transcript + call status writes
    control.py      typed and spoken operator channel, transcript topic
    providers.py    model wiring per route (Inference vs Deepgram/OpenRouter)
    translation.py  target language -> operator language for the screen
    config.py       route, env, validation + language/voice mapping
  tests/
backend/      FastAPI: call records, calendar API, LiveKit tokens
  app/
    calls.py        REST routes
    config.py       backend settings and validation
    db.py           SQLite reads/writes, retention purge
    models.py       request/response schemas
    tokens.py       operator token + agent dispatch metadata
  tests/
frontend/     React + Vite operator dashboard
  src/
    views/          New call, Live, History, Appointments, Settings
    components/     UI primitives and transcript line
    lib/            API client, types, formatting
infra/        livekit.yaml + the local livekit-server binary
scripts/      dev.sh (start everything) + smoke_call.py (end-to-end check)
```

## Configuration

Environment is read from `agent/.env.local` (and `.env` as a fallback). The
backend loads the same file, so keys live in one place.

| Variable | Default | Purpose |
|---|---|---|
| `DRAGOMAN_PROFILE` | `selfhosted` | `cloud` or `selfhosted` |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | — | Media transport and token signing |
| `DEEPGRAM_API_KEY` | — | STT + TTS on the `selfhosted` route |
| `OPENROUTER_API_KEY` | — | LLM on the `selfhosted` route |
| `OPENROUTER_MODEL` | `google/gemini-2.5-flash-lite` | Conversational model |
| `OPENROUTER_FALLBACK_MODELS` | `openai/gpt-4o-mini,openai/gpt-4.1-nano` | Fallbacks if the main model fails |
| `DRAGOMAN_TRANSLATION_MODEL` | `openai/gpt-oss-20b` | Transcript translation |
| `DRAGOMAN_INFERENCE_*_MODEL` | nested defaults | STT/LLM/TTS/translation on the `cloud` route |
| `DEEPGRAM_TTS_VOICE_DE` / `_EN` | `aura-2-viktoria-de` / `aura-2-andromeda-en` | Aura-2 voices |
| `DRAGOMAN_DB` | `dragoman.db` | Shared SQLite file |
| `DRAGOMAN_CALL_RETENTION_DAYS` | `7` | Transcript retention (`0` = keep) |
| `DRAGOMAN_CALLEE_MODE` | `local` | `local` or `telephony` (forced local until the trunk exists) |
| `DRAGOMAN_CALLER_ID` | empty | Calling line, supplied by the telephony trunk |
| `DRAGOMAN_AGENT_NAME` | `dragoman` | Agent dispatch name |
| `DRAGOMAN_CORS_ORIGINS` | local Vite origins | Allowed dashboard origins |

## Data model

- `operator_settings` — one row: your name, timezone, and the two languages.
- `calls` — one row per call, snapshotting the settings used at the time.
- `transcript_lines` — original and translated lines for the live/saved
  transcript.
- `appointments` — the caller's record of what was agreed on the call. There is
  no availability table: the agent never owns the other party's diary.

## Design notes

- **Custom topics, never `lk.chat`.** On a call, `lk.chat` is the callee's
  channel; operator text there would corrupt the conversation history.
- **Dispatch carries the brief.** The backend mints the operator token with the
  brief as explicit agent-dispatch metadata; the agent reads it from job
  context. No shared global state.
- **The agent listens to a named callee.** Dispatch metadata also carries
  `callee_identity`, so the session binds to the intended participant instead of
  whoever joined the room first. Locally it points at the operator; telephony
  will point it at the SIP participant.
- **Voice instructions use a second STT.** The session's STT is streaming the
  callee in the call language, so operator clips are transcribed separately in
  the operator's language.
- **Translation is fire-and-forget.** A dropped translation never breaks a call.
- **The agent never offers times.** It asks for availability and records only a
  time the other party actually said out loud.
- **No audio storage.** Only call metadata, transcripts, and the resulting
  booking.

## Tests

```bash
(cd agent && uv run pytest)                       # agent: config, prompts, routes
(cd backend && PYTHONPATH=. uv run pytest)        # backend: settings, history
(cd frontend && npm run build)                    # type-check + production build
```

## Open tasks

- [ ] **Telephony** — add a SIP trunk and a German number (for example LiveKit
  SIP + Telnyx), dial with `CreateSIPParticipant`, wait for the callee to join,
  handle no answer / busy / voicemail / mid-call disconnects, and flip
  `TELEPHONY_IMPLEMENTED`. A German number requires identity/address
  verification (KYC).
- [ ] **Personal calendar integration** — push booked appointments to a real
  calendar (Google Calendar, Cal.com, or similar) instead of only the local
  SQLite `appointments` table.

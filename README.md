# Dragoman

An AI voice agent that books appointments by phone in German while you write,
read and direct the call in English.

You write what you want in English — for example, *book a dentist appointment in
Berlin*. The agent calls the dental practice as the caller: it says it is an AI
calling on your behalf, asks when they have availability, agrees a time in
German, and saves the booking. You follow the call in a live English transcript
and can correct the agent mid-call by speaking or typing.

Calls can run in **local test mode**, where your microphone plays the
receptionist, or as a real outbound phone call through any LiveKit SIP trunk.
The provider is intentionally pluggable: the app only needs a trunk ID, so you
can test with a local Asterisk rig and add Telnyx (or Twilio, sipgate, etc.)
later without code changes. To switch from your mic to a real phone, follow
[Telephony](#telephony-call-a-real-phone-instead-of-local); the background is
in [docs/telephony.md](docs/telephony.md).

[![Watch the recorded Dragoman call](video/dragoman-thumbnail.png)](https://github.com/Faizan-E-Mustafa/dragoman/raw/main/video/dragoman-linkedin-v2.mp4)

**▶ Watch the recorded call:** [16:9 video](https://github.com/Faizan-E-Mustafa/dragoman/raw/main/video/dragoman-linkedin-v2.mp4) · [9:16 video](https://github.com/Faizan-E-Mustafa/dragoman/raw/main/video/dragoman-telephony-9x16.mp4)

## How it works

```
what you want (your language) ──► system prompt ──► agent speaks the call language
                                                          ▲
callee speech ──► Nova-3 speech-to-text ───────────────────┘
                                                          │
final turns ──► translator ──► English transcript ──► your screen
typed instruction ──► agent control ──────────────────────┘
spoken instruction ──► your speech-to-text ───────────────┘
```

- **The agent is the caller.** It does not own the other party's calendar, so it
  never offers times itself. It asks for availability, lets the receptionist
  propose, confirms the agreed slot, then records it.
- **Languages stay separated.** You write in your language and read the English
  transcript; the agent speaks the call language natively. That transcript comes
  from a separate translation model, not from the conversational LLM.
- **The first line discloses the AI.** Every call opens by saying that it is an
  AI assistant calling on your behalf.
- **No call audio is stored.** Transcripts are saved in SQLite and deleted after
  the retention window (default 7 days).
- **A booking is a local record** of what was agreed, mirrored in the dashboard.

## Routes

Pick one route in `agent/.env.local` with `DRAGOMAN_PROFILE`:

| Route | Media | Models | You need |
|---|---|---|---|
| `cloud` | LiveKit Cloud | LiveKit Inference | 3 LiveKit values |
| `selfhosted` | Your LiveKit server | Deepgram + OpenRouter | LiveKit + Deepgram + OpenRouter keys |

`selfhosted` is the default. It can use a local LiveKit server (started by
`scripts/dev.sh`) or a remote one (`wss://…`, run by you). Either way it is your
own server, not LiveKit Cloud.

## Requirements

- Python 3.12 (installed by `uv` if missing) and [`uv`](https://docs.astral.sh/uv/)
- Node 18+ and npm

Then, depending on the route:

- **`cloud`** — a [LiveKit Cloud](https://cloud.livekit.io) project. The free
  tier is enough.
- **`selfhosted`** — a [Deepgram](https://console.deepgram.com) key (speech to
  text and text to speech), an [OpenRouter](https://openrouter.ai/keys) key
  (conversation), and a LiveKit server (local or remote).

## Setup

### 1. Keys

Create the local env file from the example. It is gitignored, so fill in the
keys yourself:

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

**Selfhosted route** — LiveKit, Deepgram and OpenRouter:

```dotenv
# agent/.env.local
DRAGOMAN_PROFILE=selfhosted
LIVEKIT_URL=ws://localhost:7880      # or wss://your-server
LIVEKIT_API_KEY=devkey               # your server's key
LIVEKIT_API_SECRET=secret
DEEPGRAM_API_KEY=...
OPENROUTER_API_KEY=...
```

### 2. Dependencies

```bash
(cd agent && uv sync)
(cd backend && uv sync)
(cd frontend && npm install)
```

### 3. LiveKit server

Only needed for `selfhosted` with a **local** server. `scripts/dev.sh` looks for
`infra/bin/livekit-server`, then for `livekit-server` on your `PATH`. If neither
exists, install it:

```bash
curl -sSL https://get.livekit.io | bash
```

Or put the binary at `infra/bin/livekit-server`. The `infra/bin` directory is
gitignored, so a fresh clone does not include it.

## Run the dashboard

One command starts the stack, prefixes the logs, and stops everything on Ctrl-C:

```bash
./scripts/dev.sh --profile cloud        # LiveKit Cloud + Inference
./scripts/dev.sh --profile selfhosted   # own LiveKit + Deepgram + OpenRouter
```

`--profile` overrides `DRAGOMAN_PROFILE`. In `cloud` mode the script does not
start a local LiveKit server. In `selfhosted` mode it starts the bundled server
only when `LIVEKIT_URL` points at localhost; a remote `wss://` URL is left alone.

Then open <http://localhost:5173>. The script fails fast with an actionable
message if keys, dependencies, or the route are wrong.

Calls run in **local test mode** by default: your microphone plays the
receptionist. To make the agent call a real phone instead, see
[Telephony](#telephony-call-a-real-phone-instead-of-local).

### Or run the services yourself

Each in its own terminal. Set `DRAGOMAN_PROFILE` and the matching keys first.

```bash
# selfhosted, local LiveKit
livekit-server --dev --bind 127.0.0.1

cd agent
DRAGOMAN_PROFILE=selfhosted \
LIVEKIT_URL=ws://localhost:7880 LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=secret \
  uv run python -m dragoman_agent.agent dev

cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
cd frontend && npm run dev
```

For the cloud route, skip the LiveKit server and use the same `LIVEKIT_*` values
from `.env.local` with `DRAGOMAN_PROFILE=cloud` for both the agent and backend.

> `dev` prints a deprecation notice pointing at `lk agent dev` (the LiveKit CLI).
> It still works and the CLI is not installed here. `console` has no such notice.

## Verify it works (no browser, no mic)

With the backend, LiveKit and the agent worker running, this places a real call
and checks that the agent speaks the call language, that the English translation
flows, and that a typed instruction makes the agent speak again:

```bash
cd agent && uv run python ../scripts/smoke_call.py
```

The dashboard does not need to be running.

## Using the dashboard

1. **Settings** — save your name, timezone and the two languages once. They are
   reused for every call; the New call form never asks for them again. Your name
   appears in the AI disclosure.
2. **New call** — write what you want (the task only), set who is being called,
   and enter the practice number. *Start call*.
3. In **local test mode** you join the room as the **callee**: answer out loud as
   if you were the receptionist. In telephony mode the callee is the real phone
   instead, and you only listen and direct. The agent is the **caller** — it
   discloses it is an AI on your behalf, says why it is calling, and asks when
   you have availability. Propose a time; it will confirm it back and then
   record it.
4. **Live** shows the English transcript, with the original language underneath.
   Direct the agent by voice or text:
   - **Hold to speak** — hold the button, say it in *your* language, release. The
     agent says it in the call language. Your mic is muted while you hold, and
     local playback is muted too, so the agent's voice cannot leak into the
     instruction. The receptionist still hears the agent normally.
   - **Say / Note** — *Say* makes the agent speak your instruction; *Note* keeps
     it as silent context the agent can use later.
   - Typed text is the same as *Say*; `/note <text>` is the typed *Note*;
     `/end` hangs up. Spoken instructions can never trigger `/end` — only typed
     text is parsed as a command.
5. **History** lists saved calls and their transcripts: agent, receptionist, and
   your typed or spoken lines. Open a call to read it and to see any appointment
   booked during it.
6. **Appointments** lists what was booked. Each call ID links back to its saved
   transcript. After a call ends, **Live** keeps the transcript on screen until
   you start another call or reload; the same call is in **History**.

The live panel shows the callee mode:

- **Local test** — you are the receptionist. This needs no carrier and remains
  the default.
- **Telephony** — a real phone answers. You observe and direct; the callee
  hears only the agent. Set `DRAGOMAN_CALLEE_MODE=telephony` and
  `DRAGOMAN_SIP_TRUNK_ID` to enable it; the full switch procedure is under
  [Telephony](#telephony-call-a-real-phone-instead-of-local). Without a trunk ID
  the backend keeps calls local. For a no-carrier end-to-end rig, run
  `./scripts/telephony-dev.sh` and use `600` (echo test) or `100` (registered
  softphone) as the practice number.

Microphone capture needs a secure context: `localhost` (as served by Vite) or
HTTPS. Opening the dashboard over plain HTTP from another machine blocks both
your call mic and *Hold to speak*.

### Recorded demo

The dashboard includes a one-minute recording of a real call: the request, the
German audio, the English transcript, a mid-call instruction and the booking.

- **Before you save your name in Settings**, New call shows the demo at the top.
- **After that**, use **Watch the recorded call** on the **New call** page or in
  the app footer, open the empty **Live** tab, or go to `/?demo=1` directly.
- Closing the demo returns to the dashboard and removes `demo=1` from the URL.

The player uses no microphone, keys or LiveKit, and opening `/?demo=1` makes no
API requests until you close it. It reads three static files:

- `frontend/public/demo/demo.json` — turns, timings and the booking
- `frontend/public/demo/call.opus` — the call audio
- `frontend/public/demo/call.png` — the preview image on New call

Regenerate them from the local capture with:

```bash
python3 scripts/video/build_demo_assets.py
```

That script needs `video/out/`, `video/audio/` and the demo call in
`dragoman.db`. The committed files are what the app reads.

The two video cuts are linked at the top of this README. `video/README.md`
covers how they are built.

## Telephony (call a real phone instead of local)

By default Dragoman runs in **local test mode**: your browser microphone is the
receptionist. Telephony replaces that mic with a real phone over LiveKit SIP.
The app contains no provider code: it only knows the ID of a stored outbound
trunk, so the carrier (Telnyx, Twilio, sipgate, a local Asterisk box) is
interchangeable.

| Mode | Who answers | How to enable |
|---|---|---|
| **Local test** (default) | Your browser mic | Leave `DRAGOMAN_SIP_TRUNK_ID` empty |
| **Telephony** | A real phone number | Set both values below |

### Switch to telephony

1. Create a **stored outbound trunk** in LiveKit — in
   [LiveKit Cloud](https://cloud.livekit.io) under **Telephony → SIP trunks**, or
   with `lk sip outbound create` on your own server. The trunk holds the carrier
   address, credentials and caller ID, so provider secrets never enter this repo.
   Any SIP provider works; [docs/telephony.md](docs/telephony.md) explains the
   concepts, the local test trunk and the Telnyx trial result.
2. Add the trunk ID and the mode to `agent/.env.local`:

   ```dotenv
   DRAGOMAN_CALLEE_MODE=telephony
   DRAGOMAN_SIP_TRUNK_ID=ST_...
   # Optional, display-only. Defaults to the trunk's number.
   DRAGOMAN_CALLER_ID=+4930...
   ```

   The backend loads the same file, so the agent and the dashboard stay in sync.
3. Restart the stack (`./scripts/dev.sh`). The mode is read at startup.
4. Confirm the backend agrees:

   ```bash
   curl -s http://127.0.0.1:8000/api/health
   ```

   You want `"callee_mode": "telephony"` and `"telephony_implemented": true`.
   An empty trunk ID forces `callee_mode` back to `local`, so the dashboard
   cannot promise a call it cannot place.
5. In **New call**, enter the destination in **Practice phone** as E.164, for
   example `+491701234567`, and start the call. The dashboard shows **Dialing**,
   then **In call** once the phone answers. Busy, no-answer and trunk errors
   show as **Failed** with the reason.
6. Answer the phone. The agent speaks the call language; the English transcript
   and the booking flow are unchanged. The operator is **listen-only**: the
   browser mic is not published, so the callee hears only the agent. *Hold to
   speak* and typed instructions still work.

To go back to local testing, set `DRAGOMAN_CALLEE_MODE=local` (or clear
`DRAGOMAN_SIP_TRUNK_ID`) and restart. If a trunk is configured while the mode is
still local, the dashboard says so instead of showing a half-connected state.

### Local SIP rig (no carrier)

Test the telephony path without a carrier or PSTN charges:

```bash
./scripts/telephony-dev.sh
```

On Linux with Docker Compose, it starts Redis, LiveKit, LiveKit SIP and
Asterisk, creates a local outbound trunk, sets both telephony values, and runs
the normal dashboard stack. In **New call**, use `600` for the echo test (no
softphone needed) or `100` after registering a softphone (Linphone/Zoiper) to
Asterisk at `127.0.0.1:5060` with username `100` / password `100`. The dial
plan also has `700` for a prompt and `800` for voicemail.

### Real phone with a carrier

Create the outbound trunk at your provider, add the two values above, and
restart. The agent waits for the answer, binds its session to the SIP
participant, reports busy/no-answer/trunk failures to the dashboard, and deletes
the room on hang-up so the phone leg drops. No provider SDK or code change is
involved.

## Console mode (optional)

Use the dashboard for normal use. Console mode is a terminal-only fallback when
you want to hear the voice pipeline without starting the backend or browser:

```bash
cd agent
uv run python -m dragoman_agent.agent console
```

It uses a built-in demo task (`brief.py:default_call_config`). Speak as the
receptionist and it will book into SQLite. It uses whichever route
`DRAGOMAN_PROFILE` selects.

## Repository layout

```
agent/        LiveKit Agents worker (the voice agent)
  dragoman_agent/
    agent.py        session wiring, dispatch metadata, transcript persistence
    brief.py        what you want -> call-language system prompt
    tools.py        booking function tools
    calendar.py     SQLite calendar (system of record)
    callstore.py    transcript + call status writes
    control.py      typed and spoken instruction channel, transcript topic
    providers.py    model wiring per route (Inference vs Deepgram/OpenRouter)
    translation.py  call language -> English for the screen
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
  public/demo/      recorded demo assets
  src/
    views/          New call, Live, History, Appointments, Settings, DemoCall
    components/     UI primitives and transcript line
    lib/            API client, types, formatting
infra/        LiveKit configs, Asterisk test PBX, telephony docker-compose
scripts/      dev.sh, telephony-dev.sh, create_local_trunk.py, smoke_call.py, video/
docs/         telephony architecture and local-rig guide
video/        the recorded cuts, captions and thumbnail
```

## Configuration

Environment is read from `agent/.env.local` (with `.env` as a fallback). The
backend loads the same file, so keys live in one place.

| Variable | Default | Purpose |
|---|---|---|
| `DRAGOMAN_PROFILE` | `selfhosted` | `cloud` or `selfhosted` |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | — | Media transport and token signing |
| `DEEPGRAM_API_KEY` | — | Speech to text + text to speech on `selfhosted` |
| `OPENROUTER_API_KEY` | — | Conversation model on `selfhosted` |
| `OPENROUTER_MODEL` | `google/gemini-2.5-flash-lite` | Conversational model |
| `OPENROUTER_FALLBACK_MODELS` | `openai/gpt-4o-mini,openai/gpt-4.1-nano` | Fallbacks if the main model fails |
| `DRAGOMAN_TRANSLATION_MODEL` | `openai/gpt-oss-20b` | Transcript translation on `selfhosted` |
| `DRAGOMAN_INFERENCE_STT_MODEL` | `deepgram/nova-3` | Speech to text on `cloud` |
| `DRAGOMAN_INFERENCE_LLM_MODEL` | `google/gemini-3.1-flash-lite` | Conversation model on `cloud` |
| `DRAGOMAN_INFERENCE_TTS_MODEL` | `deepgram/aura-2` | Text to speech on `cloud` |
| `DRAGOMAN_INFERENCE_TRANSLATION_MODEL` | `google/gemini-3.1-flash-lite` | Transcript translation on `cloud` |
| `DEEPGRAM_TTS_VOICE_DE` / `_EN` | `aura-2-viktoria-de` / `aura-2-andromeda-en` | Aura-2 voices |
| `DRAGOMAN_DB` | `dragoman.db` | Shared SQLite file |
| `DRAGOMAN_CALL_RETENTION_DAYS` | `7` | Transcript retention (`0` keeps them) |
| `DRAGOMAN_CALLEE_MODE` | `local` | `local` or `telephony`; telephony needs a trunk ID |
| `DRAGOMAN_SIP_TRUNK_ID` | empty | LiveKit stored outbound trunk ID; empty forces local mode |
| `DRAGOMAN_SIP_NUMBER` | empty | Optional caller ID override for the SIP dial |
| `DRAGOMAN_SIP_RINGING_TIMEOUT_S` | `45` | Ring timeout in seconds (capped at 80) |
| `DRAGOMAN_SIP_MAX_CALL_DURATION_S` | `0` | Optional hard call cap; `0` disables it |
| `DRAGOMAN_CALLER_ID` | empty | Calling line shown in the dashboard, supplied by the trunk |
| `DRAGOMAN_AGENT_NAME` | `dragoman` | Agent dispatch name |
| `DRAGOMAN_CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed dashboard origins |

## Data and retention

Everything is stored in `dragoman.db` (gitignored):

- `operator_settings` — one row: your name, timezone, and the two languages.
- `calls` — one row per call, snapshotting the settings used at the time.
- `transcript_lines` — original and translated lines for the live and saved
  transcript.
- `appointments` — your record of what was agreed on the call. There is no
  availability table: the agent never owns the other party's diary.

Expired calls are purged at startup, hourly, and before the history API returns
data. Set `DRAGOMAN_CALL_RETENTION_DAYS=0` to keep calls indefinitely.

## Design notes

- **Custom topics, never `lk.chat`.** On a call, `lk.chat` is the receptionist's
  channel; your text there would corrupt the conversation history.
- **Dispatch carries the request.** The backend mints the operator token with
  what you want as explicit agent-dispatch metadata (the `brief` field in the
  API); the agent reads it from job context. No shared global state.
- **The agent listens to a named callee.** Dispatch metadata also carries
  `callee_identity`, so the session binds to the intended participant instead of
  whoever joined the room first. Locally it points at you; telephony points it
  at the SIP participant.
- **The provider is only a trunk.** Dragoman never imports a carrier SDK. The
  agent asks LiveKit SIP to create a participant; the trunk ID is the whole
  provider boundary.
- **Voice instructions use a second speech-to-text model.** The session's main
  model is streaming the receptionist in the call language, so your clips are
  transcribed separately in your language.
- **Translation is fire-and-forget.** A dropped translation never breaks a call.
- **The agent never offers times.** It asks for availability and records only a
  time the other party actually said out loud.
- **No audio storage.** Only call metadata, transcripts, and the resulting
  booking. The demo video is a separate recording.

## Tests

```bash
(cd agent && uv run pytest)                       # agent: config, prompts, routes
(cd backend && PYTHONPATH=. uv run pytest)        # backend: settings, history
(cd frontend && npm run build)                    # type-check + production build
```

## Future ideas

Not required for the current milestone; these are post-MVP improvements.

- **Real PSTN validation** — deferred. The provider-agnostic SIP path and a
  local Asterisk rig are implemented and verified, but a Telnyx trial returned
  `SIP 503 No Routes Found` when calling a German mobile. Finish this with a paid
  account and a provider-owned number (ideally German), or another SIP provider;
  see [docs/telephony.md](docs/telephony.md). A German number for arbitrary
  business calls also needs a paid account and KYC.
- **Voicemail / AMD** — a voicemail answers with `200 OK` and currently looks
  like a live call. Add answering-machine detection and a clear outcome.
- **DTMF / IVR** — the agent can talk to a human but cannot navigate a phone
  menu yet.
- **`sipp` scenarios** — automate busy, no-answer and rejection tests in CI.
- **Personal calendar integration** — push booked appointments to a real
  calendar (Google Calendar, Cal.com, or similar) instead of only the local
  SQLite `appointments` table.

## License

MIT. See [LICENSE](LICENSE).

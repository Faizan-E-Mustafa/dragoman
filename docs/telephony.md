# Dragoman Telephony: Concepts, Architecture, and Provider-Agnostic Plan

**Status:** implemented through phase 4. Phase 5 (real PSTN with Telnyx) is
deferred: the code is complete, but a trial account could not route German
termination.

**Last updated:** 2026-12-14  
**Scope:** outbound calls only. Provider-agnostic first, Telnyx later.

---

## Implementation status

| Phase | Status |
|---|---|
| 1. Config gating, token grants, metadata | implemented |
| 2. Agent dialer, status, hang-up, cleanup | implemented |
| 3. Frontend listen-only mode and dial status | implemented |
| 4. Local Asterisk rig and tests | implemented; verified end to end on Docker Desktop/WSL |
| 5. Real PSTN with Telnyx | deferred; trial routing blocked |

### Verified locally

- Docker Desktop + WSL, with `infra/docker-compose.telephony.yml`.
- Echo test (`600`): agent status went `dialing` → `active`; two-way RTP
  packets were observed in the LiveKit SIP statistics; the agent transcript
  contained both an agent and a callee line; ending the call left Asterisk with
  `0 active channels`.
- No-softphone test (`100`): Asterisk returned `404 Not Found`; the agent
  published `failed` with outcome `rejected`, and the call row was stored as
  `failed`.
- A recorded-prompt call (`700`) also reached `active`.

## Quick start

### Local test mode (no carrier, no phone)

Nothing changes: leave `DRAGOMAN_SIP_TRUNK_ID` empty and run
`./scripts/dev.sh`. The operator's browser is the receptionist.

### Local SIP rig (no carrier, real SIP and RTP)

```bash
# Linux + Docker Compose. Starts Redis, LiveKit, LiveKit SIP and Asterisk,
# creates a local outbound trunk, then starts the normal Dragoman stack.
./scripts/telephony-dev.sh
```

In the dashboard use `600` as the practice phone to hear the echo test without
a softphone, or `100` after registering a softphone (Linphone/Zoiper) to
Asterisk at `127.0.0.1:5060` with username `100` and password `100`. The dial
plan also routes `700` to a prompt and `800` to voicemail.

### Real phone instead of local

Create a stored outbound trunk in LiveKit (Telnyx, Twilio, or any SIP provider),
then set both values in `agent/.env.local` and restart:

```dotenv
DRAGOMAN_CALLEE_MODE=telephony
DRAGOMAN_SIP_TRUNK_ID=ST_...
```

Verify the effective mode before calling:

```bash
curl -s http://127.0.0.1:8000/api/health
```

Expect `"callee_mode": "telephony"` and `"telephony_implemented": true`. An
empty trunk ID forces local mode. To switch back, set
`DRAGOMAN_CALLEE_MODE=local` (or clear the trunk ID) and restart.

No code changes are needed. The provider lives entirely in the trunk.

---

## 0. Decisions at a glance

1. **Telephony is a LiveKit SIP participant, not a provider SDK integration.** The app must not contain Telnyx, Twilio, Plivo or sipgate code.
2. **The provider boundary is an outbound SIP trunk configured in LiveKit.** Dragoman only knows a trunk ID. Switching providers means creating a different trunk and changing one environment value.
3. **The agent dials, not the backend.** The agent is guaranteed to be in the room, can wait for the answer, can bind the session to the phone participant, and can report dial failures to the operator.
4. **The operator becomes listen-only in telephony mode.** The browser must not publish a microphone track; otherwise the phone participant hears the operator. Typed and spoken instructions continue to work over LiveKit data/byte streams.
5. **Empty trunk ID means telephony is off.** Local test mode remains the default and must keep working exactly as it does today.
6. **Test in layers:** mocked SIP API → local Asterisk + softphone/`sipp` → Telnyx trial calling your own phone → paid provider for arbitrary destinations.
7. **First real PSTN test:** Telnyx trial, calling your own verified mobile. Telnyx is only a test trunk here, not a commitment.
8. **Out of scope for phase 1:** inbound calls, transfers, recording, voicemail/AMD detection, DTMF/IVR navigation, multi-provider routing, number purchasing, billing.

---

## 1. Vocabulary

| Term | Meaning | Relevance here |
|---|---|---|
| **PSTN** | Public Switched Telephone Network, the ordinary phone network. | The dental practice is on the PSTN. |
| **VoIP** | Voice over IP. A phone call carried as IP packets. | LiveKit and the agent are VoIP. |
| **SIP** | Session Initiation Protocol. Signalling: invite, ring, answer, hang up. | The language LiveKit SIP speaks to the carrier. |
| **RTP** | Real-time Transport Protocol. Carries the audio. | Separate from SIP; explains one-way audio. |
| **SDP** | Session Description Protocol. Describes codecs and media addresses inside SIP. | Where the “send audio here” address lives. |
| **Codec** | Audio compression format, e.g. G.711, Opus. | LiveKit transcodes between WebRTC and telephony. |
| **E.164** | International phone number format: `+49 30 123456`. | What the carrier expects. |
| **DID** | Direct Inward Dialing number. A phone number routed to you. | Your caller ID / inbound number. |
| **Caller ID / CLI** | The number presented to the callee. A claim, not authentication. | Must be owned or verified by the trunk provider. |
| **Trunk** | A logical line between a phone system and a carrier. Carries many calls. | The only provider-specific object Dragoman needs. |
| **Outbound trunk** | A trunk used to place calls from your system to the PSTN. | What Dragoman uses. |
| **Inbound trunk** | A trunk used to receive calls from the PSTN. | Not needed for phase 1. |
| **PBX** | Private Branch Exchange, an office phone system. | LiveKit + the agent effectively replace it. |
| **Dispatch rule** | LiveKit rule that maps an inbound call to a room. | Not needed for outbound. |
| **SIP participant** | A LiveKit participant whose audio is bridged from SIP/RTP. | The phone callee. |
| **AMD** | Answering Machine Detection. Distinguishes a human from voicemail. | Phase 2. |

---

## 2. How a phone call actually works

### 2.1 Two networks

A traditional phone call starts on the **PSTN**. A VoIP call starts as IP packets. A carrier bridges the two: it receives a SIP call from your system and terminates it on the PSTN, or receives a PSTN call and originates a SIP call to you.

Dragoman only needs the outbound direction:

```
Dragoman/LiveKit ──SIP/RTP──► carrier ──PSTN──► phone
```

### 2.2 Signalling and media are separate

This is the most important telephony concept:

- **SIP is signalling.** It carries the `INVITE`, the ringing indication, the answer, and the `BYE`.
- **RTP is media.** It carries the audio packets.
- **SDP is the negotiation.** It travels inside SIP and says “I support these codecs, send audio to this IP and port.”

A call can be fully “connected” in SIP and still have no audio. That is the classic **one-way audio** or **no audio** failure: signalling worked, but the RTP path did not. Common causes are NAT, firewall rules, a private IP in SDP, or mismatched codecs.

### 2.3 Call lifecycle

A simplified outbound call:

| Step | SIP message / code | Meaning |
|---|---|---|
| 1 | `INVITE` | “I want to call this number.” |
| 2 | `100 Trying` | The carrier received the request. |
| 3 | `180 Ringing` | The destination phone is ringing. |
| 4 | `183 Session Progress` | Early media; may carry ringback or an announcement. |
| 5 | `200 OK` | The call was answered. |
| 6 | `ACK` | The caller acknowledges. |
| 7 | RTP flows | Two-way audio. |
| 8 | `BYE` | One side hangs up. |

Important cases:

- **Busy** — typically `486 Busy Here`.
- **No answer** — `480 Temporarily Unavailable` or `408 Request Timeout` after the ringing timeout.
- **Rejected** — `403 Forbidden`, often authentication, caller ID, geo-permission or billing.
- **Carrier failure** — `5xx`.
- **Voicemail** — answers with `200 OK`, exactly like a human. “Answered” does not mean “a person answered.”

### 2.4 Numbers and identities

- **E.164** is the canonical format, including the leading `+`.
- A **DID** is a number the carrier routes to you.
- **Caller ID** is the number shown to the callee. Carriers verify ownership; STIR/SHAKEN is the anti-spoofing framework. You cannot arbitrarily present any number.
- A **SIP URI** looks like `sip:user@host`. LiveKit can dial a phone number or a SIP URI. Local test rigs often use SIP URIs or extension numbers.

### 2.5 What a trunk is

A trunk is a business line between your phone system and the carrier. It has:

- an **address** (the carrier’s SIP endpoint, e.g. `sip.telnyx.com`),
- **authentication** (username/password or IP allowlist),
- one or more **numbers** (caller IDs / DIDs),
- a **destination country** for routing,
- optional transport and media settings.

**Outbound trunk** = you initiate calls to the PSTN.  
**Inbound trunk** = the carrier sends calls to you.  
Dragoman only needs an outbound trunk.

### 2.6 Why calls fail

| Symptom | Likely cause |
|---|---|
| `403 Forbidden` | Wrong trunk credentials, unverified caller ID, country not enabled, billing block. |
| `404 Not Found` | Wrong trunk address or destination format. |
| `486 Busy` | Callee is busy. |
| `480` / `408` | No answer within the ringing timeout. |
| Connected, no audio | RTP blocked, private IP in SDP, NAT/firewall, codec mismatch. |
| One-way audio | Usually the same media-path problem, often on self-hosted SIP. |
| Call goes to voicemail | `200 OK` from the carrier; needs AMD to detect. |
| IVR menu unreachable | The agent needs DTMF; speech alone is not enough. |
| Caller ID not shown | Number not verified/owned, or destination carrier blocks presentation. |

---

## 3. LiveKit’s telephony model

### 3.1 Room and participants

A LiveKit **room** is a WebRTC media session. Participants publish and subscribe to audio/video/data tracks. The agent is a participant. The operator’s browser is a participant. A phone caller can also be a participant.

### 3.2 SIP participant

A **SIP participant** is a normal LiveKit participant whose audio is bridged from SIP/RTP by the LiveKit SIP service. The agent does not need a separate phone integration: it sees another participant with an identity, metadata and audio track.

### 3.3 LiveKit SIP service

**LiveKit SIP** is a separate service that:

- speaks SIP to the carrier,
- converts between SIP/RTP and WebRTC,
- creates/removes SIP participants in rooms,
- exposes the `CreateSIPParticipant` API,
- tracks call status in participant attributes.

```
phone ──PSTN──► carrier ──SIP/RTP──► LiveKit SIP ──WebRTC──► LiveKit room
                                                                  ▲
                                                              agent + operator
```

### 3.4 Cloud vs self-hosted

| Deployment | What you run | Trade-off |
|---|---|---|
| **LiveKit Cloud** | LiveKit Cloud includes the SIP service. | Easiest. No Redis/public-IP work. SIP minutes are metered. |
| **Self-hosted** | `livekit-server` + `livekit/sip` + Redis + a public IP. | Full control, more ops. SIP service must be reachable by the carrier; RTP ports must be open. |

The local end-to-end test rig needs **self-hosted** LiveKit SIP, because a cloud SIP service cannot reach an Asterisk instance on your laptop’s private network.

### 3.5 Trunks

A trunk is a long-lived LiveKit object:

- **Stored trunk:** create once in LiveKit (dashboard, CLI or API), reference it by ID. Recommended.
- **Inline trunk:** pass the provider config with each call. Useful for multi-tenant systems; unnecessary here.

Dragoman should use a **stored outbound trunk** and only know its ID. Provider credentials stay in LiveKit, not in the Dragoman codebase.

### 3.6 Creating an outbound call

The primitive is `CreateSIPParticipant`:

```python
info = await ctx.api.sip.create_sip_participant(
    api.CreateSIPParticipantRequest(
        room_name=ctx.room.name,
        participant_identity=f"sip-{call_id}",
        participant_name="Receptionist",
        sip_trunk_id=config.SIP_TRUNK_ID,
        sip_call_to=cfg.to_number,
        wait_until_answered=True,
        ringing_timeout=Duration(seconds=45),
        play_dialtone=True,
    )
)
```

Key fields:

- `sip_trunk_id` — the stored outbound trunk.
- `sip_call_to` — E.164 number or SIP URI.
- `participant_identity` — the identity the agent will bind to.
- `wait_until_answered` — return only after answer (including voicemail).
- `ringing_timeout` — max 80 seconds.
- `play_dialtone` — audible dial tone/ringback for participants already in the room.
- `sip_number` — optional caller ID override.

### 3.7 Participant status

LiveKit exposes SIP attributes on the participant, including:

- `sip.callStatus` — e.g. `dialing`, `ringing`, `active`, `hangup`.
- `sip.callStatusCode` — the SIP status code.
- `sip.callError` — error details when applicable.

Phase 1 can publish simple states (`dialing`, `active`, `failed`, `ended`). “Ringing” requires monitoring attributes while the dial request is in flight; it is a phase 2 polish.

### 3.8 What LiveKit does not provide

LiveKit is not a carrier. It does not:

- sell phone numbers (except LiveKit Phone Numbers, currently US-focused),
- perform KYC for German numbers,
- guarantee caller ID presentation,
- bypass carrier fraud controls or trial restrictions.

That is why a provider/trunk still exists. The point is that the provider is replaceable.

---

## 4. Dragoman today

### 4.1 Components

| Component | Responsibility |
|---|---|
| **Frontend** (`frontend/`) | Operator dashboard: New call, Live, History, Appointments, Settings. Joins the LiveKit room, shows transcript, sends typed/spoken instructions. |
| **Backend** (`backend/`) | FastAPI: call records, calendar API, LiveKit operator token, dispatch metadata, health. |
| **Agent** (`agent/`) | LiveKit Agents worker: dials (target), speaks the call language, runs STT/LLM/TTS, translates, writes transcript. |
| **LiveKit server** | Media transport, rooms, participants, agent dispatch. |
| **SQLite** (`dragoman.db`) | Calls, transcript lines, appointments, operator settings. Shared by backend and agent. |

### 4.2 Current local-mode call sequence

1. Operator opens **New call** and submits the brief, company and number.
2. `POST /api/calls` creates a row in `calls` with status `ready`.
3. Backend creates a room name `dragoman-<call_id>`.
4. Backend mints an operator token with explicit agent dispatch metadata.
5. Browser connects to the room with the token; the room is created.
6. LiveKit dispatches the `dragoman` agent into the room.
7. Agent reads `CallConfig` from job metadata.
8. Agent connects, marks the call active, builds models and starts the session.
9. In local mode, the agent binds to the operator as the callee (`participant_identity=operator-<call_id>`).
10. The operator role-plays the receptionist using their browser microphone.
11. Transcript lines are translated to English and published/stored.
12. Typed/spoken instructions go through custom data/byte-stream topics.
13. Hang-up marks the call ended.

### 4.3 Dispatch metadata

The backend puts per-call data into the operator token’s `RoomConfiguration.agents[].metadata`:

- `brief`, `company`, `to_number`, `direction`
- `caller_name`, `timezone`
- `target_language`, `operator_language`
- `call_id`
- `callee_identity`
- `callee_mode`

The agent parses it with `CallConfig.from_job_metadata()`. This avoids shared global state and makes each call self-contained.

### 4.4 Agent binding

`RoomOptions(participant_identity=...)` tells the agent which participant is the callee. In local mode this is the operator. In telephony it must be the SIP participant. If the agent binds to the wrong participant, it listens to the operator (or nobody) instead of the phone.

### 4.5 Transcript, translation and control

Custom topics keep the channels separate:

| Topic | Direction | Purpose |
|---|---|---|
| `operator.control` | operator → agent | Typed commands: say, `/note`, `/end`. |
| `operator.instruction.audio` | operator → agent | Spoken instruction clip (bytes). |
| `operator.instruction.text` | agent → operator | What the agent heard, or an error. |
| `operator.transcript.en` | agent → operator | English transcript line plus original. |

`lk.chat` is deliberately not used: on a call it is the callee’s channel and would corrupt the conversation history.

### 4.6 Current telephony stubs

These already exist but are intentionally disabled:

- `backend/app/config.py`
  - `CALLEE_MODE` from `DRAGOMAN_CALLEE_MODE` (`local` / `telephony`).
  - `TELEPHONY_IMPLEMENTED = False`.
  - `CALLER_ID` from `DRAGOMAN_CALLER_ID`.
- `backend/app/calls.py`
  - `effective_callee_mode()` forces `local` while `TELEPHONY_IMPLEMENTED` is false.
  - `create_call()` sets `callee_identity` to the operator in local mode and empty in telephony mode.
- `backend/app/tokens.py`
  - Operator token currently has `can_publish=True`.
- `frontend/src/views/LiveCall.tsx`
  - Understands `callee_mode`, shows a Telephony badge, and has telephony copy.
  - `LiveKitRoom` currently uses `audio`, so the browser publishes a microphone track in every mode.
- `frontend/src/views/NewCall.tsx`
  - Shows “Telephony isn't connected yet” while `telephony_implemented` is false.
  - Only requires a number once telephony is implemented.

### 4.7 What is missing

- No SIP participant is ever created.
- The agent has no dialer.
- The backend never needs a number because telephony is forced off.
- The operator token is not subscribe-only in telephony mode.
- There is no dial status/error channel.
- Hang-up does not terminate a SIP participant.
- No local SIP test rig.
- No tests for dialing, busy/no-answer, or hang-up.

---

## 5. Target provider-agnostic architecture

### 5.1 Principles

1. **One media path.** The phone is a LiveKit participant; do not add Twilio Media Streams or a second WebRTC pipeline.
2. **No provider SDK.** The app talks to LiveKit, not to Telnyx/Twilio/etc.
3. **Provider credentials live in LiveKit.** Dragoman stores only `DRAGOMAN_SIP_TRUNK_ID`.
4. **Telephony is opt-in.** No trunk ID → local mode, unchanged.
5. **The agent owns the call lifecycle.** Dial, answer, status, hang-up and disconnect handling are in one place.
6. **The operator is an observer and director, not a participant in the phone audio.**

### 5.2 Target topology

```
┌────────────────────┐        ┌────────────────────┐
│ Operator browser   │◄──────►│ LiveKit room       │
│ - listens          │ WebRTC │ - agent            │
│ - sends text/audio │        │ - SIP participant  │
│   instructions     │        │ - operator         │
└────────────────────┘        └─────────┬──────────┘
                                        │ WebRTC
                              ┌─────────▼──────────┐
                              │ LiveKit SIP service│
                              └─────────┬──────────┘
                                        │ SIP/RTP
                              ┌─────────▼──────────┐
                              │ Outbound SIP trunk │
                              │ (any provider)     │
                              └─────────┬──────────┘
                                        │ PSTN
                                   phone callee
```

### 5.3 Responsibilities

| Layer | Responsibility |
|---|---|
| Frontend | Join room, show dial state, listen, send instructions. Never publish mic in telephony mode. |
| Backend | Create call record, room name, token; choose callee mode; expose health; terminate room on explicit hang-up. |
| Agent | Dial SIP participant, report status, bind session, speak/translate, hang up, clean up. |
| LiveKit | Media, room, dispatch, SIP bridge. |
| Trunk | Carrier address, auth, caller ID, PSTN termination. |

### 5.4 Why the agent dials

The backend could call `CreateSIPParticipant` directly, but the agent is the better owner:

- The agent must be in the room before the callee answers, otherwise the first seconds are missed.
- The agent must bind its session to the SIP participant identity.
- The agent can catch `SipCallError`/`ServerError` and publish a useful status.
- The agent can tear down the room when the callee or operator hangs up.
- The backend stays a short-lived HTTP API, not a call-state machine.

The backend still creates the room and token; the agent performs the dial after `ctx.connect()`.

### 5.5 Operator role in telephony

The operator:

- **hears** the agent and the phone participant (`can_subscribe=True`),
- **does not publish** a microphone track (`can_publish=False`),
- **can publish data** for typed instructions and spoken-instruction byte streams (`can_publish_data=True`).

This is essential. If the operator’s mic is published, the phone participant hears the operator as a third voice in the room.

`Hold to speak` still works: the browser captures a clip with `getUserMedia`, sends it as bytes on `operator.instruction.audio`, and the agent transcribes it in the operator’s language. That is data, not a published audio track.

### 5.6 Provider boundary

The contract between Dragoman and any provider is:

```
LiveKit outbound trunk:
  address, auth username/password, numbers, destination_country, transport

Dragoman:
  DRAGOMAN_SIP_TRUNK_ID=<trunk id>
```

Swapping Telnyx → Twilio → sipgate is:

1. Create a new outbound trunk in LiveKit with the new provider’s address and credentials.
2. Change `DRAGOMAN_SIP_TRUNK_ID`.
3. Restart/reload the backend and agent.

No Python, TypeScript or database change.

---

## 6. Target outbound call flow

```mermaid
sequenceDiagram
    actor Operator
    participant Browser
    participant Backend
    participant LiveKit
    participant Agent
    participant SIP as LiveKit SIP
    participant Carrier
    participant Phone

    Operator->>Backend: POST /api/calls (brief, company, number)
    Backend->>Backend: create call row (status=ready)
    Backend->>Backend: choose callee_mode=telephony
    Backend-->>Browser: token + room + callee_identity=sip-<id>
    Browser->>LiveKit: connect (operator, subscribe-only)
    LiveKit->>Agent: dispatch dragoman with metadata
    Agent->>LiveKit: connect
    Agent->>Agent: status=dialing, publish status
    Agent->>SIP: CreateSIPParticipant(trunk, number, identity)
    SIP->>Carrier: INVITE
    Carrier->>Phone: ring
    Phone-->>Carrier: answer (200 OK)
    Carrier-->>SIP: 200 OK
    SIP-->>Agent: SIP participant joined/answered
    Agent->>Agent: status=active
    Agent->>LiveKit: start session bound to sip-<id>
    Agent->>Phone: greeting in target language
    Phone->>Agent: receptionist audio
    Agent->>Browser: English transcript
    Operator->>Browser: typed/spoken instruction
    Browser->>Agent: control / instruction bytes
    Agent->>Phone: speaks instruction in target language
    Phone-->>Agent: hang up
    Agent->>LiveKit: shutdown / delete room
    Agent->>Backend: mark call ended (via SQLite)
```

### 6.1 Happy path details

1. Backend creates the call row with `status="ready"` and `callee_mode="telephony"`.
2. Backend sets `callee_identity=f"sip-{call_id}"` in dispatch metadata.
3. Browser joins. It does **not** request/publish a microphone.
4. Agent joins, reads metadata, publishes `{state:"dialing"}` on `operator.call.status`.
5. Agent calls `CreateSIPParticipant` with `wait_until_answered=True`.
6. On success, agent publishes `{state:"active"}` and starts the session with `participant_identity="sip-<call_id>"`.
7. `on_enter` generates the greeting. The greeting happens after answer, not during ringing.
8. Transcript/translation/control work exactly as in local mode.
9. On hang-up (agent, operator or callee), the agent shuts down the session and deletes the room if telephony is active. Deleting the room drops the SIP participant and sends `BYE` to the carrier.

### 6.2 Failure path

1. Agent publishes `{state:"dialing"}`.
2. `CreateSIPParticipant` raises `SipCallError` or `ServerError`.
3. Agent maps the error:
   - `486` → busy,
   - `480`/`408` → no answer,
   - `403`/`404`/`5xx` → trunk/auth/routing failure,
   - timeout with no SIP status → carrier unreachable.
4. Agent publishes `{state:"failed", code, detail}`.
5. Agent marks the call `failed` with an `outcome`.
6. Agent deletes the room, so the operator UI ends cleanly.
7. The operator sees a clear message, not a silent dead call.

---

## 7. Configuration design

### 7.1 Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `DRAGOMAN_CALLEE_MODE` | `local` | `local` or `telephony`. Keeps local mode explicit. |
| `DRAGOMAN_SIP_TRUNK_ID` | empty | Stored LiveKit outbound trunk ID. Empty disables telephony. |
| `DRAGOMAN_SIP_RINGING_TIMEOUT_S` | `45` | Max ring time; cap at 80. |
| `DRAGOMAN_SIP_MAX_CALL_DURATION_S` | `0` | Optional hard cap; 0 means no extra cap. |
| `DRAGOMAN_SIP_NUMBER` | empty | Optional caller ID override; usually the trunk default. |
| `DRAGOMAN_CALLER_ID` | empty | Display-only caller ID in the UI; not used for signalling. |
| `DRAGOMAN_AGENT_NAME` | `dragoman` | Existing dispatch name. |
| `LIVEKIT_*` | — | Existing LiveKit credentials. |
| `DRAGOMAN_DB` | `dragoman.db` | Existing SQLite path. |

### 7.2 Gating logic

```python
TELEPHONY_IMPLEMENTED = bool(SIP_TRUNK_ID)
```

`effective_callee_mode()`:

```python
return CALLEE_MODE if TELEPHONY_IMPLEMENTED else "local"
```

This means:

- No trunk ID → health says telephony false; backend forces local; New call does not require a number.
- Trunk ID present and `DRAGOMAN_CALLEE_MODE=telephony` → telephony enabled; number required.
- Trunk ID present but `DRAGOMAN_CALLEE_MODE=local` → local testing still works, useful for development.

Do not hardcode `TELEPHONY_IMPLEMENTED = True`. Derive it from configuration.

### 7.3 Stored trunk contract

Create the trunk in LiveKit once:

```json
{
  "trunk": {
    "name": "dragoman-outbound",
    "address": "sip.telnyx.com",
    "numbers": ["+49..."],
    "destination_country": "DE",
    "auth_username": "...",
    "auth_password": "..."
  }
}
```

Then:

```dotenv
DRAGOMAN_CALLEE_MODE=telephony
DRAGOMAN_SIP_TRUNK_ID=ST_...
```

For local Asterisk, the same structure applies with `address="127.0.0.1:5062"`, `numbers=["+4930000000"]`, and no auth. The app does not care that it is Asterisk.

### 7.4 Provider examples

These are trunk configurations, not code paths:

| Provider | Trunk address | Notes |
|---|---|---|
| **Telnyx** | `sip.telnyx.com` | LiveKit-tested. Trial supports SIP outbound to one verified number. |
| **Twilio** | `*.pstn.twilio.com` | LiveKit-tested. Current docs say SIP trunking requires an upgraded account. |
| **Plivo** | `*.zt.plivo.com` | LiveKit-tested, but Professional plan geo-permissions only cover US/India; Germany needs Enterprise. |
| **sipgate trunking** | sipgate-provided SIP endpoint | German provider; business-customer product. Standard SIP, but not on LiveKit’s tested list. |
| **Local Asterisk** | `127.0.0.1:5062` | Test rig only; no PSTN. |

---

## 8. Implementation plan

### Phase 0 — decisions and documentation

- This document.
- Confirm:
  - local rig: Asterisk + softphone for manual, `sipp` for automated;
  - status transport: custom data topic `operator.call.status`;
  - hang-up: backend deletes room for the End button; agent deletes room on shutdown;
  - AMD/voicemail: phase 2.

**Acceptance:** agreed architecture; no code changes.

### Phase 1 — configuration and gating

Files:

- `backend/app/config.py`
  - Add `SIP_TRUNK_ID`, `SIP_RINGING_TIMEOUT_S`, `SIP_MAX_CALL_DURATION_S`.
  - Replace `TELEPHONY_IMPLEMENTED = False` with `bool(SIP_TRUNK_ID)`.
  - Validate: telephony mode without trunk → clear error or forced local.
- `backend/app/calls.py`
  - Require `to_number` when telephony is enabled.
  - Set `callee_identity=f"sip-{call_id}"` for telephony, operator identity for local.
  - Include `callee_mode` in metadata.
- `backend/app/tokens.py`
  - `can_publish = callee_mode == "local"`.
  - Keep `can_publish_data=True`, `can_subscribe=True`.
- `agent/dragoman_agent/brief.py`
  - Add `callee_mode: str = "local"` to `CallConfig`.
  - Ensure `from_job_metadata()` keeps it.
- Tests:
  - no trunk → local mode, no number required;
  - trunk + telephony → number required, token cannot publish audio;
  - trunk + local → local still works;
  - metadata contains `sip-<call_id>` identity.

**Acceptance:** all existing tests pass; local mode unchanged; health reflects configuration.

### Phase 2 — dialer and agent lifecycle

New file: `agent/dragoman_agent/dialer.py`

```python
@dataclass
class DialResult:
    identity: str
    status: str
    code: str = ""
    detail: str = ""

async def dial_callee(ctx, cfg: CallConfig) -> DialResult:
    ...
```

Responsibilities:

- Build `CreateSIPParticipantRequest`.
- Use `wait_until_answered=True`.
- Catch `api.SipCallError` and `api.ServerError`.
- Map SIP codes to human-readable states.
- Publish `operator.call.status`.
- Return the SIP identity.

Changes in `agent/dragoman_agent/agent.py`:

- After `ctx.connect()` and before `session.start()`:
  - if `cfg.callee_mode == "telephony"`:
    - publish `dialing`;
    - `await dial_callee(ctx, cfg)`;
    - on failure: publish `failed`, mark call failed, `await ctx.delete_room()`, return;
    - on success: publish `active`; set `start_kwargs["room_options"] = RoomOptions(participant_identity=result.identity)`.
- Mark the call active after answer, not merely after `ctx.connect()`.
- `ctx.add_shutdown_callback`: if telephony, delete the room.
- Room event `participant_disconnected`: if the disconnected identity is the SIP identity, `session.shutdown()`.
- `EndCallTool` and `/end` already call `session.shutdown()`; the shutdown callback handles the room deletion.

Changes in `agent/dragoman_agent/control.py`:

- Add `STATUS_TOPIC = "operator.call.status"`.
- Add `publish_status(room, state, code="", detail="")`.
- No change to command grammar.

Database:

- Add `callstore.mark_call_status(db_path, call_id, status, outcome="")`, or extend the existing functions.
- Statuses: `ready`, `dialing`, `active`, `ended`, `failed`.
- `outcome` stores `busy`, `no_answer`, `trunk_error`, etc.

**Acceptance:** with a local trunk, the agent dials Asterisk, binds to the SIP identity, speaks, and terminates on hang-up. With a bad trunk, the UI shows a failure and the call row is `failed`.

### Phase 3 — frontend

Files:

- `frontend/src/views/LiveCall.tsx`
  - `audio={calleeMode === 'local'}`.
  - Hide the mic toggle in telephony mode; show “Listen only”.
  - Subscribe to `operator.call.status` and render dialing/active/failed/ended.
  - Keep `Hold to speak`; it sends bytes and does not publish a track.
- `frontend/src/lib/types.ts`
  - Add `CallStatus` type and status payload.
- `frontend/src/views/NewCall.tsx`
  - Number required only when `telephony_implemented`.
  - Remove the “not connected” notice when true.
- `frontend/src/views/Settings.tsx`
  - Caller ID display remains read-only.

**Acceptance:** telephony call shows “Dialing…”, then “In call”; failure shows busy/no-answer/trunk error; operator cannot accidentally publish mic.

### Phase 4 — local end-to-end rig and tests

- Add `infra/sip.yaml` and a local compose setup (see §9).
- Add a `scripts/telephony.sh` or documented commands to start Redis, LiveKit SIP, Asterisk and a softphone.
- Add tests:
  - `dialer` request construction;
  - SIP error mapping;
  - token grants;
  - metadata/gating;
  - hang-up deletes room (mock).
- Manual scenarios:
  - answer;
  - reject/busy;
  - no answer;
  - callee hangs up;
  - operator hangs up;
  - agent `/end`;
  - bad trunk credentials.

**Acceptance:** end-to-end voice call to a softphone works with no carrier account.

### Phase 5 — real PSTN test

- Telnyx trial:
  - verify own mobile;
  - create SIP connection and outbound voice profile;
  - create LiveKit outbound trunk;
  - set `DRAGOMAN_SIP_TRUNK_ID`;
  - call own mobile.
- Verify:
  - audio both directions;
  - agent greeting after answer;
  - transcript and translation;
  - hold-to-speak instruction reaches the phone;
  - hang-up drops the PSTN call;
  - busy/no-answer behavior if reproducible.
- Later:
  - decide production provider;
  - handle voicemail/AMD, IVR/DTMF, call duration caps, caller ID.

**Acceptance:** one real outbound call to your own phone with the full Dragoman pipeline.

---

## 9. Local end-to-end test rig without a provider

### 9.1 Goal

Test as much of the real path as possible without a carrier:

- LiveKit SIP service and a real outbound trunk;
- real SIP `INVITE`/`200 OK`/`BYE`;
- real RTP audio;
- agent binding to the SIP participant;
- operator listen-only mode;
- transcript, translation, control and hang-up.

What it cannot test: carrier authentication, KYC, real caller ID presentation, PSTN routing, provider-specific quirks.

### 9.2 Topology

```
LiveKit server :7880   (published to the host)
Redis          :6379   (internal compose network)
LiveKit SIP    :5062   (shares LiveKit's namespace), RTP 10000-10099
Asterisk       :5060   (shares LiveKit's namespace), RTP 10100-10199
Softphone      registers to Asterisk through the published 5060 port
```

The SIP service and Asterisk use `network_mode: service:livekit`, so they share
LiveKit's network namespace. That makes `127.0.0.1` work between them on both
native Linux and Docker Desktop/WSL. LiveKit publishes all the relevant ports,
including SIP and Asterisk's ports, because those services share its namespace.
Do not overlap SIP/RTP ports.

### 9.3 Components

1. **Redis** — required by LiveKit SIP and LiveKit server for RPC/session state.
2. **LiveKit server** — local dev server, `devkey`/`secret`; started with
   `--node-ip 127.0.0.1` so the browser uses the published UDP range.
3. **LiveKit SIP** — image `livekit/sip`; config:
   ```yaml
   api_key: devkey
   api_secret: secret
   ws_url: ws://127.0.0.1:7880
   redis:
     address: redis:6379
   sip_port: 5062
   rtp_port: 10000-10099
   use_external_ip: false
   health_port: 8092
   ```
4. **Asterisk** — PJSIP endpoint for the softphone; dialplan extension `100` rings the softphone; `600` is an echo test, `700` a prompt, and `800` voicemail. The `100` endpoint uses `media_address=127.0.0.1` and `direct_media=no`, so RTP goes through the published ports instead of the container IP.
5. **Softphone** — Linphone/Zoiper on the desktop or phone, registered to Asterisk. For a same-host softphone use `127.0.0.1:5060`, UDP, username `100`, password `100`, with TLS/SRTP off. For a softphone on another device, change `media_address` to the host's LAN address.

### 9.4 LiveKit outbound trunk for the rig

Create a stored outbound trunk:

```json
{
  "trunk": {
    "name": "local-asterisk",
    "address": "127.0.0.1:5060",
    "numbers": ["+4930000000"],
    "destination_country": "DE"
  }
}
```

Then set:

```dotenv
DRAGOMAN_CALLEE_MODE=telephony
DRAGOMAN_SIP_TRUNK_ID=ST_...
```

For the call destination, enter the Asterisk extension directly: `600` for the echo test, `700` for a prompt, or `100` once the softphone is registered. The trunk points at Asterisk, and the identify rule selects the `from-livekit` context, so the extension is routed by the dial plan. No E.164 number is required for the rig.

### 9.5 Test scenarios

| Scenario | How | Expected |
|---|---|---|
| Answer | Softphone answers extension 100 | Agent greeting is heard; transcript appears. |
| Busy | Softphone rejects / Asterisk returns 486 | UI shows busy; call row `failed`. |
| No answer | Softphone not answered for timeout | UI shows no answer; call row `failed`. |
| Callee hangs up | Softphone ends the call | Agent session ends; room cleans up. |
| Operator hangs up | Click End call | Backend deletes room; SIP call drops. |
| Agent `/end` | Type `/end` | Agent shuts down; SIP call drops. |
| Bad credentials | Wrong trunk auth | `403`; UI shows trunk error. |
| Voicemail | Asterisk voicemail extension | Phase 1: treated as answered; phase 2: AMD. |
| IVR/DTMF | Asterisk IVR | Phase 2: requires DTMF support. |

### 9.6 Softphone pass (optional, recommended)

This is the closest local rehearsal with a human voice.

1. Run `./scripts/telephony-dev.sh`.
2. Install Linphone or Zoiper on the same machine.
3. Register to Asterisk:
   - Server/domain: `127.0.0.1`
   - Port: `5060`
   - Transport: UDP
   - Username: `100`
   - Password: `100`
   - TLS and SRTP: off
4. Confirm registration:
   ```bash
   docker compose -f infra/docker-compose.telephony.yml exec asterisk \
     asterisk -rx "pjsip show contacts"
   ```
   The contact should show username `100`.
5. In the dashboard, use practice number `100`.
6. Answer on the softphone and speak normally. The agent should reply in the
   call language and the English transcript should appear.
7. Do **not** hold *Talk* and speak into the browser mic. The softphone should
   not hear you. Then hold *Talk*, speak an instruction, and release; the agent
   should say it on the call.
8. Hang up on the softphone. The dashboard should end the call, the SIP leg
   should drop, and Asterisk should show `0 active channels`.

If registration fails, check that UDP `5060` is published and allowed through
the host firewall. If audio is one-way, check UDP `10100-10199` and the
`media_address` setting in `infra/asterisk/pjsip.conf`.

### 9.7 `sipp` for automation

For CI and deterministic signalling tests, use `sipp` as a UAS:

- respond `200 OK` with an RTP echo/PCAP;
- respond `486` for busy;
- respond `480`/`408` for no answer;
- verify the agent publishes the right status and cleans up.

`sipp` is better than Asterisk for asserting exact SIP behaviour; Asterisk + softphone is better for human audio tests.

### 9.8 Limitations

- No PSTN; the “callee” is a softphone, an echo test or a prompt.
- No carrier authentication or KYC.
- No real caller ID presentation.
- No real mobile network behavior/latency.
- Self-hosted SIP needs Redis and correct RTP ports; it is more ops than LiveKit Cloud.

---

## 10. Real PSTN test with Telnyx

### 10.1 Why Telnyx for the first test

- It supports SIP trunking on a trial account.
- It is on LiveKit’s tested-provider list.
- Trial outbound is limited to one verified number — exactly what you need to call your own phone.
- You do not need to buy a German number for the first test; verify your own mobile and use it as caller ID.

### 10.2 Steps

1. Create a Telnyx trial account. Use your own name/project as the organization.
2. Verify your mobile under **Verified Numbers**.
3. Create a SIP Connection with username/password authentication.
4. Create an Outbound Voice Profile; allow Germany.
5. Create a LiveKit outbound trunk pointing at `sip.telnyx.com` with those credentials; use your verified mobile as the caller ID.
6. Set `DRAGOMAN_SIP_TRUNK_ID`.
7. Call your own mobile.

### 10.3 Trial limits

- Outbound only to the verified number.
- 10 minutes per call.
- 2 concurrent outbound calls.
- One verified number at a time.
- Trial credit and limits can change.
- Telnyx may require a non-free email and KYC; if signup blocks you, use a paid Twilio account as the fallback.

**Observed during this project:** a Telnyx trial with a verified German mobile as
both destination and caller ID reached Telnyx, but German termination returned
`SIP 503 No Routes Found` (`PE1`). This is consistent with Telnyx's
international caller-ID/routing restrictions: a trial account and a
non-Telnyx caller ID are not enough. A paid account plus a Telnyx-owned number
(ideally German) is the expected fix. Phase 5 is deferred for now, so this is
documented rather than fixed in code.

### 10.4 What this proves

- real carrier authentication;
- real PSTN routing;
- real caller ID behaviour;
- real mobile audio and latency;
- full Dragoman pipeline.

### 10.5 What it does not prove

- calling an arbitrary business;
- IVR/DTMF navigation;
- voicemail detection;
- production number reputation;
- billing/scale.

---

## 11. Failure handling matrix

| Failure | Detection | Agent action | UI | DB |
|---|---|---|---|---|
| No trunk configured | config | Stay local | Telephony off | — |
| Missing/invalid number | backend validation | Reject request | Form error | No row |
| Bad trunk auth | `SipCallError` 403 | Publish failed | “Trunk authentication failed” | `failed` / `trunk_error` |
| Country blocked | `SipCallError` 403 | Publish failed | “Destination not allowed” | `failed` / `geo_blocked` |
| Busy | `SipCallError` 486 | Publish failed | “Busy” | `failed` / `busy` |
| No answer | `SipCallError` 480/408 | Publish failed | “No answer” | `failed` / `no_answer` |
| Trunk 5xx | `SipCallError` 5xx | Publish failed | “Carrier error” | `failed` / `trunk_error` |
| Timeout, no SIP code | `ServerError`/timeout | Publish failed | “Could not reach carrier” | `failed` / `unreachable` |
| Voicemail | `200 OK` | Start session (phase 1) | In call | `active` |
| Callee hangs up | participant disconnected | Shutdown | Ended | `ended` |
| Operator hangs up | API `/end` | Backend deletes room | Ended | `ended` |
| Agent `/end` | control | Shutdown | Ended | `ended` |
| One-way audio | user report | none | Warning | `active` |
| Agent crash | LiveKit disconnect | Backend cleanup | Ended/failed | `failed` |

---

## 12. Security, privacy and compliance

### 12.1 Operator isolation

- Telephony operator token: `can_publish=False`, `can_publish_data=True`, `can_subscribe=True`.
- Frontend `LiveKitRoom` must not enable `audio` in telephony mode.
- Hide the mic toggle in telephony mode.
- `Hold to speak` uses `getUserMedia` but sends bytes; it must never publish a track.

### 12.2 Secrets

- Provider credentials live in the LiveKit trunk, not in `agent/.env.local` or the repo.
- LiveKit API key/secret remain in `agent/.env.local`.
- `.env.local` is gitignored.
- Do not log SIP credentials or full INVITE headers.

### 12.3 Transcripts and retention

- No audio is stored.
- Transcripts are stored in SQLite and purged after `DRAGOMAN_CALL_RETENTION_DAYS` (default 7).
- Telephony does not change the retention model.

### 12.4 Caller ID and disclosure

- The agent’s first line already discloses that it is an AI calling on the caller’s behalf. Keep this mandatory.
- Caller ID must be a number the trunk owns or verifies. Do not spoof.
- STIR/SHAKEN and destination-carrier policies may still block or label calls.

### 12.5 Legal

- Test with your own phone or a consenting recipient.
- Unsolicited automated calls are regulated in Germany/EU; the provider’s terms also prohibit abuse.
- For production, review consent, recording, GDPR and telecommunications rules.

---

## 13. Test plan

### 13.1 Unit

- Config gating: no trunk → local; trunk + telephony → telephony; trunk + local → local.
- Token grants: local can publish; telephony cannot publish audio but can publish data.
- Metadata: `callee_identity=sip-<call_id>` in telephony.
- Dialer request: correct trunk ID, number, identity, timeout.
- Error mapping: 486 → busy, 480/408 → no answer, 403 → auth/geo, 5xx → trunk.
- Hang-up: room deletion called in telephony, not in local.
- Call store: status transitions.

### 13.2 Integration (local rig)

- Answer and two-way audio.
- Busy, no answer, callee hang-up.
- Operator End call.
- Agent `/end`.
- Bad credentials.
- Voicemail (expected phase-1 behavior).
- Operator instruction reaches the softphone.
- Transcript stored.

### 13.3 Real PSTN (Telnyx trial)

- Call own mobile.
- Greeting after answer.
- Two-way audio.
- Transcript/translation.
- Hold-to-speak.
- Hang-up drops the call.
- Caller ID presentation.
- Error mapping if a call fails.

### 13.4 Regression

- Local mode still works without any trunk.
- Existing agent/backend/frontend tests pass.
- Frontend build passes.
- No provider names in code or config schema.

---

## 14. Decisions made

1. **Local rig:** Asterisk + softphone is the manual rig. `sipp` is the intended automation addition, but no `sipp` scenario is committed yet.
2. **Status transport:** `operator.call.status` plus SQLite status (`ready`, `dialing`, `active`, `ended`, `failed`).
3. **Hang-up ownership:** the backend deletes the room on the End button; the agent deletes the room on shutdown; a SIP participant disconnect also shuts the session down.
4. **Voicemail/AMD:** deferred. A voicemail answers with `200 OK` and is treated as a live call for now.
5. **DTMF/IVR:** deferred. The local Asterisk rig has an echo test and voicemail box, but no agent-side DTMF flow.
6. **Production provider:** still open. The code does not depend on it.
7. **Cloud vs self-hosted for production:** LiveKit Cloud is simpler; self-hosted is for the local rig and full control.

Still open:

- Add `sipp` scenarios for CI.
- Add AMD/voicemail handling.
- Add DTMF/IVR support.
- Pick and test a production provider.

---

## 15. Glossary of files and symbols

| Path | Role |
|---|---|
| `backend/app/calls.py` | `POST /api/calls`, health, end call, callee mode. |
| `backend/app/config.py` | Backend env and validation; telephony flag. |
| `backend/app/tokens.py` | Operator LiveKit token and dispatch metadata. |
| `backend/app/db.py` | Calls, settings, transcripts, appointments. |
| `agent/dragoman_agent/agent.py` | Agent entrypoint, session wiring, dial lifecycle, shutdown. |
| `agent/dragoman_agent/dialer.py` | Provider-agnostic `CreateSIPParticipant` call and SIP error mapping. |
| `agent/dragoman_agent/brief.py` | `CallConfig`, prompt construction. |
| `agent/dragoman_agent/control.py` | Operator topics, instructions, transcript publishing. |
| `agent/dragoman_agent/callstore.py` | Transcript/status writes from the agent. |
| `agent/dragoman_agent/providers.py` | STT/LLM/TTS wiring. |
| `agent/dragoman_agent/translation.py` | Target language → English. |
| `agent/dragoman_agent/tools.py` | Booking tools. |
| `frontend/src/views/LiveCall.tsx` | Live room, transcript, controls, mic, dial status. |
| `frontend/src/views/NewCall.tsx` | Call form and telephony gating. |
| `frontend/src/lib/types.ts` | `CallToken`, `HealthInfo`, status types. |
| `infra/livekit.yaml` | Local LiveKit config without Redis. |
| `infra/livekit-sip.yaml` | Local LiveKit config with Redis, for the SIP rig. |
| `infra/sip.yaml` | LiveKit SIP service config. |
| `infra/asterisk/` | PJSIP, dialplan, RTP and voicemail config for the test PBX. |
| `infra/docker-compose.telephony.yml` | Redis + LiveKit + LiveKit SIP + Asterisk. |
| `scripts/telephony-dev.sh` | One-command local SIP rig + Dragoman stack. |
| `scripts/create_local_trunk.py` | Creates/reuses the local Asterisk outbound trunk. |
| `scripts/dev.sh` | Starts LiveKit/backend/agent/frontend; `--no-livekit` for the rig. |

---

## 16. References

- LiveKit telephony overview: <https://docs.livekit.io/telephony/>
- LiveKit outbound calls: <https://docs.livekit.io/telephony/making-calls/outbound-calls/>
- LiveKit outbound trunk: <https://docs.livekit.io/telephony/making-calls/outbound-trunk/>
- LiveKit SIP API: <https://docs.livekit.io/reference/telephony/sip-api/>
- LiveKit self-hosted SIP: <https://github.com/livekit/sip>
- Telnyx trial limits: <https://developers.telnyx.com/docs/account-setup/levels-and-capabilities/trial>
- Telnyx verified numbers: <https://support.telnyx.com/en/articles/6988813-verified-numbers>
- Twilio SIP trunking limits: <https://www.twilio.com/docs/sip-trunking/scale-and-limits>
- Twilio trial restrictions: <https://www.twilio.com/docs/usage/trials>
- Plivo geo permissions: <https://www.plivo.com/docs/voice/concepts/geo-permissions>
- sipgate trunking: <https://www.sipgate.de/trunking>

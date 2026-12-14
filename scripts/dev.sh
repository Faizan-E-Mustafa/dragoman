#!/usr/bin/env bash
#
# Start every Dragoman service in one terminal and stop them all together
# on Ctrl-C.
#
#   LiveKit server :7880   agent worker   backend API :8000   dashboard :5173
#
# Usage:
#   scripts/dev.sh --profile cloud       # LiveKit Cloud + LiveKit Inference
#   scripts/dev.sh --profile selfhosted  # own LiveKit + Deepgram + OpenRouter
#
# The profile can also come from DRAGOMAN_PROFILE in agent/.env.local.
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# ---- output -----------------------------------------------------------------

if [[ -t 1 ]]; then
  BOLD=$'\e[1m'; DIM=$'\e[2m'; RED=$'\e[31m'; GREEN=$'\e[32m'; RESET=$'\e[0m'
else
  BOLD=; DIM=; RED=; GREEN=; RESET=
fi
info() { printf '%s\n' "${BOLD}$*${RESET}"; }
warn() { printf '%s\n' "${RED}$*${RESET}"; }
die()  { warn "$*"; exit 1; }

# ---- configuration ----------------------------------------------------------

# Reads a value from agent/.env.local without sourcing it (dotenv is not bash).
env_value() {
  local value
  value="$(sed -n "s/^$1=//p" agent/.env.local 2>/dev/null | tail -n1)"
  value="${value%\"}"; value="${value#\"}"
  value="${value%\'}"; value="${value#\'}"
  printf '%s' "$value"
}

# True when the setting is exported or present in agent/.env.local.
have() {
  local name="$1"
  [[ -n "${!name:-}" ]] && return 0
  grep -qE "^${name}=.+" agent/.env.local 2>/dev/null
}

PROFILE="${DRAGOMAN_PROFILE:-}"
NO_LIVEKIT="${DRAGOMAN_NO_LIVEKIT:-0}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --profile)
      [[ $# -ge 2 ]] || die "--profile needs a value (cloud or selfhosted)"
      PROFILE="$2"; shift 2 ;;
    --profile=*)
      PROFILE="${1#*=}"; shift ;;
    --no-livekit)
      NO_LIVEKIT=1; shift ;;
    -h|--help)
      cat <<'EOF'
Usage:
  scripts/dev.sh --profile cloud       # LiveKit Cloud + LiveKit Inference
  scripts/dev.sh --profile selfhosted  # own LiveKit + Deepgram + OpenRouter
  scripts/dev.sh --no-livekit          # do not start a local LiveKit server
                                       # (use when another server, e.g. the
                                       # telephony rig, already runs on 7880)

The profile can also come from DRAGOMAN_PROFILE in agent/.env.local.
EOF
      exit 0 ;;
    *)
      die "unknown argument: $1 (try --help)" ;;
  esac
done

# Fall back to DRAGOMAN_PROFILE in agent/.env.local, then to selfhosted.
if [[ -z "$PROFILE" ]]; then
  PROFILE="$(env_value DRAGOMAN_PROFILE)"
fi
PROFILE="${PROFILE:-selfhosted}"
PROFILE="$(printf '%s' "$PROFILE" | tr '[:upper:]' '[:lower:]')"
case "$PROFILE" in
  cloud|selfhosted) ;;
  *) die "DRAGOMAN_PROFILE must be 'cloud' or 'selfhosted' (got '${PROFILE}')" ;;
esac
export DRAGOMAN_PROFILE="$PROFILE"

# ---- preflight --------------------------------------------------------------
# Fails fast with an actionable message instead of four half-broken services.

if [[ ! -f agent/.env.local ]]; then
  die "agent/.env.local is missing. Run:  cp agent/.env.example agent/.env.local  and fill in the keys."
fi

START_LIVEKIT=0
LIVEKIT_URL_VALUE="${LIVEKIT_URL:-$(env_value LIVEKIT_URL)}"

if [[ "$PROFILE" == "cloud" ]]; then
  have LIVEKIT_URL || die "LIVEKIT_URL is required for the cloud route"
  [[ "$LIVEKIT_URL_VALUE" == wss://* ]] \
    || die "LIVEKIT_URL must start with wss:// for the cloud route (got '${LIVEKIT_URL_VALUE}')"
  have LIVEKIT_API_KEY || die "LIVEKIT_API_KEY is required for the cloud route"
  have LIVEKIT_API_SECRET || die "LIVEKIT_API_SECRET is required for the cloud route"

  export LIVEKIT_URL="$LIVEKIT_URL_VALUE"
  export LIVEKIT_API_KEY="${LIVEKIT_API_KEY:-$(env_value LIVEKIT_API_KEY)}"
  export LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET:-$(env_value LIVEKIT_API_SECRET)}"
else
  have DEEPGRAM_API_KEY || die "DEEPGRAM_API_KEY is required for the selfhosted route"
  have OPENROUTER_API_KEY || die "OPENROUTER_API_KEY is required for the selfhosted route"

  if [[ -z "$LIVEKIT_URL_VALUE" \
        || "$LIVEKIT_URL_VALUE" == ws://localhost* \
        || "$LIVEKIT_URL_VALUE" == ws://127.0.0.1* \
        || "$LIVEKIT_URL_VALUE" == wss://localhost* \
        || "$LIVEKIT_URL_VALUE" == wss://127.0.0.1* ]]; then
    # Local server: start the bundled binary, fall back to LiveKit's dev keys.
    START_LIVEKIT=1
    [[ "$NO_LIVEKIT" == "1" ]] && START_LIVEKIT=0
    export LIVEKIT_URL="${LIVEKIT_URL_VALUE:-ws://localhost:7880}"
    export LIVEKIT_API_KEY="${LIVEKIT_API_KEY:-$(env_value LIVEKIT_API_KEY)}"
    export LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET:-$(env_value LIVEKIT_API_SECRET)}"
    export LIVEKIT_API_KEY="${LIVEKIT_API_KEY:-devkey}"
    export LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET:-secret}"
  else
    # Remote server: assume it is already running.
    have LIVEKIT_API_KEY || die "LIVEKIT_API_KEY is required for a remote LiveKit server"
    have LIVEKIT_API_SECRET || die "LIVEKIT_API_SECRET is required for a remote LiveKit server"
    export LIVEKIT_URL="$LIVEKIT_URL_VALUE"
    export LIVEKIT_API_KEY="${LIVEKIT_API_KEY:-$(env_value LIVEKIT_API_KEY)}"
    export LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET:-$(env_value LIVEKIT_API_SECRET)}"
  fi
fi

command -v uv  >/dev/null || die "uv not found — https://docs.astral.sh/uv/"
command -v npm >/dev/null || die "npm not found"

if [[ "$START_LIVEKIT" == "1" ]]; then
  if [[ -x infra/bin/livekit-server ]]; then
    LIVEKIT_BIN="infra/bin/livekit-server"
  elif command -v livekit-server >/dev/null; then
    LIVEKIT_BIN="livekit-server"
  else
    die "livekit-server not found. Install with:  curl -sSL https://get.livekit.io | bash"
  fi
fi

[[ -d agent/.venv   ]] || die "agent deps missing.   Run:  (cd agent && uv sync)"
[[ -d backend/.venv ]] || die "backend deps missing. Run:  (cd backend && uv sync)"
[[ -d frontend/node_modules ]] || die "frontend deps missing. Run:  (cd frontend && npm install)"

# Refuse to start on top of a half-dead previous run: it looks like "my change
# did nothing" when really an old stack is answering.
if command -v ss >/dev/null; then
  port_busy() {  # port, proto
    local hit
    if [[ "$2" == "udp" ]]; then
      hit="$(ss -lunp 2>/dev/null | grep -E ":${1}\b" || true)"
    else
      hit="$(ss -ltnp 2>/dev/null | grep -E ":${1}\b" || true)"
    fi
    [[ -z "$hit" ]] && return 0
    warn "port ${1}/${2} is already in use — a previous run is probably still alive:"
    printf '  %s\n' "$hit"
    die "stop it first (pkill -f scripts/dev.sh), then retry."
  }
  if [[ "$START_LIVEKIT" == "1" ]]; then
    port_busy 7880 tcp && port_busy 7882 udp
  fi
  port_busy 8000 tcp && port_busy 5173 tcp
fi

# ---- lifecycle --------------------------------------------------------------

pids=()
SHUTTING_DOWN=""

cleanup() {
  SHUTTING_DOWN=1
  trap - EXIT INT TERM
  printf '\n'
  info "Stopping services..."
  for pid in "${pids[@]:-}"; do
    # Kill the whole process group so grandchildren (uv->python, npm->node) go too.
    kill -TERM "-${pid}" 2>/dev/null || kill -TERM "${pid}" 2>/dev/null || true
  done
  sleep 1
  for pid in "${pids[@]:-}"; do
    kill -KILL "-${pid}" 2>/dev/null || true
  done
  wait 2>/dev/null || true
  info "Stopped."
}

trap cleanup EXIT INT TERM HUP QUIT

# Job control: each background job gets its own process group, so killing the
# group reaps its children as well.
set -m

start() {
  local label="$1" dir="$2"; shift 2
  ( cd "$ROOT/$dir" && exec "$@" ) > >(sed -u "s/^/[${label}] /") 2>&1 &
  local pid=$!
  pids+=("$pid")
  printf '%s\n' "${DIM}  started ${label} (pid ${pid})${RESET}"
}

info "Starting Dragoman (${PROFILE})..."
if [[ "$START_LIVEKIT" == "1" ]]; then
  start "livekit" "." "$LIVEKIT_BIN" --dev --bind 127.0.0.1
fi
start "agent"   "agent"    uv run python -m dragoman_agent.agent dev
start "backend" "backend"  uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
start "web"     "frontend" npm run dev

printf '\n'
info "Route:      ${GREEN}${PROFILE}${RESET}  (LiveKit: ${LIVEKIT_URL})"
info "Dashboard:  ${GREEN}http://localhost:5173${RESET}"
info "API:        http://127.0.0.1:8000/api/health"
info "Press Ctrl-C to stop everything."
printf '\n'

# Block until any service exits, then let the EXIT trap stop the rest.
set +e
wait -n
status=$?
set -e

# Ctrl-C (or a TERM) already triggered cleanup — don't report it as a crash.
[[ -n "${SHUTTING_DOWN}" ]] && exit 0

warn "A service exited (status ${status}) — shutting the rest down."

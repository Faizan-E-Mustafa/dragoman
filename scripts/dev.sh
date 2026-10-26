#!/usr/bin/env bash
#
# Start every Behalf service in one terminal and stop them all together
# on Ctrl-C.
#
#   LiveKit server :7880   agent worker   backend API :8000   dashboard :5173
#
# Usage:  scripts/dev.sh
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# ---- configuration ----------------------------------------------------------

# Local dev creds; must match infra/livekit.yaml and backend/app/config.py.
export LIVEKIT_URL="ws://localhost:7880"
export LIVEKIT_API_KEY="devkey"
export LIVEKIT_API_SECRET="secret"

# ---- output -----------------------------------------------------------------

if [[ -t 1 ]]; then
  BOLD=$'\e[1m'; DIM=$'\e[2m'; RED=$'\e[31m'; GREEN=$'\e[32m'; RESET=$'\e[0m'
else
  BOLD=; DIM=; RED=; GREEN=; RESET=
fi
info() { printf '%s\n' "${BOLD}$*${RESET}"; }
warn() { printf '%s\n' "${RED}$*${RESET}"; }
die()  { warn "$*"; exit 1; }

# ---- preflight --------------------------------------------------------------
# Fails fast with an actionable message instead of four half-broken services.

if [[ ! -f agent/.env.local ]]; then
  die "agent/.env.local is missing. Run:  cp agent/.env.example agent/.env.local  and fill in the keys."
fi
# Checks presence only; never echoes the values.
grep -q '^DEEPGRAM_API_KEY=.\+' agent/.env.local \
  || die "DEEPGRAM_API_KEY is empty in agent/.env.local"
grep -q '^OPENROUTER_API_KEY=.\+' agent/.env.local \
  || die "OPENROUTER_API_KEY is empty in agent/.env.local"

command -v uv  >/dev/null || die "uv not found — https://docs.astral.sh/uv/"
command -v npm >/dev/null || die "npm not found"

if [[ -x infra/bin/livekit-server ]]; then
  LIVEKIT_BIN="infra/bin/livekit-server"
elif command -v livekit-server >/dev/null; then
  LIVEKIT_BIN="livekit-server"
else
  die "livekit-server not found. Install with:  curl -sSL https://get.livekit.io | bash"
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
  port_busy 7880 tcp && port_busy 7882 udp && port_busy 8000 tcp && port_busy 5173 tcp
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

info "Starting Behalf..."
start "livekit" "."        "$LIVEKIT_BIN" --dev --bind 127.0.0.1
start "agent"   "agent"    uv run python -m behalf_agent.agent dev
start "backend" "backend"  uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
start "web"     "frontend" npm run dev

printf '\n'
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

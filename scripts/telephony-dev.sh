#!/usr/bin/env bash
#
# Start the local no-carrier telephony rig and the Dragoman stack.
#
#   ./scripts/telephony-dev.sh
#
# It starts Redis, LiveKit, LiveKit SIP and Asterisk in Docker, creates a local
# outbound trunk pointing at Asterisk, then runs scripts/dev.sh without its own
# LiveKit server. Ctrl-C stops everything.
#
# Prerequisite: Docker with the Compose plugin, on Linux (host networking).
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

COMPOSE=(docker compose -f infra/docker-compose.telephony.yml)

if ! command -v docker >/dev/null; then
  echo "docker not found. Install Docker, or run the rig manually (see docs/telephony.md)." >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "docker compose plugin not found." >&2
  exit 1
fi
if [[ ! -f agent/.env.local ]]; then
  echo "agent/.env.local is missing. Create it from agent/.env.example first." >&2
  exit 1
fi

cleanup() {
  trap - EXIT INT TERM
  echo
  echo "Stopping the telephony containers..."
  "${COMPOSE[@]}" down
}
trap cleanup EXIT INT TERM

echo "Starting Redis, LiveKit, LiveKit SIP and Asterisk..."
"${COMPOSE[@]}" up -d

echo -n "Waiting for LiveKit on 127.0.0.1:7880"
for _ in $(seq 1 40); do
  if curl -s http://127.0.0.1:7880 >/dev/null 2>&1; then
    echo " ready."
    break
  fi
  echo -n "."
  sleep 1
done
curl -s http://127.0.0.1:7880 >/dev/null 2>&1 || {
  echo
  echo "LiveKit did not start. Check: ${COMPOSE[*]} logs" >&2
  exit 1
}

echo -n "Waiting for Asterisk on 127.0.0.1:5060"
for _ in $(seq 1 20); do
  if "${COMPOSE[@]}" exec -T asterisk asterisk -rx "core show uptime" >/dev/null 2>&1; then
    echo " ready."
    break
  fi
  echo -n "."
  sleep 1
done

export LIVEKIT_URL="${LIVEKIT_URL:-ws://127.0.0.1:7880}"
export LIVEKIT_API_KEY="${LIVEKIT_API_KEY:-devkey}"
export LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET:-secret}"
export DRAGOMAN_CALLEE_MODE=telephony
export DRAGOMAN_SIP_NUMBER="${DRAGOMAN_SIP_NUMBER:-+4930000000}"

TRUNK_ID="${DRAGOMAN_SIP_TRUNK_ID:-}"
if [[ -z "$TRUNK_ID" ]]; then
  echo "Creating/reusing the local outbound trunk..."
  TRUNK_ID="$(cd backend && uv run python ../scripts/create_local_trunk.py)"
fi
export DRAGOMAN_SIP_TRUNK_ID="$TRUNK_ID"

cat <<EOF

Local telephony rig is up. In the dashboard, use:

  Practice phone:  600   (echo test, no softphone needed)
              or:  100   (registered softphone)

The local trunk sends every call to Asterisk. The dial plan routes:
  100 -> registered softphone
  600 -> echo test
  700 -> recorded prompt
  800 -> voicemail

Register the softphone to Asterisk at 127.0.0.1:5060 with:
  username: 100
  password: 100

Trunk: ${TRUNK_ID}

EOF

scripts/dev.sh --no-livekit --profile selfhosted

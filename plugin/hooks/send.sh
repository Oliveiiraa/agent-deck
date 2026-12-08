#!/bin/sh
# Agent Deck hook: forwards the Claude Code hook event (JSON on stdin) to the local Agent Deck server.
# It never blocks or changes Claude Code: 1 s timeout, no output, always exits 0.
CONF="${AGENTDECK_HOME:-$HOME/.agent-deck}/agent-deck.env"
if [ -f "$CONF" ]; then
  AGENTDECK_PORT_FILE=$(sed -n 's/^AGENTDECK_PORT=//p' "$CONF" | tail -n 1)
  AGENTDECK_HOOK_KEY=$(sed -n 's/^AGENTDECK_HOOK_KEY=//p' "$CONF" | tail -n 1)
fi
PORT="${AGENTDECK_PORT:-${AGENTDECK_PORT_FILE:-4777}}"
curl -s -m 1 -X POST "http://127.0.0.1:${PORT}/hook" \
  -H 'Content-Type: application/json' \
  -H "X-Agent-Deck-Key: ${AGENTDECK_HOOK_KEY:-}" \
  -H "X-Agent-Label: ${AGENTDECK_LABEL:-}" \
  --data-binary @- >/dev/null 2>&1
exit 0

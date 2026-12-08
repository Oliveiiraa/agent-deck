#!/bin/sh
# Codex calls this at the end of each turn with the event JSON as the last argument.
# Configure in ~/.codex/config.toml:  notify = ["/path/to/agent-deck/scripts/codex-notify.sh"]
for last; do :; done
CONF="${AGENTDECK_HOME:-$HOME/.agent-deck}/agent-deck.env"
if [ -f "$CONF" ]; then
  PORT_FILE=$(sed -n 's/^AGENTDECK_PORT=//p' "$CONF" | tail -n 1)
  KEY=$(sed -n 's/^AGENTDECK_HOOK_KEY=//p' "$CONF" | tail -n 1)
fi
curl -s -m 1 -X POST "http://127.0.0.1:${AGENTDECK_PORT:-${PORT_FILE:-4777}}/hook/codex" \
  -H 'Content-Type: application/json' -H "X-Agent-Deck-Key: ${KEY:-}" \
  --data-binary "$last" >/dev/null 2>&1
exit 0

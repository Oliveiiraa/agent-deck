#!/bin/sh
# Agent Deck status line wrapper (installed by install.sh into ~/.claude/settings.json).
# 1. Forwards the status line JSON to the panel, in the background, so the plan's 5-hour and
#    weekly usage show up on the iPad. Never slows the status line down.
# 2. Runs your previous status line command, if you had one, so it looks exactly as before.
input=$(cat)
CONF="${AGENTDECK_HOME:-$HOME/.agent-deck}/agent-deck.env"
if [ -f "$CONF" ]; then
  PORT=$(sed -n 's/^AGENTDECK_PORT=//p' "$CONF" | tail -n 1)
  KEY=$(sed -n 's/^AGENTDECK_HOOK_KEY=//p' "$CONF" | tail -n 1)
  ORIG=$(sed -n 's/^AGENTDECK_STATUSLINE_CMD=//p' "$CONF" | tail -n 1)
fi
printf '%s' "$input" | curl -s -m 1 -X POST "http://127.0.0.1:${PORT:-4777}/hook/statusline" \
  -H 'Content-Type: application/json' -H "X-Agent-Deck-Key: ${KEY:-}" --data-binary @- >/dev/null 2>&1 &
if [ -n "${ORIG:-}" ]; then
  cmd=$(printf '%s' "$ORIG" | base64 --decode 2>/dev/null || printf '%s' "$ORIG" | base64 -D 2>/dev/null)
  [ -n "$cmd" ] && printf '%s' "$input" | sh -c "$cmd"
fi
exit 0

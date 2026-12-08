#!/bin/sh
# Agent Deck PermissionRequest hook.
# • Remote approval off (default): just forwards the event, like send.sh, and exits at once.
# • Remote approval on (agent-deck approvals on): waits for Permitir/Negar on the panel and
#   prints the decision for Claude Code. With no answer in time, prints nothing, so Claude Code
#   falls back to its normal prompt. It never allows anything on its own.
DIR=$(dirname "$0")
CONF="${AGENTDECK_HOME:-$HOME/.agent-deck}/agent-deck.env"
if [ -f "$CONF" ]; then
  APPROVAL=$(sed -n 's/^AGENTDECK_REMOTE_APPROVAL=//p' "$CONF" | tail -n 1)
  WAIT=$(sed -n 's/^AGENTDECK_APPROVAL_WAIT=//p' "$CONF" | tail -n 1)
  PORT_FILE=$(sed -n 's/^AGENTDECK_PORT=//p' "$CONF" | tail -n 1)
  KEY=$(sed -n 's/^AGENTDECK_HOOK_KEY=//p' "$CONF" | tail -n 1)
fi
[ "${APPROVAL:-0}" = "1" ] || exec sh "$DIR/send.sh"

PORT="${AGENTDECK_PORT:-${PORT_FILE:-4777}}"
case "${WAIT:-}" in ''|*[!0-9]*) WAIT=60 ;; esac
out=$(curl -s -m "$((WAIT + 5))" -X POST "http://127.0.0.1:${PORT}/hook/permission" \
  -H 'Content-Type: application/json' \
  -H "X-Agent-Deck-Key: ${KEY:-}" \
  -H "X-Agent-Label: ${AGENTDECK_LABEL:-}" \
  --data-binary @- 2>/dev/null)
case "$out" in
  *'"hookSpecificOutput"'*) printf '%s\n' "$out" ;;
esac
exit 0

#!/usr/bin/env bash
# Host-side updater. launchd (WatchPaths) or systemd (.path unit) starts it when the dashboard
# drops ~/.agent-deck/requests/update.request. It runs `agent-deck update` on the host, which
# pulls the new version and reinstalls in the same mode — rebuilding the container in Docker
# mode — and reports progress in ~/.agent-deck/update.status for the dashboard.
set -uo pipefail

AD_HOME="${AGENTDECK_HOME:-$HOME/.agent-deck}"
REQUEST="$AD_HOME/requests/update.request"
STATUS="$AD_HOME/update.status"
LOG="$AD_HOME/update.log"
LOCK="$AD_HOME/update.lock"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

[ -f "$REQUEST" ] || exit 0
# One update at a time, even if the request is touched again while running.
mkdir "$LOCK" 2>/dev/null || exit 0
trap 'rmdir "$LOCK" 2>/dev/null' EXIT
rm -f "$REQUEST"

write_status() {
  printf 'status=%s\nat=%s\nmessage=%s\n' "$1" "$(date +%s)" "${2:-}" > "$STATUS.tmp" && mv "$STATUS.tmp" "$STATUS"
}

write_status running "Baixando e instalando a versão nova"
{
  echo
  echo "=== $(date '+%F %T') atualização pedida pelo painel ==="
} >> "$LOG"

# AGENTDECK_UPDATING tells install.sh not to reload this updater while it is running.
if AGENTDECK_UPDATING=1 "$APP_DIR/bin/agent-deck" update >> "$LOG" 2>&1; then
  write_status "done" "Atualizado"
else
  write_status failed "A atualização falhou. Veja $LOG ou rode no terminal: agent-deck update"
fi

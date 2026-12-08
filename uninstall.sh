#!/usr/bin/env bash
# Remove Agent Deck: service/container and Claude Code hooks.
#   ./uninstall.sh           # keeps ~/.agent-deck (token, config)
#   ./uninstall.sh --purge   # also deletes ~/.agent-deck
set -uo pipefail

AD_HOME="${AGENTDECK_HOME:-$HOME/.agent-deck}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PURGE=0
[ "${1:-}" = "--purge" ] && PURGE=1

ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }

# Status line first: in Docker mode the restore runs inside the image, before it is removed.
ENV_FILE="$AD_HOME/agent-deck.env"
if [ "$(sed -n 's/^AGENTDECK_STATUSLINE=//p' "$ENV_FILE" 2>/dev/null | tail -n 1)" = "1" ]; then
  CLAUDE_DIR="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
  ORIG="$(sed -n 's/^AGENTDECK_STATUSLINE_ORIG=//p' "$ENV_FILE" | tail -n 1)"
  if command -v node >/dev/null 2>&1 && node "$APP_DIR/src/statusline-setup.ts" restore "$CLAUDE_DIR/settings.json" "$ORIG" 2>/dev/null; then
    ok "Status line restaurada"
  elif command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    IMG="$(docker inspect -f '{{.Config.Image}}' agent-deck 2>/dev/null || echo agent-deck:local)"
    docker run --rm --user "$(id -u):$(id -g)" -v "$CLAUDE_DIR:$CLAUDE_DIR" "$IMG" \
      node src/statusline-setup.ts restore "$CLAUDE_DIR/settings.json" "$ORIG" >/dev/null 2>&1 && ok "Status line restaurada"
  fi
fi

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  if docker ps -a --format '{{.Names}}' | grep -qx agent-deck; then
    docker rm -f agent-deck >/dev/null && ok "Container removido"
  fi
  docker image rm agent-deck:local >/dev/null 2>&1 && ok "Imagem removida"
fi

PLIST="$HOME/Library/LaunchAgents/dev.agentdeck.server.plist"
if [ -f "$PLIST" ]; then
  launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null
  rm -f "$PLIST" && ok "Serviço do macOS removido"
fi
UPDATER_PLIST="$HOME/Library/LaunchAgents/dev.agentdeck.updater.plist"
if [ -f "$UPDATER_PLIST" ]; then
  launchctl bootout "gui/$(id -u)" "$UPDATER_PLIST" 2>/dev/null
  rm -f "$UPDATER_PLIST" && ok "Atualizador removido"
fi
if [ -f "$HOME/.config/systemd/user/agent-deck-updater.path" ]; then
  systemctl --user disable --now agent-deck-updater.path >/dev/null 2>&1
  rm -f "$HOME/.config/systemd/user/agent-deck-updater.path" "$HOME/.config/systemd/user/agent-deck-updater.service"
  systemctl --user daemon-reload >/dev/null 2>&1
  ok "Atualizador removido"
fi

MDNS_PLIST="$HOME/Library/LaunchAgents/dev.agentdeck.mdns.plist"
if [ -f "$MDNS_PLIST" ]; then
  launchctl bootout "gui/$(id -u)" "$MDNS_PLIST" 2>/dev/null
  rm -f "$MDNS_PLIST" && ok "Nome .local removido da rede"
fi
MDNS_UNIT="$HOME/.config/systemd/user/agent-deck-mdns.service"
if [ -f "$MDNS_UNIT" ]; then
  systemctl --user disable --now agent-deck-mdns.service >/dev/null 2>&1
  rm -f "$MDNS_UNIT" && systemctl --user daemon-reload >/dev/null 2>&1
  ok "Nome .local removido da rede"
fi
pkill -f "scripts/mdns.sh" 2>/dev/null

UNIT="$HOME/.config/systemd/user/agent-deck.service"
if [ -f "$UNIT" ]; then
  systemctl --user disable --now agent-deck.service >/dev/null 2>&1
  rm -f "$UNIT" && systemctl --user daemon-reload >/dev/null 2>&1
  ok "Serviço do systemd removido"
fi

# Fallback mode (no launchd/systemd) runs a plain background process.
pkill -f "$APP_DIR/src/server.ts" 2>/dev/null && ok "Processo em segundo plano encerrado"

if command -v claude >/dev/null 2>&1; then
  claude plugin uninstall agent-deck@agent-deck >/dev/null 2>&1 && ok "Plugin removido do Claude Code"
  claude plugin marketplace remove agent-deck >/dev/null 2>&1
fi
if command -v node >/dev/null 2>&1 && grep -qs '# agentdeck' "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"; then
  AGENTDECK_HOME="$AD_HOME" node "$APP_DIR/scripts/hooks.ts" uninstall >/dev/null && ok "Hooks removidos do settings.json"
fi

CLI="$(sed -n 's/^AGENTDECK_CLI=//p' "$AD_HOME/agent-deck.env" 2>/dev/null | tail -n 1)"
if [ -n "$CLI" ] && [ -L "$CLI" ]; then
  rm -f "$CLI" && ok "Comando agent-deck removido"
fi

if [ "$PURGE" = "1" ]; then
  rm -rf "$AD_HOME" && ok "$AD_HOME apagado"
else
  echo "Configuração mantida em $AD_HOME (use --purge para apagar)."
fi

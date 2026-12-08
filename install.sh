#!/usr/bin/env bash
# Agent Deck installer.
#
#   ./install.sh               # Docker if available, otherwise a native service (launchd/systemd)
#   ./install.sh --docker      # force Docker
#   ./install.sh --node        # force native service (needs Node 22.18+)
#   ./install.sh --port 4800   # choose the port
#   ./install.sh --no-hooks    # don't touch Claude Code
#   ./install.sh --no-statusline  # don't wrap the status line (no plan-limit bars)
#   ./install.sh --name deck   # iPad link becomes http://deck.local (default: agentdeck)
#   ./install.sh --no-mdns     # don't publish the .local name
#
# Also works straight from GitHub (installs the latest release):
#   curl -fsSL https://github.com/Oliveiiraa/agent-deck/releases/latest/download/install.sh | bash
set -euo pipefail

REPO_SLUG="${AGENTDECK_REPO_SLUG:-Oliveiiraa/agent-deck}"
REPO_URL="${AGENTDECK_REPO:-https://github.com/$REPO_SLUG.git}"
# Release to install when downloading. The release workflow pins this to the release's own tag
# in the install.sh attached to each release; empty means "latest release".
AGENTDECK_REF="${AGENTDECK_REF:-}"
AD_HOME="${AGENTDECK_HOME:-$HOME/.agent-deck}"
MODE="auto"
PORT_ARG=""
WITH_HOOKS=1
WITH_STATUSLINE=1
WITH_MDNS=1
NAME_ARG=""

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
say() { printf '\033[36m▸\033[0m %s\n' "$*"; }
ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*" >&2; }
die() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --docker) MODE="docker" ;;
    --node) MODE="node" ;;
    --port) PORT_ARG="${2:-}"; shift ;;
    --no-hooks) WITH_HOOKS=0 ;;
    --no-statusline) WITH_STATUSLINE=0 ;;
    --no-mdns) WITH_MDNS=0 ;;
    --name) NAME_ARG="${2:-}"; shift ;;
    -h|--help) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Opção desconhecida: $1" ;;
  esac
  shift
done
if [ -n "$PORT_ARG" ] && ! [[ "$PORT_ARG" =~ ^[0-9]+$ ]]; then die "--port precisa ser um número"; fi
if [ -n "$NAME_ARG" ] && ! [[ "$NAME_ARG" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]]; then
  die "--name aceita só letras minúsculas, números e hífen (ex.: agentdeck, deck-do-gabriel)"
fi

OS="$(uname -s)"

# ───────────── 1. Código ─────────────
latest_tag() {
  curl -fsSL -m 10 -H 'Accept: application/vnd.github+json' \
    "https://api.github.com/repos/$REPO_SLUG/releases/latest" 2>/dev/null \
    | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1
}

SCRIPT_PATH="${BASH_SOURCE[0]:-}"
MANAGED=0
if [ -n "$SCRIPT_PATH" ] && [ -f "$(dirname "$SCRIPT_PATH")/src/server.ts" ]; then
  # Run from a checkout (a clone you manage, or ~/.agent-deck/app via `agent-deck update`): use it as is.
  APP_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
  [ "$APP_DIR" = "$AD_HOME/app" ] && MANAGED=1
else
  # Downloaded (curl | bash): keep a clone in ~/.agent-deck/app pinned to a release tag.
  APP_DIR="$AD_HOME/app"
  MANAGED=1
  command -v git >/dev/null || die "Precisa do git para baixar o Agent Deck."
  REF="${AGENTDECK_REF:-$(latest_tag)}"
  if [ -z "$REF" ]; then
    warn "Nenhuma release publicada ainda; usando a branch main."
    REF="main"
  fi
  mkdir -p "$AD_HOME"
  if [ -d "$APP_DIR/.git" ]; then
    say "Atualizando o Agent Deck para $REF"
    git -C "$APP_DIR" fetch --quiet --depth 1 origin "+refs/tags/$REF:refs/tags/$REF" 2>/dev/null \
      || git -C "$APP_DIR" fetch --quiet --depth 1 origin "$REF"
    git -C "$APP_DIR" checkout --quiet --force "$REF" 2>/dev/null || git -C "$APP_DIR" checkout --quiet --force FETCH_HEAD
  else
    say "Baixando o Agent Deck $REF"
    git clone --quiet --depth 1 --branch "$REF" "$REPO_URL" "$APP_DIR"
  fi
fi
APP_VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$APP_DIR/package.json" | head -n 1)"
chmod +x "$APP_DIR/plugin/hooks/send.sh" "$APP_DIR/scripts/codex-notify.sh" "$APP_DIR/scripts/mdns.sh" \
  "$APP_DIR/scripts/updater.sh" "$APP_DIR/bin/agent-deck" 2>/dev/null || true

# ───────────── 2. Configuração (~/.agent-deck) ─────────────
mkdir -p "$AD_HOME"
chmod 700 "$AD_HOME"
ENV_FILE="$AD_HOME/agent-deck.env"
rand() { openssl rand -hex 16 2>/dev/null || od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
get_var() { sed -n "s/^$1=//p" "$ENV_FILE" 2>/dev/null | tail -n 1; }
set_var() {
  local tmp
  tmp="$(mktemp)"
  grep -v "^$1=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$tmp"
  mv "$tmp" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
}

if [ ! -f "$ENV_FILE" ]; then
  {
    echo "# Agent Deck — gerado pelo install.sh. Lido pelo servidor, pelos hooks e pelo Docker."
    echo "AGENTDECK_PORT=${PORT_ARG:-4777}"
    echo "AGENTDECK_TOKEN=$(rand)"
    echo "AGENTDECK_HOOK_KEY=$(rand)"
  } > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  ok "Token de acesso e chave dos hooks criados em $ENV_FILE"
elif [ -n "$PORT_ARG" ]; then
  set_var AGENTDECK_PORT "$PORT_ARG"
fi
[ -n "$(get_var AGENTDECK_TOKEN)" ] || set_var AGENTDECK_TOKEN "$(rand)"
[ -n "$(get_var AGENTDECK_HOOK_KEY)" ] || set_var AGENTDECK_HOOK_KEY "$(rand)"
PORT="$(get_var AGENTDECK_PORT)"; PORT="${PORT:-4777}"
TOKEN="$(get_var AGENTDECK_TOKEN)"
[ -n "$NAME_ARG" ] && set_var AGENTDECK_NAME "$NAME_ARG"
[ -n "$(get_var AGENTDECK_NAME)" ] || set_var AGENTDECK_NAME agentdeck
DECK_NAME="$(get_var AGENTDECK_NAME)"

if [ ! -f "$AD_HOME/config.json" ]; then
  printf '{\n  "dailyBudgetUsd": null,\n  "labels": []\n}\n' > "$AD_HOME/config.json"
fi

CLAUDE_DIR="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
CODEX_DIR="${CODEX_HOME:-$HOME/.codex}"
# The dashboard drops update requests here (mounted read-write into the container).
mkdir -p "$AD_HOME/requests"
CODEX_IN_USE=0; [ -d "$CODEX_DIR/sessions" ] && CODEX_IN_USE=1
# Created up front so Docker doesn't create them as root.
mkdir -p "$CLAUDE_DIR/projects" "$CODEX_DIR/sessions"

# ───────────── 3. Servidor ─────────────
docker_ok() { command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; }
IMAGE="agent-deck:local"
node_ok() {
  command -v node >/dev/null 2>&1 &&
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' 2>/dev/null
}
compose() {
  if docker compose version >/dev/null 2>&1; then docker compose "$@"
  elif command -v docker-compose >/dev/null 2>&1; then docker-compose "$@"
  else die "Docker Compose não encontrado (precisa do Docker Desktop ou do plugin compose)."; fi
}

if [ "$MODE" = "auto" ]; then
  if docker_ok; then MODE="docker"; else MODE="node"; fi
fi

LAUNCHD_PLIST="$HOME/Library/LaunchAgents/dev.agentdeck.server.plist"
SYSTEMD_UNIT="$HOME/.config/systemd/user/agent-deck.service"

stop_native() {
  if [ -f "$LAUNCHD_PLIST" ]; then
    launchctl bootout "gui/$(id -u)" "$LAUNCHD_PLIST" 2>/dev/null || true
    rm -f "$LAUNCHD_PLIST"
  fi
  if [ -f "$SYSTEMD_UNIT" ]; then
    systemctl --user disable --now agent-deck.service >/dev/null 2>&1 || true
    rm -f "$SYSTEMD_UNIT"
    systemctl --user daemon-reload >/dev/null 2>&1 || true
  fi
}

host_tz() {
  if [ -n "${TZ:-}" ]; then echo "$TZ"; return; fi
  if [ -L /etc/localtime ]; then readlink /etc/localtime | sed 's#.*/zoneinfo/##'; return; fi
  if command -v timedatectl >/dev/null 2>&1; then timedatectl show -p Timezone --value 2>/dev/null && return; fi
  [ -f /etc/timezone ] && cat /etc/timezone && return
  echo UTC
}

if [ "$MODE" = "docker" ]; then
  docker_ok || die "O Docker não está rodando. Abra o Docker Desktop ou use ./install.sh --node."
  stop_native
  say "Subindo o container (Docker reinicia o Agent Deck sozinho)"
  # Releases publish a ready image; a clone you manage is built locally.
  COMPOSE_UP=(up -d --build)
  if [ "$MANAGED" = "1" ] && [ -n "$APP_VERSION" ]; then
    candidate="ghcr.io/$(printf '%s' "$REPO_SLUG" | tr '[:upper:]' '[:lower:]'):$APP_VERSION"
    if docker pull --quiet "$candidate" >/dev/null 2>&1; then
      IMAGE="$candidate"
      COMPOSE_UP=(up -d --no-build)
    else
      warn "Imagem $candidate não encontrada; construindo localmente."
    fi
  fi
  AGENTDECK_IMAGE="$IMAGE" \
  AGENTDECK_PORT="$PORT" \
  AGENTDECK_HOME="$AD_HOME" \
  AGENTDECK_TOKEN="$TOKEN" \
  AGENTDECK_HOOK_KEY="$(get_var AGENTDECK_HOOK_KEY)" \
  AGENTDECK_UID="$(id -u)" \
  AGENTDECK_GID="$(id -g)" \
  AGENTDECK_CLAUDE_HOST_DIR="$CLAUDE_DIR" \
  AGENTDECK_CODEX_HOST_DIR="$CODEX_DIR" \
  TZ="$(host_tz)" \
    compose -f "$APP_DIR/compose.yaml" -p agent-deck "${COMPOSE_UP[@]}" >/dev/null
  ok "Container agent-deck rodando"
  SERVICE_MODE="docker"
else
  NODE_BIN="$(command -v node || true)"
  [ -n "$NODE_BIN" ] || die "Precisa do Docker ou do Node 22.18+. No Mac: brew install node (ou instale o Docker Desktop)."
  "$NODE_BIN" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' \
    || die "Node $("$NODE_BIN" -v) é antigo demais. Precisa do 22.18 ou mais novo."
  if docker_ok; then docker rm -f agent-deck >/dev/null 2>&1 || true; fi

  if [ "$OS" = "Darwin" ]; then
    say "Registrando o serviço de login do macOS (launchd)"
    mkdir -p "$(dirname "$LAUNCHD_PLIST")"
    cat > "$LAUNCHD_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.agentdeck.server</string>
  <key>ProgramArguments</key>
  <array><string>$NODE_BIN</string><string>$APP_DIR/src/server.ts</string></array>
  <key>WorkingDirectory</key><string>$APP_DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>AGENTDECK_HOME</key><string>$AD_HOME</string>
    <key>PATH</key><string>$(dirname "$NODE_BIN"):/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$AD_HOME/server.log</string>
  <key>StandardErrorPath</key><string>$AD_HOME/server.log</string>
</dict>
</plist>
PLIST
    launchctl bootout "gui/$(id -u)" "$LAUNCHD_PLIST" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$LAUNCHD_PLIST"
    ok "Serviço ativo: sobe sozinho quando você faz login"
    SERVICE_MODE="launchd"
  elif command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
    say "Registrando o serviço do usuário (systemd)"
    mkdir -p "$(dirname "$SYSTEMD_UNIT")"
    cat > "$SYSTEMD_UNIT" <<UNIT
[Unit]
Description=Agent Deck
After=network-online.target

[Service]
ExecStart=$NODE_BIN $APP_DIR/src/server.ts
WorkingDirectory=$APP_DIR
Environment=AGENTDECK_HOME=$AD_HOME
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
UNIT
    systemctl --user daemon-reload
    systemctl --user enable --now agent-deck.service >/dev/null
    ok "Serviço ativo (para rodar sem sessão aberta: loginctl enable-linger $USER)"
    SERVICE_MODE="systemd"
  else
    warn "Sem launchd/systemd: iniciando em segundo plano só nesta sessão."
    pkill -f "$APP_DIR/src/server.ts" 2>/dev/null || true
    AGENTDECK_HOME="$AD_HOME" nohup "$NODE_BIN" "$APP_DIR/src/server.ts" >> "$AD_HOME/server.log" 2>&1 &
    SERVICE_MODE="background"
  fi
fi
set_var AGENTDECK_MODE "$SERVICE_MODE"
set_var AGENTDECK_APP_DIR "$APP_DIR"
set_var AGENTDECK_MANAGED "$MANAGED"
set_var AGENTDECK_REPO_SLUG "$REPO_SLUG"

# ───────────── 3b. Comando agent-deck no PATH ─────────────
# So the links and commands are never lost with the terminal history.
CLI_LINK=""
for dir in /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin" "$HOME/bin"; do
  case ":$PATH:" in *":$dir:"*) ;; *) continue ;; esac
  if [ -d "$dir" ] && [ -w "$dir" ]; then CLI_LINK="$dir/agent-deck"; break; fi
done
if [ -z "$CLI_LINK" ]; then
  mkdir -p "$HOME/.local/bin"
  CLI_LINK="$HOME/.local/bin/agent-deck"
  CLI_PATH_HINT=1
fi
ln -sf "$APP_DIR/bin/agent-deck" "$CLI_LINK"
set_var AGENTDECK_CLI "$CLI_LINK"
ok "Comando agent-deck instalado em $CLI_LINK"

# ───────────── 3d. Atualizador (botão "Atualizar" no painel) ─────────────
# A host-side job that runs `agent-deck update` when the dashboard asks. It runs on the host,
# so it also works in Docker mode (it pulls and rebuilds the container).
UPDATER_PLIST="$HOME/Library/LaunchAgents/dev.agentdeck.updater.plist"
UPDATER_PATH_UNIT="$HOME/.config/systemd/user/agent-deck-updater.path"
UPDATER_SVC_UNIT="$HOME/.config/systemd/user/agent-deck-updater.service"
if [ "${AGENTDECK_UPDATING:-0}" = "1" ]; then
  : # Running inside the updater itself: leave it alone.
else
  if [ -f "$UPDATER_PLIST" ]; then launchctl bootout "gui/$(id -u)" "$UPDATER_PLIST" 2>/dev/null || true; rm -f "$UPDATER_PLIST"; fi
  if [ -f "$UPDATER_PATH_UNIT" ]; then
    systemctl --user disable --now agent-deck-updater.path >/dev/null 2>&1 || true
    rm -f "$UPDATER_PATH_UNIT" "$UPDATER_SVC_UNIT"; systemctl --user daemon-reload >/dev/null 2>&1 || true
  fi
  set_var AGENTDECK_UPDATER 0
  # launchd/systemd start jobs with a minimal PATH; keep the one that found docker/node/claude/git.
  UPDATER_ENV_PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.local/bin:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin:/usr/bin:/bin"
  if [ "$OS" = "Darwin" ]; then
    cat > "$UPDATER_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.agentdeck.updater</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$APP_DIR/scripts/updater.sh</string></array>
  <key>WatchPaths</key>
  <array><string>$AD_HOME/requests/update.request</string></array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>AGENTDECK_HOME</key><string>$AD_HOME</string>
    <key>PATH</key><string>$UPDATER_ENV_PATH</string>
  </dict>
  <key>StandardOutPath</key><string>$AD_HOME/update.log</string>
  <key>StandardErrorPath</key><string>$AD_HOME/update.log</string>
</dict>
</plist>
PLIST
    launchctl bootstrap "gui/$(id -u)" "$UPDATER_PLIST" && set_var AGENTDECK_UPDATER 1
  elif [ "$SERVICE_MODE" != "background" ] && systemctl --user show-environment >/dev/null 2>&1; then
    mkdir -p "$(dirname "$UPDATER_PATH_UNIT")"
    cat > "$UPDATER_SVC_UNIT" <<UNIT
[Unit]
Description=Agent Deck updater

[Service]
Type=oneshot
ExecStart=/bin/bash $APP_DIR/scripts/updater.sh
Environment=AGENTDECK_HOME=$AD_HOME
Environment=PATH=$UPDATER_ENV_PATH
UNIT
    cat > "$UPDATER_PATH_UNIT" <<UNIT
[Unit]
Description=Agent Deck update requests

[Path]
PathExists=$AD_HOME/requests/update.request
Unit=agent-deck-updater.service

[Install]
WantedBy=default.target
UNIT
    systemctl --user daemon-reload
    systemctl --user enable --now agent-deck-updater.path >/dev/null && set_var AGENTDECK_UPDATER 1
  fi
  [ "$(get_var AGENTDECK_UPDATER)" = "1" ] && ok "Atualização pelo painel ativada"
fi

# ───────────── 3c. Nome bonito na rede: <nome>.local ─────────────
MDNS_PLIST="$HOME/Library/LaunchAgents/dev.agentdeck.mdns.plist"
MDNS_UNIT="$HOME/.config/systemd/user/agent-deck-mdns.service"
stop_mdns() {
  if [ -f "$MDNS_PLIST" ]; then launchctl bootout "gui/$(id -u)" "$MDNS_PLIST" 2>/dev/null || true; rm -f "$MDNS_PLIST"; fi
  if [ -f "$MDNS_UNIT" ]; then
    systemctl --user disable --now agent-deck-mdns.service >/dev/null 2>&1 || true
    rm -f "$MDNS_UNIT"; systemctl --user daemon-reload >/dev/null 2>&1 || true
  fi
}
stop_mdns
set_var AGENTDECK_MDNS 0
if [ "$WITH_MDNS" = "1" ]; then
  if [ "$OS" = "Darwin" ]; then
    cat > "$MDNS_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.agentdeck.mdns</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$APP_DIR/scripts/mdns.sh</string><string>$DECK_NAME</string><string>$PORT</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>AGENTDECK_HOME</key><string>$AD_HOME</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$AD_HOME/mdns.log</string>
  <key>StandardErrorPath</key><string>$AD_HOME/mdns.log</string>
</dict>
</plist>
PLIST
    launchctl bootstrap "gui/$(id -u)" "$MDNS_PLIST" && set_var AGENTDECK_MDNS 1
  elif command -v avahi-publish >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
    mkdir -p "$(dirname "$MDNS_UNIT")"
    cat > "$MDNS_UNIT" <<UNIT
[Unit]
Description=Agent Deck ($DECK_NAME.local)
After=network-online.target avahi-daemon.service

[Service]
ExecStart=/bin/bash $APP_DIR/scripts/mdns.sh $DECK_NAME $PORT
Environment=AGENTDECK_HOME=$AD_HOME
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
UNIT
    systemctl --user daemon-reload
    systemctl --user enable --now agent-deck-mdns.service >/dev/null && set_var AGENTDECK_MDNS 1
  else
    warn "Sem Bonjour/avahi: o iPad vai usar o IP (para ter $DECK_NAME.local no Linux: instale avahi-utils)."
  fi
  [ "$(get_var AGENTDECK_MDNS)" = "1" ] && ok "Endereço $DECK_NAME.local publicado na rede"
fi

# ───────────── 4. Hooks do Claude Code ─────────────
if [ "$WITH_HOOKS" = "1" ]; then
  if command -v claude >/dev/null 2>&1; then
    say "Instalando o plugin agent-deck no Claude Code"
    claude plugin marketplace add "$APP_DIR" >/dev/null 2>&1 || true
    # Re-read the marketplace so a newer plugin version (new hooks) is picked up on updates.
    claude plugin marketplace update agent-deck >/dev/null 2>&1 || true
    if claude plugin install agent-deck@agent-deck >/dev/null 2>&1 \
      || claude plugin list 2>/dev/null | grep -q 'agent-deck@agent-deck'; then
      claude plugin update agent-deck@agent-deck >/dev/null 2>&1 || true
      ok "Plugin instalado. Sessões já abertas: rode /reload-plugins ou reabra."
    elif command -v node >/dev/null 2>&1; then
      warn "Não deu para instalar o plugin; usando hooks no settings.json (Claude Code antigo)."
      AGENTDECK_HOME="$AD_HOME" node "$APP_DIR/scripts/hooks.ts" install >/dev/null
      ok "Hooks registrados em $CLAUDE_DIR/settings.json (com backup)"
    else
      warn "Não deu para instalar o plugin. Atualize o Claude Code e rode o install.sh de novo."
    fi
  else
    warn "Claude Code (claude) não encontrado. Os agentes aparecem, mas sem alertas de permissão."
    warn "Depois de instalar o Claude Code, rode este instalador de novo."
  fi
fi

# ───────────── 4b. Limites do plano (status line do Claude Code) ─────────────
# Claude Code only hands the plan's 5-hour/weekly usage to the status line command, so we wrap it:
# the wrapper forwards that JSON to the panel and then runs the user's previous status line.
statusline_setup() {
  if node_ok; then
    node "$APP_DIR/src/statusline-setup.ts" "$@"
  elif [ "$MODE" = "docker" ] && docker_ok; then
    docker run --rm --user "$(id -u):$(id -g)" -v "$CLAUDE_DIR:$CLAUDE_DIR" "$IMAGE" node src/statusline-setup.ts "$@"
  else
    return 1
  fi
}
if [ "$WITH_HOOKS" = "1" ] && [ "$WITH_STATUSLINE" = "1" ]; then
  if out="$(statusline_setup install "$CLAUDE_DIR/settings.json" "sh \"$APP_DIR/scripts/statusline.sh\"" 2>/dev/null)"; then
    orig_json="$(printf '%s\n' "$out" | sed -n 's/^ORIG_JSON_B64=//p')"
    orig_cmd="$(printf '%s\n' "$out" | sed -n 's/^ORIG_CMD_B64=//p')"
    if printf '%s\n' "$out" | grep -q '^ORIG_JSON_B64='; then
      set_var AGENTDECK_STATUSLINE_ORIG "$orig_json"
      set_var AGENTDECK_STATUSLINE_CMD "$orig_cmd"
    fi
    set_var AGENTDECK_STATUSLINE 1
    if [ -n "$(get_var AGENTDECK_STATUSLINE_CMD)" ]; then ok "Limites do plano ativados (sua status line continua igual)"
    else ok "Limites do plano ativados"; fi
  else
    warn "Não deu para ligar os limites do plano (precisa do Node 22.18+ ou do modo Docker)."
  fi
fi

# ───────────── 5. Pronto ─────────────
# The server read agent-deck.env when it started, before the steps above finished writing it
# (.local name, updater, status line…). Restart it once so it sees the final configuration.
case "$SERVICE_MODE" in
  docker) docker restart agent-deck >/dev/null 2>&1 || true ;;
  launchd) launchctl kickstart -k "gui/$(id -u)/dev.agentdeck.server" >/dev/null 2>&1 || true ;;
  systemd) systemctl --user restart agent-deck.service >/dev/null 2>&1 || true ;;
  background)
    pkill -f "$APP_DIR/src/server.ts" 2>/dev/null || true
    sleep 0.5
    AGENTDECK_HOME="$AD_HOME" nohup "$NODE_BIN" "$APP_DIR/src/server.ts" >> "$AD_HOME/server.log" 2>&1 &
    ;;
esac

say "Esperando o painel responder"
for _ in $(seq 1 40); do
  if curl -fsS -m 1 "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then READY=1; break; fi
  sleep 1
done
[ "${READY:-0}" = "1" ] || warn "O painel ainda não respondeu. Logs: $( [ "$MODE" = docker ] && echo 'docker logs agent-deck' || echo "$AD_HOME/server.log")"

lan_ip() {
  if [ "$OS" = "Darwin" ]; then ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true
  else hostname -I 2>/dev/null | awk '{print $1}'; fi
}
IP="$(lan_ip)"
PORT_SUFFIX=":$PORT"; [ "$PORT" = "80" ] && PORT_SUFFIX=""
LOCAL_URL="http://localhost$PORT_SUFFIX/?t=$TOKEN"
IP_URL="http://${IP:-<ip-deste-computador>}$PORT_SUFFIX/?t=$TOKEN"
if [ "$(get_var AGENTDECK_MDNS)" = "1" ]; then
  IPAD_URL="http://$DECK_NAME.local$PORT_SUFFIX/?t=$TOKEN"
else
  IPAD_URL="$IP_URL"
fi

echo
bold "Agent Deck ${APP_VERSION:+v$APP_VERSION }instalado ($MODE)"
echo "  Neste computador:  $LOCAL_URL"
echo "  No iPad:           $IPAD_URL"
[ "$IPAD_URL" != "$IP_URL" ] && echo "  (ou pelo IP:       $IP_URL)"
if command -v qrencode >/dev/null 2>&1 && [ -n "$IP" ]; then
  echo; qrencode -t ANSIUTF8 "$IPAD_URL"
fi
echo
echo "  No iPad: abra o link no Safari → Compartilhar → Adicionar à Tela de Início."
if [ "$CODEX_IN_USE" = "1" ] && ! grep -q 'codex-notify.sh' "$CODEX_DIR/config.toml" 2>/dev/null; then
  echo
  echo "  Codex: para o fim de cada turno aparecer na hora, adicione ao $CODEX_DIR/config.toml:"
  echo "    notify = [\"$APP_DIR/scripts/codex-notify.sh\"]"
fi
echo
bold "Perdeu este link? Rode a qualquer momento:"
echo "  agent-deck           mostra os links de novo"
echo "  agent-deck status    se está rodando · agent-deck help para o resto"
if [ "${CLI_PATH_HINT:-0}" = "1" ]; then
  warn "Adicione ~/.local/bin ao PATH para usar o comando agent-deck:"
  warn "  echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.zshrc && source ~/.zshrc"
fi

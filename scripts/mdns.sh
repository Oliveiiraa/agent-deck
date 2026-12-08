#!/usr/bin/env bash
# Publishes <name>.local on the local network (Bonjour/mDNS) pointing at this computer,
# so the iPad can open http://agentdeck.local:<port> instead of an IP that changes.
# Runs as a login service (launchd/systemd), installed by install.sh. No root needed.
#
# Usage: mdns.sh <name> <port>
set -uo pipefail

NAME="${1:-agentdeck}"
PORT="${2:-4777}"
HOST="$NAME.local"
STATE="${AGENTDECK_HOME:-$HOME/.agent-deck}/mdns.state"
OS="$(uname -s)"
CHILDREN=()

lan_ip() {
  if [ "$OS" = "Darwin" ]; then
    local route_if
    route_if="$(route -n get default 2>/dev/null | awk '/interface:/{print $2}')"
    { [ -n "$route_if" ] && ipconfig getifaddr "$route_if"; } 2>/dev/null \
      || ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true
  else
    local ip
    ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<NF;i++) if ($i=="src") print $(i+1)}')"
    [ -n "$ip" ] || ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
    echo "$ip"
  fi
}

# The dashboard reads this to show the .local link and the host IP (it can't see them from Docker).
write_state() {
  local tmp="$STATE.tmp"
  printf 'name=%s\nip=%s\nport=%s\n' "$NAME" "$1" "$PORT" > "$tmp" 2>/dev/null && mv "$tmp" "$STATE"
}

stop_children() {
  for pid in "${CHILDREN[@]:-}"; do [ -n "$pid" ] && kill "$pid" 2>/dev/null; done
  CHILDREN=()
}
trap 'stop_children; rm -f "$STATE"; exit 0' INT TERM EXIT

publish() {
  local ip="$1"
  if [ "$OS" = "Darwin" ]; then
    # -P registers the service *and* an A record for $HOST → $ip.
    dns-sd -P "Agent Deck" _http._tcp local "$PORT" "$HOST" "$ip" path=/ >/dev/null 2>&1 &
    CHILDREN+=("$!")
  else
    avahi-publish -a -R "$HOST" "$ip" >/dev/null 2>&1 &
    CHILDREN+=("$!")
    avahi-publish -s "Agent Deck" _http._tcp "$PORT" path=/ >/dev/null 2>&1 &
    CHILDREN+=("$!")
  fi
  echo "$(date '+%F %T') publicando $HOST → $ip (porta $PORT)"
}

if [ "$OS" = "Darwin" ]; then
  command -v dns-sd >/dev/null || { echo "dns-sd não encontrado"; exit 1; }
else
  command -v avahi-publish >/dev/null || { echo "avahi-publish não encontrado (instale avahi-utils)"; exit 1; }
fi

current=""
while true; do
  ip="$(lan_ip)"
  if [ "$ip" != "$current" ]; then
    stop_children
    current="$ip"
    if [ -n "$ip" ]; then publish "$ip"; else echo "$(date '+%F %T') sem rede; aguardando"; fi
  fi
  # Rewritten every loop: its age tells the dashboard the publisher is alive.
  [ -n "$current" ] && write_state "$current"
  # A publisher that died (e.g. mDNSResponder restarted) is restarted on the next loop.
  for pid in "${CHILDREN[@]:-}"; do
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then current=""; fi
  done
  sleep 15
done

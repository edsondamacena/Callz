#!/usr/bin/env bash
# Instala ou atualiza o OpenCall (opencall-server + LiveKit) como serviços systemd.
# Uso no servidor, com o binário opencall-server na mesma pasta:
#   sudo ./setup-server.sh <dominio>
# Pode rodar de novo para atualizar: não mexe nas chaves nem no banco.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Rode com sudo."; exit 1; }
[ -x ./opencall-server ] || { echo "Coloque o binário opencall-server ao lado deste script."; exit 1; }

CONF=/etc/opencall
ENVF=$CONF/opencall.env
DOMAIN="${1:-}"
if [ -f "$ENVF" ]; then
  # shellcheck disable=SC1090
  DOMAIN="${DOMAIN:-$(. "$ENVF"; echo "$DOMAIN")}"
fi
[ -n "$DOMAIN" ] || { echo "Uso: sudo $0 <dominio>"; exit 1; }

rand() { head -c 96 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c "$1"; }

id opencall >/dev/null 2>&1 || useradd --system --home /var/lib/opencall --shell /usr/sbin/nologin opencall
install -d -m 0750 -o root -g opencall "$CONF"
install -d -m 0755 -o opencall -g opencall /var/lib/opencall /var/lib/opencall/downloads

# ---- binários ----
install -m 0755 ./opencall-server /usr/local/bin/opencall-server
if ! command -v livekit-server >/dev/null; then
  echo ">> Baixando LiveKit..."
  url=$(curl -fsSL https://api.github.com/repos/livekit/livekit/releases/latest \
        | grep -o '"browser_download_url": *"[^"]*linux_amd64.tar.gz"' | head -1 | cut -d'"' -f4)
  tmp=$(mktemp -d)
  curl -fsSL "$url" -o "$tmp/lk.tgz"
  tar -C "$tmp" -xzf "$tmp/lk.tgz" livekit-server
  install -m 0755 "$tmp/livekit-server" /usr/local/bin/livekit-server
  rm -rf "$tmp"
fi

# ---- segredos (só na primeira vez) ----
if [ ! -f "$ENVF" ]; then
  cat > "$ENVF" <<EOF
DOMAIN=$DOMAIN
LISTEN_ADDR=0.0.0.0:8080
DB_PATH=/var/lib/opencall/opencall.db
LIVEKIT_URL=wss://$DOMAIN
LIVEKIT_API_URL=http://127.0.0.1:7880
LIVEKIT_API_KEY=API$(rand 12)
LIVEKIT_API_SECRET=$(rand 48)
ADMIN_USERS=${ADMIN_USERS:-admin}
TRUST_PROXY=1
DOWNLOADS_DIR=/var/lib/opencall/downloads
EOF
else
  grep -q '^DOWNLOADS_DIR=' "$ENVF" || echo "DOWNLOADS_DIR=/var/lib/opencall/downloads" >> "$ENVF"
  sed -i -e "s|^DOMAIN=.*|DOMAIN=$DOMAIN|" -e "s|^LIVEKIT_URL=.*|LIVEKIT_URL=wss://$DOMAIN|" "$ENVF"
fi
chown root:opencall "$ENVF"; chmod 0640 "$ENVF"
# shellcheck disable=SC1090
. "$ENVF"

lk_state() { cat "$CONF/livekit.yaml" /etc/systemd/system/livekit.service /usr/local/bin/livekit-server 2>/dev/null | sha256sum; }
LK_BEFORE=$(lk_state)

cat > $CONF/livekit.yaml <<EOF
port: 7880
rtc:
  tcp_port: 7881
  port_range_start: 50000
  port_range_end: 60000
  use_external_ip: true
turn:
  enabled: true
  domain: $DOMAIN
  udp_port: 3478
  tls_port: 0
room:
  empty_timeout: 300
  max_participants: 50
keys:
  $LIVEKIT_API_KEY: $LIVEKIT_API_SECRET
logging:
  level: info
EOF
chown root:opencall $CONF/livekit.yaml; chmod 0640 $CONF/livekit.yaml

# ---- systemd ----
cat > /etc/systemd/system/livekit.service <<'EOF'
[Unit]
Description=LiveKit (voz e tela do OpenCall)
After=network-online.target
Wants=network-online.target

[Service]
User=opencall
Group=opencall
ExecStart=/usr/local/bin/livekit-server --config /etc/opencall/livekit.yaml
Restart=always
RestartSec=3
LimitNOFILE=65536
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/opencall.service <<'EOF'
[Unit]
Description=OpenCall (login, painel e salas)
After=network-online.target livekit.service
Wants=network-online.target

[Service]
User=opencall
Group=opencall
EnvironmentFile=/etc/opencall/opencall.env
ExecStart=/usr/local/bin/opencall-server
StateDirectory=opencall
StateDirectoryMode=0750
Restart=always
RestartSec=3
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable livekit opencall >/dev/null 2>&1
# LiveKit carries the calls: restart it only when its config or binary changed,
# so updating the app doesn't drop anyone.
if [ "$LK_BEFORE" != "$(lk_state)" ] || ! systemctl is-active -q livekit; then
  systemctl restart livekit
  sleep 1
fi
systemctl restart opencall

# ---- firewall local ----
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 8080/tcp; ufw allow 7880/tcp; ufw allow 7881/tcp
  ufw allow 3478/udp; ufw allow 50000:60000/udp
fi

sleep 2
systemctl --no-pager --lines=0 status livekit opencall | grep -E "●|Active:"
if [ -f /var/lib/opencall/senhas-iniciais.txt ]; then
  echo; cat /var/lib/opencall/senhas-iniciais.txt
  echo "(anote agora: este arquivo é apagado e não aparece de novo)"
  rm -f /var/lib/opencall/senhas-iniciais.txt
fi

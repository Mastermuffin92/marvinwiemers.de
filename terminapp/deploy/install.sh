#!/usr/bin/env bash
# Richtet die Termin-App auf einem frischen Ubuntu- oder Debian-Server ein.
# Aufruf als root:  bash install.sh termine.example.de
# Mehrfach ausführbar: Vorhandenes (.env, Datenbank, Daten) bleibt erhalten, der Code wird aktualisiert.
set -euo pipefail

# Beim Aktualisieren überschreibt git dieses Skript, während es läuft – deshalb aus einer Kopie ausführen
if [ -z "${TERMIN_COPY:-}" ] && [[ "$0" == *.sh ]] && [ -f "$0" ]; then
  cp "$0" /tmp/termin-install.sh && TERMIN_COPY=1 exec bash /tmp/termin-install.sh "$@"
fi

REPO="${REPO:-https://github.com/Mastermuffin92/marvinwiemers.de.git}"
BRANCH="${BRANCH:-claude/booking-software-timeslots-94hpk6}"
SRC=/opt/termin             # Git-Checkout
APP=$SRC/terminapp          # die App darin
BACKUPS=/var/backups/termin
PORT=3000

say()  { printf '\n\033[1m== %s\033[0m\n' "$*"; }
die()  { printf '\n\033[31mFehler: %s\033[0m\n' "$*" >&2; exit 1; }
ask()  { local v; read -r -p "$1" v </dev/tty; printf '%s' "$v"; }
askpw(){ local v; read -r -s -p "$1" v </dev/tty; echo >&2; printf '%s' "$v"; }
as_app() { runuser -u termin -- "$@"; }

[ "$(id -u)" = 0 ] || die "Bitte als root ausführen (oder mit sudo)."
. /etc/os-release
case "${ID:-}" in ubuntu|debian) ;; *) die "Nur Ubuntu oder Debian werden unterstützt (gefunden: ${PRETTY_NAME:-unbekannt})." ;; esac

DOMAIN="${1:-}"
[ -n "$DOMAIN" ] || DOMAIN=$(ask "Adresse der App (z. B. termine.example.de): ")
DOMAIN=$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##')
[[ "$DOMAIN" =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || die "„$DOMAIN“ ist keine gültige Domain."

say "Pakete installieren"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg git openssl ufw postgresql postgresql-client \
  debian-keyring debian-archive-keyring apt-transport-https unattended-upgrades >/dev/null
if ! command -v node >/dev/null || ! node -v | grep -qE '^v(2[2-9]|[3-9][0-9])'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi
echo "Node $(node -v), $(psql --version | head -1), Caddy $(caddy version | cut -d' ' -f1)"

# Wenig Arbeitsspeicher: Auslagerungsdatei, damit das Bauen nicht abbricht
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$MEM_MB" -lt 3000 ] && ! swapon --show | grep -q .; then
  say "Auslagerungsdatei anlegen (${MEM_MB} MB RAM)"
  fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

say "Benutzer und Code"
id termin >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/termin --shell /usr/sbin/nologin termin
mkdir -p "$BACKUPS" && chown termin:termin "$BACKUPS" && chmod 700 "$BACKUPS"
if [ -d "$SRC/.git" ]; then
  as_app git -C "$SRC" fetch -q --depth 1 origin "$BRANCH"
  as_app git -C "$SRC" reset -q --hard FETCH_HEAD
else
  mkdir -p "$SRC" && chown termin:termin "$SRC"
  as_app git clone -q --depth 1 --branch "$BRANCH" --filter=blob:none --sparse "$REPO" "$SRC"
  as_app git -C "$SRC" sparse-checkout set terminapp
fi
echo "Stand: $(as_app git -C "$SRC" log -1 --format='%h %s')"

say "Datenbank"
NEW_ENV=0
[ -f "$APP/.env" ] || NEW_ENV=1
if ! runuser -u postgres -- psql -Atqc "SELECT 1 FROM pg_roles WHERE rolname = 'termin'" | grep -q 1; then
  runuser -u postgres -- psql -qc "CREATE ROLE termin LOGIN"
fi
runuser -u postgres -- psql -Atqc "SELECT 1 FROM pg_database WHERE datname = 'termin'" | grep -q 1 \
  || runuser -u postgres -- createdb -O termin termin
if [ "$NEW_ENV" = 1 ]; then
  DBPASS=$(openssl rand -hex 24)
  runuser -u postgres -- psql -qc "ALTER ROLE termin PASSWORD '$DBPASS'"
fi

if [ "$NEW_ENV" = 1 ]; then
  say "Zugangsdaten (nur beim ersten Mal)"
  ADMIN_EMAIL=$(ask "Deine E-Mail für den Login: ")
  ADMIN_NAME=$(ask "Dein Name (so sehen dich Kunden): ")
  while :; do
    PW1=$(askpw "Passwort (mind. 10 Zeichen): "); PW2=$(askpw "Passwort wiederholen: ")
    [ "$PW1" = "$PW2" ] && [ "${#PW1}" -ge 10 ] && break
    echo "Passwörter stimmen nicht überein oder sind zu kurz."
  done
  echo
  echo "E-Mail-Versand über SMTP2GO (leer lassen = später einrichten)."
  SMTP_USER=$(ask "SMTP2GO SMTP-Benutzername: ")
  SMTP_PASS=""; MAIL_FROM=""
  if [ -n "$SMTP_USER" ]; then
    SMTP_PASS=$(askpw "SMTP2GO SMTP-Passwort: ")
    # termine.example.de → termine@example.de, example.de → termine@example.de
    MAILDOM=$DOMAIN; [ "$(printf '%s' "$DOMAIN" | tr -cd . | wc -c)" -ge 2 ] && MAILDOM=${DOMAIN#*.}
    MAIL_FROM=$(ask "Absender [${ADMIN_NAME} <termine@${MAILDOM}>]: ")
    [ -n "$MAIL_FROM" ] || MAIL_FROM="${ADMIN_NAME} <termine@${MAILDOM}>"
  fi
  ( umask 077
    cat > "$APP/.env" <<EOF
DATABASE_URL=postgres://termin:${DBPASS}@127.0.0.1:5432/termin
PUBLIC_URL=https://${DOMAIN}
ADMIN_EMAIL=${ADMIN_EMAIL}
ADMIN_PASSWORD=${PW1}
ADMIN_NAME=${ADMIN_NAME}
ADMIN_TIMEZONE=Europe/Berlin
SMTP_HOST=$([ -n "$SMTP_USER" ] && echo mail.smtp2go.com)
SMTP_PORT=587
SMTP_USER=${SMTP_USER}
SMTP_PASS=${SMTP_PASS}
MAIL_FROM=${MAIL_FROM}
MAIL_REPLY_TO=${ADMIN_EMAIL}
RETENTION_DAYS=90
BACKUP_DIR=${BACKUPS}
BACKUP_KEEP=14
EOF
  )
  chown termin:termin "$APP/.env"
fi

say "App bauen (dauert ein paar Minuten)"
cd "$APP"
as_app npm ci --no-audit --no-fund --loglevel=error
as_app npm run build >/tmp/termin-build.log 2>&1 || { tail -30 /tmp/termin-build.log; die "Bauen fehlgeschlagen (ganzes Protokoll: /tmp/termin-build.log)."; }
as_app npm run setup
# Das Startpasswort wird nur zum Anlegen gebraucht – danach nicht im Klartext liegen lassen
sed -i 's/^ADMIN_PASSWORD=.*/ADMIN_PASSWORD=/' "$APP/.env"

say "Dienst einrichten"
cat > /etc/systemd/system/termin.service <<EOF
[Unit]
Description=Termin-App
After=network-online.target postgresql.service
Requires=postgresql.service

[Service]
User=termin
WorkingDirectory=${APP}
Environment=NODE_ENV=production
ExecStart=/usr/bin/npm start -- -p ${PORT} -H 127.0.0.1
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q termin
systemctl restart termin

cat > /etc/caddy/Caddyfile <<EOF
# Termin-App – erzeugt von deploy/install.sh
${DOMAIN} {
	encode zstd gzip
	reverse_proxy 127.0.0.1:${PORT} {
		header_up X-Real-IP {remote_host}
	}
}
EOF
systemctl reload caddy 2>/dev/null || systemctl restart caddy

say "Firewall"
SSH_PORTS=$(ss -tlnpH 2>/dev/null | awk '/sshd/ {n=split($4,a,":"); print a[n]}' | sort -u)
for p in ${SSH_PORTS:-22}; do ufw allow "$p/tcp" >/dev/null; done
ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
echo "Offen: SSH (${SSH_PORTS:-22}), 80, 443"

say "Prüfen"
for i in $(seq 1 30); do curl -fs -o /dev/null "http://127.0.0.1:${PORT}/" && break; sleep 1; done
curl -fs -o /dev/null "http://127.0.0.1:${PORT}/" && echo "✓ App läuft" || { journalctl -u termin -n 30 --no-pager; die "App startet nicht."; }
IP=$(curl -fs4 https://api.ipify.org || hostname -I | awk '{print $1}')
DNS=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1 {print $1}')
if [ "$DNS" = "$IP" ]; then
  echo "✓ ${DOMAIN} zeigt auf diesen Server – HTTPS-Zertifikat wird automatisch geholt."
else
  echo "! ${DOMAIN} zeigt noch nicht auf diesen Server (${DNS:-kein Eintrag}, Server: ${IP})."
  echo "  Lege beim Domain-Anbieter einen A-Eintrag an: ${DOMAIN} → ${IP}"
  echo "  Danach holt sich der Server das Zertifikat von selbst, ohne dass du etwas tun musst."
fi
echo
echo "Fertig: https://${DOMAIN}/admin"
echo "Aktualisieren später:  bash ${APP}/deploy/install.sh ${DOMAIN}"

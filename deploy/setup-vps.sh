#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Jalankan sebagai root: sudo bash deploy/setup-vps.sh"
  exit 1
fi

REPO_URL="https://github.com/SkypeG/SkyLabs-Digital-Website.git"
APP_DIR="/var/www/skylabs"
APP_USER="skylabs"
DOMAIN="blog.skypublicserver.my.id"
ENV_FILE="/etc/skylabs.env"
NODE_MAJOR=22

export DEBIAN_FRONTEND=noninteractive
for source_file in /etc/apt/sources.list.d/*.list; do
  [[ -f "${source_file}" ]] || continue
  first_line="$(head -n 1 "${source_file}")"
  case "${first_line}" in
    deb*|deb-src*|"#"*|"") ;;
    *) mv "${source_file}" "${source_file}.disabled" ;;
  esac
done
apt-get update
apt-get install -y ca-certificates certbot curl git nginx openssl python3-certbot-nginx ufw
curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
apt-get install -y nodejs

if ! id -u "${APP_USER}" >/dev/null 2>&1; then
  useradd -r -m -s /usr/sbin/nologin "${APP_USER}"
fi

if [[ ! -d "${APP_DIR}/.git" ]]; then
  git clone "${REPO_URL}" "${APP_DIR}"
else
  git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" pull --ff-only
fi

install -d -o "${APP_USER}" -g "${APP_USER}" "${APP_DIR}/data"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}"

if [[ ! -f "${ENV_FILE}" ]]; then
  ADMIN_PASSWORD="$(openssl rand -base64 24 | tr -d '/+=')"
  cat > "${ENV_FILE}" <<EOF
HOST=127.0.0.1
PORT=3000
NODE_ENV=production
COOKIE_SECURE=1
ADMIN_PASSWORD=${ADMIN_PASSWORD}
EOF
  chmod 600 "${ENV_FILE}"
  chown "${APP_USER}:${APP_USER}" "${ENV_FILE}"
  echo "Password admin: ${ADMIN_PASSWORD}"
  echo "Simpan password ini sekarang."
else
  echo "File ${ENV_FILE} sudah ada, tidak ditimpa."
fi

install -m 644 "${APP_DIR}/deploy/skylabs.service" /etc/systemd/system/skylabs.service
install -m 644 "${APP_DIR}/deploy/nginx.conf" /etc/nginx/sites-available/skylabs
ln -sfn /etc/nginx/sites-available/skylabs /etc/nginx/sites-enabled/skylabs

nginx -t
systemctl daemon-reload
systemctl enable --now skylabs
systemctl reload nginx

ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

if ! certbot certificates 2>/dev/null | grep -q "${DOMAIN}"; then
  certbot --nginx -d "${DOMAIN}" --agree-tos --non-interactive --register-unsafely-without-email --redirect
fi

systemctl status skylabs --no-pager
echo "Selesai: https://${DOMAIN}"

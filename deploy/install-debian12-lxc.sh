#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SIPAL AirNav — Installer Otomatis untuk Proxmox LXC Debian 12 (Bookworm)
# Cara pakai 1 (dari folder repo):
#   bash deploy/install-debian12-lxc.sh
# Cara pakai 2 (langsung wget dari GitHub):
#   GITHUB_REPO="USERNAME/REPO" bash <(wget -qO- https://raw.githubusercontent.com/USERNAME/REPO/main/deploy/install-debian12-lxc.sh)
#   (tambahkan GITHUB_TOKEN="ghp_..." jika repo Private)
# ==============================================================================

APP_DIR="/opt/sipal-airnav"
APP_USER="sipal"
GITHUB_REPO="${GITHUB_REPO:-}"
GITHUB_BRANCH="${GITHUB_BRANCH:-main}"
GITHUB_TOKEN="${GITHUB_TOKEN:-}"
TMP_DL_DIR=""

cleanup() {
  if [[ -n "$TMP_DL_DIR" && -d "$TMP_DL_DIR" ]]; then
    rm -rf "$TMP_DL_DIR"
  fi
}
trap cleanup EXIT

if [[ $EUID -ne 0 ]]; then
  echo "[ERROR] Jalankan script ini sebagai root (sudo bash deploy/install-debian12-lxc.sh)"
  exit 1
fi

SCRIPT_DIR=""
if [[ -n "${BASH_SOURCE[0]:-}" && -f "${BASH_SOURCE[0]}" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

SRC_DIR=""
if [[ -n "$SCRIPT_DIR" && -f "$SCRIPT_DIR/../package.json" ]]; then
  SRC_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
elif [[ -f "$PWD/package.json" && -f "$PWD/deploy/sipal-airnav.service" ]]; then
  SRC_DIR="$PWD"
fi

echo "==> [1/7] Update paket sistem & install dependensi dasar (Debian 12)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl wget ca-certificates gnupg unzip sqlite3 nginx rsync openssl

if [[ -z "$SRC_DIR" ]]; then
  if [[ -z "$GITHUB_REPO" ]]; then
    echo "[ERROR] Source kode aplikasi tidak ditemukan di folder ini."
    echo "        Jalankan dari dalam folder repo, atau isi GITHUB_REPO='username/repo'."
    exit 1
  fi
  echo "==> [1b] Mengunduh source kode dari GitHub (${GITHUB_REPO} @ ${GITHUB_BRANCH})..."
  TMP_DL_DIR="$(mktemp -d /tmp/sipal-gh-XXXXXX)"
  if [[ -n "$GITHUB_TOKEN" ]]; then
    wget -q --header="Authorization: Bearer ${GITHUB_TOKEN}" \
      --header="Accept: application/vnd.github+json" \
      -O "${TMP_DL_DIR}/repo.zip" \
      "https://api.github.com/repos/${GITHUB_REPO}/zipball/${GITHUB_BRANCH}"
  else
    wget -q -O "${TMP_DL_DIR}/repo.zip" \
      "https://github.com/${GITHUB_REPO}/archive/refs/heads/${GITHUB_BRANCH}.zip"
  fi
  unzip -oq "${TMP_DL_DIR}/repo.zip" -d "${TMP_DL_DIR}/extracted"
  SRC_DIR="$(find "${TMP_DL_DIR}/extracted" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  if [[ -z "$SRC_DIR" || ! -f "$SRC_DIR/package.json" ]]; then
    echo "[ERROR] File arsip GitHub tidak valid atau kosong."
    exit 1
  fi
fi

echo "==> [2/7] Memeriksa & menginstall Node.js 24 LTS..."
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 24 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -qq nodejs
fi
echo "    Node.js terpasang: $(node -v) | npm: $(npm -v)"

echo "==> [3/7] Membuat user sistem '$APP_USER' & menyalin aplikasi ke $APP_DIR..."
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
fi

mkdir -p "$APP_DIR"
if [[ "$SRC_DIR" != "$APP_DIR" ]]; then
  rsync -a --delete \
    --exclude 'node_modules' \
    --exclude 'client/node_modules' \
    --exclude 'data' \
    --exclude 'uploads' \
    --exclude '.env' \
    --exclude '.git' \
    "$SRC_DIR/" "$APP_DIR/"
fi
mkdir -p "$APP_DIR/data/backups" "$APP_DIR/uploads"

echo "==> [4/7] Menyiapkan file konfigurasi produksi (.env)..."
if [[ ! -f "$APP_DIR/.env" ]]; then
  RAND_SECRET="$(openssl rand -hex 32)"
  cat > "$APP_DIR/.env" <<EOF
NODE_ENV=production
PORT=3000
HOST=127.0.0.1
SIPAL_SECRET=${RAND_SECRET}
HIDE_DEMO_ACCOUNTS=true
EOF
  chmod 600 "$APP_DIR/.env"
  echo "    File .env baru dibuat dengan SIPAL_SECRET acak 64 karakter."
else
  echo "    File .env sudah ada, dipertahankan."
fi

echo "==> [5/7] Install dependensi npm & build frontend produksi..."
cd "$APP_DIR"
export CI=true
export npm_config_audit=false
export npm_config_fund=false
export npm_config_update_notifier=false
export npm_config_progress=false
timeout 300 npm install --omit=dev --no-audit --no-fund --loglevel=error </dev/null
timeout 300 npm --prefix client install --no-audit --no-fund --loglevel=error </dev/null
timeout 300 npm run build </dev/null
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
chmod 600 "$APP_DIR/.env"
chmod +x "$APP_DIR/deploy/update-debian12-lxc.sh" "$APP_DIR/deploy/install-debian12-lxc.sh"
ln -sf "$APP_DIR/deploy/update-debian12-lxc.sh" /usr/local/bin/sipal-update

echo "==> [6/7] Memasang service systemd & Nginx Reverse Proxy..."
cp "$APP_DIR/deploy/sipal-airnav.service" /etc/systemd/system/sipal-airnav.service
systemctl daemon-reload
systemctl enable --now sipal-airnav.service
systemctl restart sipal-airnav.service

cp "$APP_DIR/deploy/nginx-sipal-airnav.conf" /etc/nginx/sites-available/sipal-airnav
ln -sf /etc/nginx/sites-available/sipal-airnav /etc/nginx/sites-enabled/sipal-airnav
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx
systemctl reload nginx

echo "==> [7/7] Memasang auto-backup harian SQLite (/etc/cron.daily/sipal-airnav-backup)..."
cat > /etc/cron.daily/sipal-airnav-backup <<'CRONEOF'
#!/usr/bin/env bash
set -euo pipefail
BACKUP_DIR="/opt/sipal-airnav/data/backups/daily-db"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
if [[ -f /opt/sipal-airnav/data/airnav.db ]]; then
  sqlite3 /opt/sipal-airnav/data/airnav.db ".backup '${BACKUP_DIR}/airnav-${STAMP}.db'"
  find "$BACKUP_DIR" -name 'airnav-*.db' -type f -mtime +14 -delete
fi
CRONEOF
chmod +x /etc/cron.daily/sipal-airnav-backup

echo "==> Verifikasi layanan aktif..."
for i in $(seq 1 20); do
  if curl -fsS --max-time 2 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

IP_ADDR="$(hostname -I | awk '{print $1}')"
echo ""
echo "=================================================================="
echo "  INSTALASI SIPAL AIRNAV DI DEBIAN 12 LXC SELESAI!"
echo "=================================================================="
echo "  URL Akses  : http://${IP_ADDR}"
echo "  Update CLI : sipal-update   (anti-stuck + auto-restart)"
echo "  Cek Status : systemctl status sipal-airnav"
echo "  Cek Log    : journalctl -u sipal-airnav -f"
echo "  Folder App : ${APP_DIR}"
echo "  Data & DB  : ${APP_DIR}/data/airnav.db"
echo "  Lampiran   : ${APP_DIR}/uploads/"
echo "=================================================================="
echo "  PENTING: Segera login sebagai 'admin' (password awal: admin123)"
echo "  lalu GANTI PASSWORD di menu Pengguna & Profil!"
echo "=================================================================="

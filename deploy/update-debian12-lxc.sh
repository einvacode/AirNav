#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SIPAL AirNav — Updater Anti-Stuck untuk Proxmox LXC Debian 12
# Pemakaian:
#   sipal-update                       (ambil repo/branch/token dari database app)
#   sipal-update --force-npm           (paksa jalankan ulang npm install)
#   GITHUB_REPO="einvacode/AirNav" sipal-update
# ==============================================================================

APP_DIR="/opt/sipal-airnav"
APP_USER="sipal"
DB_PATH="${APP_DIR}/data/airnav.db"
LOCK_FILE="/var/lock/sipal-airnav-update.lock"
FORCE_NPM=0

for arg in "$@"; do
  case "$arg" in
    --force-npm) FORCE_NPM=1 ;;
  esac
done

if [[ $EUID -ne 0 ]]; then
  echo "[ERROR] Jalankan sebagai root: sudo sipal-update"
  exit 1
fi

# 1. Cegah dua proses update berjalan bersamaan (anti bentrok npm/file)
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "[ERROR] Proses sipal-update lain sedang berjalan. Tunggu sampai selesai."
  exit 1
fi

TMP_DIR="$(mktemp -d /tmp/sipal-upd-XXXXXX)"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

# 2. Baca konfigurasi GitHub dari env var atau otomatis dari database SQLite aplikasi
read_db_setting() {
  local key="$1"
  if [[ -f "$DB_PATH" ]] && command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 "$DB_PATH" "SELECT value FROM app_settings WHERE key='${key}' LIMIT 1;" 2>/dev/null || true
  fi
}

GITHUB_REPO="${GITHUB_REPO:-$(read_db_setting github_repo)}"
GITHUB_BRANCH="${GITHUB_BRANCH:-$(read_db_setting github_branch)}"
GITHUB_TOKEN="${GITHUB_TOKEN:-$(read_db_setting github_token)}"

GITHUB_REPO="${GITHUB_REPO:-einvacode/AirNav}"
GITHUB_BRANCH="${GITHUB_BRANCH:-main}"

echo "=================================================================="
echo "  SIPAL AirNav — Safe Update (${GITHUB_REPO} @ ${GITHUB_BRANCH})"
echo "=================================================================="

# 3. Backup pengaman SQLite hot-backup sebelum menyentuh file apa pun
echo "==> [1/6] Membuat hot-backup database SQLite..."
BACKUP_DIR="${APP_DIR}/data/backups/pre-update"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
if [[ -f "$DB_PATH" ]]; then
  sqlite3 "$DB_PATH" ".backup '${BACKUP_DIR}/airnav-pre-update-${STAMP}.db'"
  find "$BACKUP_DIR" -name 'airnav-pre-update-*.db' -type f -mtime +14 -delete
  echo "    Backup tersimpan: ${BACKUP_DIR}/airnav-pre-update-${STAMP}.db"
fi

# 4. Download arsip dari GitHub dengan batas waktu ketat (anti hang jaringan)
echo "==> [2/6] Mengunduh kode terbaru dari GitHub..."
ZIP_FILE="${TMP_DIR}/repo.zip"
if [[ -n "$GITHUB_TOKEN" ]]; then
  timeout 120 wget -q --tries=2 --timeout=30 \
    --header="Authorization: Bearer ${GITHUB_TOKEN}" \
    --header="Accept: application/vnd.github+json" \
    -O "$ZIP_FILE" \
    "https://api.github.com/repos/${GITHUB_REPO}/zipball/${GITHUB_BRANCH}"
else
  timeout 120 wget -q --tries=2 --timeout=30 \
    -O "$ZIP_FILE" \
    "https://github.com/${GITHUB_REPO}/archive/refs/heads/${GITHUB_BRANCH}.zip"
fi

mkdir -p "${TMP_DIR}/extracted"
unzip -oq "$ZIP_FILE" -d "${TMP_DIR}/extracted"
SRC_DIR="$(find "${TMP_DIR}/extracted" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
if [[ -z "$SRC_DIR" || ! -f "$SRC_DIR/package.json" ]]; then
  echo "[ERROR] Arsip yang diunduh dari GitHub tidak valid."
  exit 1
fi

# 5. Catat hash package.json sebelum sync untuk deteksi perubahan dependensi npm
hash_file() {
  if [[ -f "$1" ]]; then sha256sum "$1" | awk '{print $1}'; else echo ""; fi
}
OLD_SRV_PKG="$(hash_file "${APP_DIR}/package.json")"
OLD_CLI_PKG="$(hash_file "${APP_DIR}/client/package.json")"

echo "==> [3/6] Menyinkronkan file kode (data/, uploads/, .env, node_modules/ aman)..."
rsync -a --delete \
  --exclude 'node_modules' \
  --exclude 'client/node_modules' \
  --exclude 'client/dist' \
  --exclude 'data' \
  --exclude 'uploads' \
  --exclude '.env' \
  --exclude '.git' \
  "${SRC_DIR}/" "${APP_DIR}/"

NEW_SRV_PKG="$(hash_file "${APP_DIR}/package.json")"
NEW_CLI_PKG="$(hash_file "${APP_DIR}/client/package.json")"

# 6. Jalankan npm install hanya jika package.json berubah (non-interaktif + timeout 5 menit)
echo "==> [4/6] Memeriksa dependensi npm & build frontend produksi..."
cd "$APP_DIR"
export CI=true
export npm_config_audit=false
export npm_config_fund=false
export npm_config_update_notifier=false
export npm_config_progress=false

if [[ "$FORCE_NPM" -eq 1 || "$OLD_SRV_PKG" != "$NEW_SRV_PKG" || ! -d "${APP_DIR}/node_modules" ]]; then
  echo "    Menjalankan npm install backend (--omit=dev --no-audit --no-fund)..."
  timeout 300 npm install --omit=dev --no-audit --no-fund --prefer-offline --loglevel=error </dev/null
else
  echo "    package.json backend tidak berubah — lewati npm install backend."
fi

if [[ "$FORCE_NPM" -eq 1 || "$OLD_CLI_PKG" != "$NEW_CLI_PKG" || ! -d "${APP_DIR}/client/node_modules" ]]; then
  echo "    Menjalankan npm install frontend (--no-audit --no-fund)..."
  timeout 300 npm --prefix client install --no-audit --no-fund --prefer-offline --loglevel=error </dev/null
else
  echo "    client/package.json tidak berubah — lewati npm install frontend."
fi

echo "    Menjalankan npm run build..."
timeout 300 npm run build </dev/null

# Pastikan kepemilikan & izin file tetap benar
chown -R "${APP_USER}:${APP_USER}" "$APP_DIR"
if [[ -f "${APP_DIR}/.env" ]]; then
  chmod 600 "${APP_DIR}/.env"
fi

# Perbarui unit systemd & shortcut CLI jika ikut berubah di repo
if [[ -f "${APP_DIR}/deploy/sipal-airnav.service" ]]; then
  cp "${APP_DIR}/deploy/sipal-airnav.service" /etc/systemd/system/sipal-airnav.service
  systemctl daemon-reload
fi
if [[ -f "${APP_DIR}/deploy/update-debian12-lxc.sh" ]]; then
  chmod +x "${APP_DIR}/deploy/update-debian12-lxc.sh"
  ln -sf "${APP_DIR}/deploy/update-debian12-lxc.sh" /usr/local/bin/sipal-update
fi

# 7. Restart service & reload Nginx secara bersih
echo "==> [5/6] Merestart layanan sipal-airnav & reload Nginx..."
systemctl restart sipal-airnav.service
if nginx -t >/dev/null 2>&1; then
  systemctl reload nginx
fi

# 8. Verifikasi aplikasi benar-benar aktif & sehat (maks 20 detik)
echo "==> [6/6] Verifikasi kesehatan server (http://127.0.0.1:3000/api/health)..."
OK=0
for i in $(seq 1 20); do
  if curl -fsS --max-time 2 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    OK=1
    break
  fi
  sleep 1
done

if [[ "$OK" -eq 1 ]]; then
  HEALTH_JSON="$(curl -fsS http://127.0.0.1:3000/api/health)"
  echo ""
  echo "=================================================================="
  echo "  UPDATE SIPAL AIRNAV BERHASIL & SERVER AKTIF!"
  echo "  Health: ${HEALTH_JSON}"
  echo "=================================================================="
else
  echo ""
  echo "[ERROR] Server belum merespons setelah 20 detik! Log terbaru:"
  journalctl -u sipal-airnav -n 40 --no-pager
  exit 1
fi

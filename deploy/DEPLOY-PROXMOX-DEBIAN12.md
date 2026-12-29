# Panduan Deploy SIPAL AirNav di Proxmox VE (LXC Debian 12)

Panduan ini dirancang khusus untuk deployment **SIPAL AirNav Multi-Tenant** di **Proxmox LXC Debian 12 (Bookworm)** dengan Nginx Reverse Proxy, `systemd` auto-restart, keamanan produksi (`.env` + rate-limiter + akun demo disembunyikan), dan backup harian otomatis.

---

## 1. Spesifikasi LXC Debian 12 yang Disarankan di Proxmox
- **Template**: `debian-12-standard` (Unprivileged Container direkomendasikan)
- **CPU**: `2 vCPU` (cukup untuk puluhan cabang & ribuan peralatan; bisa dinaikkan ke 4 vCPU bila diperlukan)
- **RAM**: `2048 MB` (2 GB) + Swap `512 MB`
- **Disk**: `20 GB` (atau `40–100 GB` jika banyak upload foto kerusakan & manual PDF)
- **Network**: IP Static di jaringan server/VLAN kantor (misal `10.10.20.50/24`)

---

## 2. Kirim Kode Aplikasi ke LXC Debian 12

### Opsi A — Via `wget` dari GitHub (Paling Cepat & Tanpa Install Git)

Pertama, pastikan kode aplikasi lokal Windows Anda sudah di-push ke GitHub melalui menu **Backup & Sync GitHub → Tab Update Kode Aplikasi → Push Kode ke GitHub**.

#### 1) Jika Repository GitHub **Public**:
Masuk ke konsol LXC Debian 12 sebagai `root`, lalu jalankan (ganti `USERNAME` dan `NAMA-REPO`, serta `main` bila branch Anda berbeda):
```bash
apt update && apt install -y wget unzip
wget -O /tmp/sipal.zip https://github.com/USERNAME/NAMA-REPO/archive/refs/heads/main.zip
rm -rf /tmp/sipal-src && mkdir -p /tmp/sipal-src
unzip -oq /tmp/sipal.zip -d /tmp/sipal-src
cd /tmp/sipal-src/*
bash deploy/install-debian12-lxc.sh
```
Atau versi **1 baris langsung**:
```bash
apt update && apt install -y wget
wget -qO /tmp/install-sipal.sh https://raw.githubusercontent.com/USERNAME/NAMA-REPO/main/deploy/install-debian12-lxc.sh
GITHUB_REPO="USERNAME/NAMA-REPO" GITHUB_BRANCH="main" bash /tmp/install-sipal.sh
```

#### 2) Jika Repository GitHub **Private** (Direkomendasikan untuk Internal AirNav):
Siapkan **GitHub Personal Access Token (PAT)** Anda (`ghp_...` atau `github_pat_...`), lalu jalankan di konsol LXC Debian 12:
```bash
apt update && apt install -y wget unzip
wget --header="Authorization: Bearer TOKEN_GITHUB_ANDA" \
  --header="Accept: application/vnd.github+json" \
  -O /tmp/sipal.zip \
  https://api.github.com/repos/USERNAME/NAMA-REPO/zipball/main
rm -rf /tmp/sipal-src && mkdir -p /tmp/sipal-src
unzip -oq /tmp/sipal.zip -d /tmp/sipal-src
cd /tmp/sipal-src/*
bash deploy/install-debian12-lxc.sh
```

### Opsi B — Via `git clone` dari GitHub
```bash
apt update && apt install -y git
git clone https://github.com/USERNAME/NAMA-REPO.git /opt/sipal-airnav
cd /opt/sipal-airnav
bash deploy/install-debian12-lxc.sh
```

### Opsi C — Copy Langsung dari Windows ke LXC via SCP
Dari PowerShell Windows Anda (di folder `d:\AirNav`), kompres tanpa `node_modules` lalu kirim ke LXC:
```powershell
tar --exclude=node_modules --exclude=client/node_modules --exclude=client/dist -czf sipal-airnav.tar.gz -C d:\AirNav .
scp sipal-airnav.tar.gz root@<IP-LXC>:/tmp/
```
Lalu di dalam konsol LXC Debian 12:
```bash
mkdir -p /opt/sipal-airnav
tar -xzf /tmp/sipal-airnav.tar.gz -C /opt/sipal-airnav
cd /opt/sipal-airnav
bash deploy/install-debian12-lxc.sh
```

> **Catatan:** Jika Anda ingin membawa database & foto yang sudah Anda isi di laptop lokal Windows, sertakan juga folder `data/` dan `uploads/` saat copy, lalu jalankan `chown -R sipal:sipal /opt/sipal-airnav/data /opt/sipal-airnav/uploads && systemctl restart sipal-airnav`.

---

## 3. Verifikasi Layanan Setelah Install
```bash
# Cek status aplikasi
systemctl status sipal-airnav

# Lihat log real-time
journalctl -u sipal-airnav -f

# Cek health endpoint
curl http://127.0.0.1:3000/api/health
```
Akses aplikasi di browser melalui `http://<IP-LXC>` (port 80 lewat Nginx).

---

## 4. Aktifkan HTTPS (Wajib untuk Operasional Banyak Cabang)
- **Jika pakai domain publik / internal + Certbot**:
  ```bash
  apt install -y certbot python3-certbot-nginx
  # Ubah server_name _ menjadi domain Anda di /etc/nginx/sites-available/sipal-airnav
  certbot --nginx -d sipal.domain-anda.id
  ```
- **Jika Proxmox Anda sudah punya Nginx Proxy Manager / Caddy / Traefik / Cloudflare Tunnel**:
  Cukup arahkan proxy host ke `http://<IP-LXC>:80` (atau ubah `HOST=0.0.0.0` di `/opt/sipal-airnav/.env` dan arahkan ke port `3000`).

---

## 5. Daftar Periksa Keamanan Produksi
1. **Ganti password default** `admin` (dan nonaktifkan akun demo yang tidak dipakai di menu **Pengguna & Profil**).
2. Pastikan `HIDE_DEMO_ACCOUNTS=true` di `/opt/sipal-airnav/.env` (otomatis diaktifkan oleh installer sehingga kotak akun demo di halaman Login tersembunyi).
3. **Backup otomatis sudah aktif**:
   - Hot backup SQLite harian otomatis tersimpan di `/opt/sipal-airnav/data/backups/daily-db/` (retensi 14 hari).
   - Aktifkan juga **Proxmox Backup Server (PBS) / Snapshot LXC** harian dan **Sync GitHub** dari dalam aplikasi.
4. **Update Aplikasi Anti-Stuck di Masa Depan** (pilih salah satu):
   - **Dari Web UI (1 Klik, Otomatis Restart & Reload Browser)**: Buka menu **Backup & Sync GitHub → Tab Update Kode Aplikasi → Tarik Update Aplikasi Sekarang**. Proses berjalan di background (bebas timeout Nginx), otomatis menjalankan `npm install` jika `package.json` berubah, mem-build ulang frontend, merestart service `sipal-airnav` via `systemd`, dan memuat ulang browser otomatis.
   - **Dari Console LXC Debian 12 (1 Perintah CLI)**:
     ```bash
     sipal-update
     ```
     *(Gunakan `sipal-update --force-npm` jika ingin memaksa install ulang semua paket npm. Script otomatis membuat hot-backup SQLite, memasang lock `flock`, memberi timeout pada `wget`/`npm`/`build`, merestart `sipal-airnav` & reload `nginx`, lalu memverifikasi `/api/health`.)*

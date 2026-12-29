# SIPAL AirNav — Sistem Informasi Pemeliharaan & Riwayat Peralatan CNS-ATM

Aplikasi web lokal & jaringan kantor (LAN) berbasis **Node.js + Express + SQLite + React** untuk memantau siklus hidup lengkap peralatan navigasi penerbangan AirNav Indonesia: mulai dari tanggal pembelian, pemasangan & commissioning, riwayat pemeliharaan, pergantian part (S/N lama → baru), jadwal pemeliharaan berkala, stok suku cadang, lampiran foto/dokumen, QR Code label aset, hingga export laporan **PDF & Excel**.

## Fitur Utama
1. **Master Peralatan CNS-ATM Lengkap** (COM, NAV, SUR, ATM, SUP):
   - Identitas alat (Kode Alat, BMN, Merk, Model, Serial Number, Lokasi, Frekuensi, Daya)
   - Siklus hidup: Tanggal Beli, Nilai Perolehan, Vendor, PO, Garansi, Tanggal Terpasang, Commissioning, Nomor BA
   - **Kartu Riwayat Alat (Equipment History Card)** dengan **Timeline Kronologis** terpadu
2. **Riwayat Pemeliharaan (E-Logbook)**:
   - Preventive, Corrective, Kalibrasi/Flight Check, Inspeksi, Instalasi
   - Work Order, downtime, gejala, root cause, tindakan, parameter ukur, status alat otomatis terbarui, dan pencatatan ganti part langsung
3. **Pergantian Part & Stok Suku Cadang (Terhubung Otomatis)**:
   - Pelacakan Serial Number Part Lama → Part Baru & disposisi part lama (Scrap / Repair / Kalibrasi / Disimpan)
   - Pengurangan stok gudang otomatis saat part dipasang + peringatan stok menipis + histori mutasi stok
4. **Jadwal Pemeliharaan Berkala (Preventive Maintenance)**:
   - Interval Harian, Mingguan, Bulanan, Triwulanan, Semesteran, Tahunan, atau Kustom
   - Peringatan jadwal terlambat (Overdue) & mendekati jatuh tempo (≤ 7 hari), checklist, serta 1-klik **Kerjakan & Catat Log**
5. **QR Code per Alat & Cetak Label Stiker**:
   - Cetak label QR Code satuan maupun massal untuk ditempel di rak/peralatan
   - Scan QR / Barcode scanner untuk langsung membuka kartu riwayat alat
6. **Upload Lampiran Foto & Dokumen**:
   - Simpan foto kondisi alat, foto kerusakan/perbaikan, Berita Acara (BA), sertifikat kalibrasi, dan manual PDF
7. **Export Laporan PDF & Excel (.xlsx)**:
   - Kartu Riwayat Alat (PDF & Excel), Daftar Inventaris Alat (Excel), Laporan Pemeliharaan (PDF & Excel), Laporan Pergantian Part & Stok Gudang (PDF & Excel)
8. **Multi-User & Hak Akses (LAN Ready)**:
   - `Admin` (penuh), `Teknisi` (input & edit), `Viewer` (lihat & export laporan)

## Cara Menjalankan Aplikasi

```powershell
# 1. Build tampilan frontend (sekali saja atau setelah ada perubahan kode)
npm run build

# 2. Jalankan server lokal & LAN (port default 3000)
npm start
```

Saat server berjalan, aplikasi dapat diakses melalui:
- Komputer lokal: `http://localhost:3000`
- Komputer / HP lain dalam 1 jaringan Wi-Fi / LAN kantor: `http://<IP-KOMPUTER>:3000` (IP ditampilkan otomatis di terminal saat server dijalankan).

## Akun Bawaan (Default)
| Role | Username | Password |
| :--- | :--- | :--- |
| Administrator | `admin` | `admin123` |
| Teknisi CNS-ATM | `teknisi` | `teknisi123` |
| Viewer / Supervisor | `viewer` | `viewer123` |

> Disarankan mengganti password default melalui menu **Pengguna & Cabang** setelah pertama kali login.

## Lokasi Penyimpanan Data
- Database SQLite: `data/airnav.db` (cukup backup file ini untuk mencadangkan seluruh data!)
- File Upload (Foto & Dokumen): `uploads/`

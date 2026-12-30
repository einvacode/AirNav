import express from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { hasBranchAccess, isHqRole, resolveTargetBranchId } from '../tenant.js';
import { logAudit } from '../audit.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    if (name.endsWith('.xlsx') || name.endsWith('.csv')) {
      return cb(null, true);
    }
    cb(new Error('Format file harus Excel (.xlsx) atau CSV (.csv).'));
  },
});

const VALID_ENTITIES = new Set(['equipment', 'spare_parts', 'test_equipment', 'pm_schedules']);

const FREQ_DEFAULT_DAYS = {
  DAILY: 1,
  WEEKLY: 7,
  MONTHLY: 30,
  QUARTERLY: 90,
  SEMIANNUAL: 180,
  ANNUAL: 365,
  CUSTOM: 30,
};

// ============================================================================
// SCHEMA DEFINITIONS (Headers, Aliases, Templates & Instructions)
// ============================================================================
const ENTITY_SPECS = {
  equipment: {
    label: 'Daftar Peralatan CNS-ATM',
    filename: 'Template-Import-Peralatan-SIPAL-AirNav.xlsx',
    sheetName: 'Data Peralatan',
    columns: [
      { key: 'code', header: 'Kode Alat*', width: 18, required: true, desc: 'Kode unik aset (cth: COM-VHF-005). Wajib diisi.', aliases: ['kode alat', 'kode', 'code', 'equipment_code', 'asset_code'] },
      { key: 'name', header: 'Nama Peralatan*', width: 32, required: true, desc: 'Nama lengkap peralatan CNS-ATM. Wajib diisi.', aliases: ['nama peralatan', 'nama alat', 'nama', 'name', 'equipment_name'] },
      { key: 'category', header: 'Kategori*', width: 13, required: true, desc: 'Pilihan: COM, NAV, SUR, ATM, atau SUP. Wajib diisi.', aliases: ['kategori', 'category', 'bidang'] },
      { key: 'sub_category', header: 'Sub Kategori', width: 18, required: false, desc: 'Opsional (cth: VHF Air-Ground, DVOR/DME, Radar MSSR, UPS).', aliases: ['sub kategori', 'sub_category', 'subkategori', 'tipe'] },
      { key: 'brand', header: 'Merk', width: 18, required: false, desc: 'Pabrikan / merk (cth: Rohde & Schwarz, Indra, Thales).', aliases: ['merk', 'merek', 'brand', 'pabrikan'] },
      { key: 'model', header: 'Model / Tipe', width: 18, required: false, desc: 'Model/seri perangkat (cth: Series 4200, Normarc 7000).', aliases: ['model / tipe', 'model', 'seri'] },
      { key: 'serial_number', header: 'Serial Number', width: 20, required: false, desc: 'Nomor seri pabrikan (S/N).', aliases: ['serial number', 's/n', 'sn', 'serial_number', 'no seri'] },
      { key: 'asset_number', header: 'No. BMN', width: 20, required: false, desc: 'Nomor registrasi aset / BMN AirNav.', aliases: ['no. bmn', 'no bmn', 'bmn', 'asset_number', 'no aset'] },
      { key: 'location', header: 'Lokasi*', width: 26, required: true, desc: 'Lokasi fisik pemasangan (cth: Shelter TX Utara, Ruang Peralatan Tower). Wajib diisi.', aliases: ['lokasi', 'location', 'ruang', 'shelter'] },
      { key: 'status', header: 'Status', width: 15, required: false, desc: 'NORMAL (default), DEGRADED, MAINTENANCE, FAULT, atau DECOMMISSIONED.', aliases: ['status', 'kondisi'] },
      { key: 'branch_code', header: 'Kode Cabang (HQ)', width: 16, required: false, desc: 'Khusus HQ: Kode ICAO cabang (cth: WIII, WARR, WADD, WAAA). User cabang otomatis ke cabang sendiri.', aliases: ['kode cabang (hq)', 'kode cabang', 'cabang', 'branch_code', 'icao'] },
      { key: 'purchase_date', header: 'Tgl Beli', width: 14, required: false, desc: 'Format YYYY-MM-DD (cth: 2024-03-15) atau DD/MM/YYYY.', aliases: ['tgl beli', 'tanggal beli', 'purchase_date'] },
      { key: 'purchase_price', header: 'Nilai Perolehan (Rp)', width: 19, required: false, desc: 'Angka rupiah tanpa satuan (cth: 250000000).', aliases: ['nilai perolehan (rp)', 'nilai perolehan', 'harga', 'purchase_price'] },
      { key: 'vendor', header: 'Vendor', width: 22, required: false, desc: 'Nama penyedia / kontraktor pengadaan.', aliases: ['vendor', 'penyedia', 'supplier'] },
      { key: 'po_number', header: 'No. PO / Kontrak', width: 20, required: false, desc: 'Nomor PO atau Kontrak pengadaan.', aliases: ['no. po / kontrak', 'no po', 'po_number', 'kontrak'] },
      { key: 'warranty_until', header: 'Garansi s/d', width: 14, required: false, desc: 'Tanggal akhir garansi (YYYY-MM-DD).', aliases: ['garansi s/d', 'garansi', 'warranty_until'] },
      { key: 'install_date', header: 'Tgl Terpasang', width: 14, required: false, desc: 'Tanggal instalasi di lokasi (YYYY-MM-DD).', aliases: ['tgl terpasang', 'tgl pasang', 'tanggal pasang', 'install_date'] },
      { key: 'commissioning_date', header: 'Tgl Commissioning', width: 16, required: false, desc: 'Tanggal mulai beroperasi resmi (YYYY-MM-DD).', aliases: ['tgl commissioning', 'tgl komisioning', 'commissioning_date'] },
      { key: 'ba_install_number', header: 'No. BA Pemasangan', width: 22, required: false, desc: 'Nomor Berita Acara pemasangan / uji terima.', aliases: ['no. ba pemasangan', 'no ba', 'ba_install_number'] },
      { key: 'expected_life_years', header: 'Usia Ekonomis (Thn)', width: 17, required: false, desc: 'Estimasi umur ekonomis dalam tahun (default: 10).', aliases: ['usia ekonomis (thn)', 'usia ekonomis', 'expected_life_years'] },
      { key: 'frequency', header: 'Frekuensi', width: 18, required: false, desc: 'Frekuensi operasi (cth: 118.100 MHz, 113.6 MHz).', aliases: ['frekuensi', 'frequency'] },
      { key: 'power_rating', header: 'Daya / Power', width: 15, required: false, desc: 'Spesifikasi daya (cth: 50W RF, 30 kVA).', aliases: ['daya / power', 'daya', 'power_rating', 'power'] },
      { key: 'redundancy_mode', header: 'Redundansi', width: 20, required: false, desc: 'DUAL_ACTIVE_STANDBY (default), DUAL_MAIN_MAIN, atau SINGLE.', aliases: ['redundansi', 'redundancy_mode'] },
      { key: 'firmware_version', header: 'Versi Firmware', width: 16, required: false, desc: 'Versi firmware/software terpasang saat ini.', aliases: ['versi firmware', 'firmware', 'firmware_version'] },
      { key: 'specs_notes', header: 'Catatan Spesifikasi', width: 28, required: false, desc: 'Catatan teknis tambahan.', aliases: ['catatan spesifikasi', 'catatan', 'specs_notes', 'notes'] },
    ],
    samples: [
      {
        code: 'COM-VHF-IMP01',
        name: 'VHF Air-Ground Transceiver Tower Ch-1',
        category: 'COM',
        sub_category: 'VHF Air-Ground',
        brand: 'Rohde & Schwarz',
        model: 'Series 4200 XU4200',
        serial_number: 'RS-4200-88101',
        asset_number: 'BMN-AN-2025-101',
        location: 'Shelter TX Utama',
        status: 'NORMAL',
        branch_code: 'WIII',
        purchase_date: '2024-05-10',
        purchase_price: 285000000,
        vendor: 'PT Rohde & Schwarz Indonesia',
        po_number: 'PO/AN/2024/0510',
        warranty_until: '2027-05-10',
        install_date: '2024-06-01',
        commissioning_date: '2024-06-15',
        ba_install_number: 'BA/CNS/2024/061',
        expected_life_years: 10,
        frequency: '118.100 MHz',
        power_rating: '50W RF',
        redundancy_mode: 'DUAL_ACTIVE_STANDBY',
        firmware_version: 'v4.8.2',
        specs_notes: 'Contoh baris 1 — hapus atau ganti dengan data asli Anda',
      },
      {
        code: 'SUP-UPS-IMP02',
        name: 'UPS Online Double Conversion 20 kVA',
        category: 'SUP',
        sub_category: 'UPS Server Room',
        brand: 'APC Schneider',
        model: 'Galaxy VS 20kVA',
        serial_number: 'APC-GVS-20992',
        asset_number: 'BMN-AN-2025-102',
        location: 'Ruang Power Gedung Operasi',
        status: 'NORMAL',
        branch_code: 'WIII',
        purchase_date: '2024-08-20',
        purchase_price: 195000000,
        vendor: 'PT Schneider Electric Indonesia',
        po_number: 'PO/AN/2024/0820',
        warranty_until: '2027-08-20',
        install_date: '2024-09-05',
        commissioning_date: '2024-09-10',
        ba_install_number: 'BA/SUP/2024/091',
        expected_life_years: 8,
        frequency: '50 Hz',
        power_rating: '20 kVA / 3-Phase',
        redundancy_mode: 'DUAL_ACTIVE_STANDBY',
        firmware_version: 'v2.4.1',
        specs_notes: 'Contoh baris 2 — hapus atau ganti dengan data asli Anda',
      },
    ],
  },

  spare_parts: {
    label: 'Master & Stok Spare Part Gudang AMO',
    filename: 'Template-Import-SparePart-SIPAL-AirNav.xlsx',
    sheetName: 'Data Spare Part',
    columns: [
      { key: 'part_code', header: 'Kode Part*', width: 18, required: true, desc: 'Kode unik gudang (cth: SP-FAN-4200). Wajib diisi.', aliases: ['kode part', 'part_code', 'kode'] },
      { key: 'part_number', header: 'Part Number*', width: 20, required: true, desc: 'Part Number pabrikan (P/N). Wajib diisi.', aliases: ['part number', 'part_number', 'p/n', 'pn'] },
      { key: 'name', header: 'Nama Spare Part*', width: 32, required: true, desc: 'Nama lengkap komponen / modul. Wajib diisi.', aliases: ['nama spare part', 'nama part', 'nama', 'name'] },
      { key: 'category', header: 'Kategori*', width: 13, required: true, desc: 'COM, NAV, SUR, ATM, SUP, atau GENERAL. Wajib diisi.', aliases: ['kategori', 'category'] },
      { key: 'brand', header: 'Merk', width: 18, required: false, desc: 'Merk pabrikan komponen (cth: Delta, Panasonic, R&S).', aliases: ['merk', 'merek', 'brand'] },
      { key: 'compatible_equipment', header: 'Kompatibel Alat', width: 24, required: false, desc: 'Daftar tipe alat yang cocok (cth: VHF R&S 4200, UPS APC).', aliases: ['kompatibel alat', 'kompatibel', 'compatible_equipment'] },
      { key: 'storage_location', header: 'Lokasi Rak Gudang', width: 20, required: false, desc: 'Lokasi fisik rak/lemari gudang (cth: Rak A-02).', aliases: ['lokasi rak gudang', 'lokasi rak', 'lokasi', 'storage_location'] },
      { key: 'stock_qty', header: 'Stok Awal', width: 12, required: false, desc: 'Jumlah stok fisik saat ini (angka bulat >= 0).', aliases: ['stok awal', 'stok', 'qty', 'stock_qty', 'jumlah'] },
      { key: 'min_stock', header: 'Stok Minimum', width: 13, required: false, desc: 'Batas peringatan stok menipis (default: 2).', aliases: ['stok minimum', 'min stok', 'min_stock'] },
      { key: 'unit', header: 'Satuan', width: 11, required: false, desc: 'Satuan (default: Unit, atau Pcs, Set, Buah, Meter).', aliases: ['satuan', 'unit'] },
      { key: 'unit_price', header: 'Harga Satuan (Rp)', width: 17, required: false, desc: 'Harga estimasi per satuan dalam Rupiah.', aliases: ['harga satuan (rp)', 'harga satuan', 'harga', 'unit_price'] },
      { key: 'expected_life_days', header: 'Usia Pakai (Hari)', width: 16, required: false, desc: 'Rata-rata durability hari untuk reminder preventif (cth: 365 = 1 thn, 0 = tidak dipantau).', aliases: ['usia pakai (hari)', 'usia pakai', 'durability', 'expected_life_days'] },
      { key: 'reminder_before_days', header: 'Reminder H- (Hari)', width: 17, required: false, desc: 'Berapa hari sebelum habis umur sistem mengingatkan (default: 30).', aliases: ['reminder h- (hari)', 'reminder', 'reminder_before_days'] },
      { key: 'durability_notes', header: 'Catatan Durability', width: 26, required: false, desc: 'Catatan ketahanan part sesuai pengalaman/manual.', aliases: ['catatan durability', 'durability_notes'] },
      { key: 'amo_condition', header: 'Status AMO', width: 16, required: false, desc: 'QUARANTINE (default AMO), SERVICEABLE (Tag Hijau), atau UNSERVICEABLE (Tag Merah).', aliases: ['status amo', 'tag amo', 'amo_condition'] },
      { key: 'batch_lot_no', header: 'Batch / Lot No', width: 18, required: false, desc: 'Nomor Batch / Lot produksi untuk traceability AMO.', aliases: ['batch / lot no', 'batch', 'lot', 'batch_lot_no'] },
      { key: 'coc_number', header: 'No. CoC / Form 1', width: 20, required: false, desc: 'Nomor Certificate of Conformance / EASA Form 1 / DGCA Form.', aliases: ['no. coc / form 1', 'no coc', 'coc_number', 'form 1'] },
      { key: 'shelf_life_until', header: 'Shelf-Life s/d', width: 14, required: false, desc: 'Tanggal kedaluwarsa simpan (YYYY-MM-DD, penting untuk baterai/sealant).', aliases: ['shelf-life s/d', 'shelf life', 'shelf_life_until', 'expired'] },
      { key: 'branch_code', header: 'Kode Cabang (HQ)', width: 16, required: false, desc: 'Khusus HQ: Kode ICAO cabang (cth: WIII). User cabang otomatis ke cabang sendiri.', aliases: ['kode cabang (hq)', 'kode cabang', 'cabang', 'branch_code'] },
      { key: 'notes', header: 'Catatan', width: 24, required: false, desc: 'Catatan gudang tambahan.', aliases: ['catatan', 'notes', 'keterangan'] },
    ],
    samples: [
      {
        part_code: 'SP-FAN-IMP01',
        part_number: 'EFB0824SHB-F00',
        name: 'Cooling Fan DC 24V High-Speed PA Module',
        category: 'COM',
        brand: 'Delta Electronics',
        compatible_equipment: 'VHF R&S Series 4200',
        storage_location: 'Rak COM-B2',
        stock_qty: 6,
        min_stock: 2,
        unit: 'Pcs',
        unit_price: 850000,
        expected_life_days: 365,
        reminder_before_days: 30,
        durability_notes: 'Operasi 24/7 rata-rata tahan 12 bulan sebelum bearing berisik',
        amo_condition: 'SERVICEABLE',
        batch_lot_no: 'LOT-2026-04A',
        coc_number: 'COC-DLT-2026-881',
        shelf_life_until: '',
        branch_code: 'WIII',
        notes: 'Contoh baris 1',
      },
      {
        part_code: 'SP-BAT-IMP02',
        part_number: 'LC-P12100ST',
        name: 'Baterai VRLA 12V 100Ah Long Life',
        category: 'SUP',
        brand: 'Panasonic',
        compatible_equipment: 'UPS Galaxy VS / Shelter Backup',
        storage_location: 'Gudang Power Rak P1',
        stock_qty: 8,
        min_stock: 4,
        unit: 'Unit',
        unit_price: 3450000,
        expected_life_days: 1095,
        reminder_before_days: 60,
        durability_notes: 'Ganti preventif tiap 3 tahun pada suhu ruang 22C',
        amo_condition: 'QUARANTINE',
        batch_lot_no: 'PAN-26Q1-09',
        coc_number: 'COC-PAN-2026-019',
        shelf_life_until: '2027-06-30',
        branch_code: 'WIII',
        notes: 'Menunggu inspeksi QA gudang',
      },
    ],
  },

  test_equipment: {
    label: 'Master Alat Ukur & Kalibrasi (AMO)',
    filename: 'Template-Import-AlatUkur-SIPAL-AirNav.xlsx',
    sheetName: 'Data Alat Ukur',
    columns: [
      { key: 'tool_code', header: 'Kode Alat Ukur*', width: 18, required: true, desc: 'Kode unik alat ukur (cth: TOOL-SA-005). Wajib diisi.', aliases: ['kode alat ukur', 'tool_code', 'kode'] },
      { key: 'name', header: 'Nama Alat Ukur*', width: 32, required: true, desc: 'Nama lengkap alat ukur lab/lapangan. Wajib diisi.', aliases: ['nama alat ukur', 'nama', 'name'] },
      { key: 'category', header: 'Kategori', width: 13, required: false, desc: 'RF (default), POWER, OPTICAL, AUDIO, atau GENERAL.', aliases: ['kategori', 'category'] },
      { key: 'brand', header: 'Merk', width: 18, required: false, desc: 'Pabrikan (cth: Rohde & Schwarz, Fluke, Aeroflex, Bird).', aliases: ['merk', 'merek', 'brand'] },
      { key: 'model', header: 'Model / Tipe', width: 18, required: false, desc: 'Model/seri (cth: FSH8, IFR 4000, 43 Wattmeter).', aliases: ['model / tipe', 'model'] },
      { key: 'serial_number', header: 'Serial Number', width: 20, required: false, desc: 'Nomor seri alat ukur (penting untuk traceability RTS).', aliases: ['serial number', 's/n', 'sn', 'serial_number'] },
      { key: 'location', header: 'Lokasi Penyimpanan', width: 22, required: false, desc: 'Lokasi penyimpanan lab/unit.', aliases: ['lokasi penyimpanan', 'lokasi', 'location'] },
      { key: 'calibration_lab', header: 'Lab Kalibrasi', width: 26, required: false, desc: 'Lembaga kalibrasi (cth: KAN / BKFP / LIPI).', aliases: ['lab kalibrasi', 'calibration_lab', 'lembaga'] },
      { key: 'cert_number', header: 'No. Sertifikat Kalibrasi', width: 22, required: false, desc: 'Nomor sertifikat kalibrasi terbaru.', aliases: ['no. sertifikat kalibrasi', 'no sertifikat', 'cert_number', 'sertifikat'] },
      { key: 'last_cal_date', header: 'Tgl Kalibrasi', width: 14, required: false, desc: 'Tanggal kalibrasi terakhir (YYYY-MM-DD).', aliases: ['tgl kalibrasi', 'last_cal_date', 'tanggal kalibrasi'] },
      { key: 'next_cal_due', header: 'Berlaku s/d', width: 14, required: false, desc: 'Tanggal jatuh tempo kalibrasi berikutnya (YYYY-MM-DD).', aliases: ['berlaku s/d', 'next_cal_due', 'expired', 'jatuh tempo'] },
      { key: 'status', header: 'Status', width: 16, required: false, desc: 'ACTIVE (default), IN_CALIBRATION, atau OUT_OF_SERVICE.', aliases: ['status'] },
      { key: 'branch_code', header: 'Kode Cabang (HQ)', width: 16, required: false, desc: 'Khusus HQ: Kode ICAO cabang (cth: WIII).', aliases: ['kode cabang (hq)', 'kode cabang', 'cabang', 'branch_code'] },
      { key: 'notes', header: 'Catatan', width: 24, required: false, desc: 'Catatan tambahan.', aliases: ['catatan', 'notes'] },
    ],
    samples: [
      {
        tool_code: 'TOOL-SA-IMP01',
        name: 'Handheld Spectrum Analyzer 9kHz-8GHz',
        category: 'RF',
        brand: 'Rohde & Schwarz',
        model: 'FSH8',
        serial_number: 'RS-FSH8-10442',
        location: 'Lab Teknik CNS Lt. 2',
        calibration_lab: 'Balai Kalibrasi Fasilitas Penerbangan (KAN)',
        cert_number: 'CAL-BKFP-2026-0412',
        last_cal_date: '2026-02-15',
        next_cal_due: '2027-02-15',
        status: 'ACTIVE',
        branch_code: 'WIII',
        notes: 'Contoh baris 1',
      },
      {
        tool_code: 'TOOL-PWR-IMP02',
        name: 'Power Quality Analyzer 3-Phase',
        category: 'POWER',
        brand: 'Fluke',
        model: '435 Series II',
        serial_number: 'FLK-435-99210',
        location: 'Ruang Workshop Listrik/SUP',
        calibration_lab: 'PT Kalibrasi Nasional Terakreditasi KAN',
        cert_number: 'CAL-KAN-2026-0881',
        last_cal_date: '2026-04-01',
        next_cal_due: '2027-04-01',
        status: 'ACTIVE',
        branch_code: 'WIII',
        notes: 'Contoh baris 2',
      },
    ],
  },

  pm_schedules: {
    label: 'Jadwal Preventive Maintenance (PM) Berkala',
    filename: 'Template-Import-Jadwal-PM-SIPAL-AirNav.xlsx',
    sheetName: 'Data Jadwal PM',
    columns: [
      { key: 'equipment_code', header: 'Kode Alat*', width: 18, required: true, desc: 'Kode Alat yang SUDAH terdaftar di Master Peralatan (cth: COM-VHF-001). Wajib diisi.', aliases: ['kode alat', 'equipment_code', 'kode'] },
      { key: 'title', header: 'Judul Jadwal PM*', width: 34, required: true, desc: 'Nama kegiatan pemeliharaan berkala. Wajib diisi.', aliases: ['judul jadwal pm', 'judul', 'title', 'nama jadwal'] },
      { key: 'frequency_type', header: 'Frekuensi', width: 15, required: false, desc: 'DAILY, WEEKLY, MONTHLY (default), QUARTERLY, SEMIANNUAL, ANNUAL, atau CUSTOM.', aliases: ['frekuensi', 'frequency_type', 'frequency'] },
      { key: 'interval_days', header: 'Interval (Hari)', width: 14, required: false, desc: 'Jumlah hari interval (kosongkan agar otomatis mengikuti Frekuensi).', aliases: ['interval (hari)', 'interval', 'interval_days'] },
      { key: 'next_due_date', header: 'Jatuh Tempo*', width: 15, required: true, desc: 'Tanggal jadwal PM berikutnya (YYYY-MM-DD). Wajib diisi.', aliases: ['jatuh tempo', 'next_due_date', 'due_date', 'tanggal'] },
      { key: 'assigned_to', header: 'Penanggung Jawab', width: 22, required: false, desc: 'Nama teknisi atau tim penanggung jawab.', aliases: ['penanggung jawab', 'pic', 'assigned_to', 'teknisi'] },
      { key: 'checklist', header: 'Checklist (pisahkan ;)', width: 40, required: false, desc: 'Daftar langkah pemeriksaan dipisahkan tanda titik koma (;).', aliases: ['checklist (pisahkan ;)', 'checklist', 'daftar cek'] },
      { key: 'notes', header: 'Catatan', width: 24, required: false, desc: 'Catatan SOP atau referensi manual.', aliases: ['catatan', 'notes'] },
    ],
    samples: [
      {
        equipment_code: 'COM-VHF-001',
        title: 'PM Bulanan Pengukuran TX Power & VSWR',
        frequency_type: 'MONTHLY',
        interval_days: 30,
        next_due_date: '2026-06-01',
        assigned_to: 'Tim Teknik COM',
        checklist: 'Ukur daya RF TX Main & Standby; Cek VSWR antena < 1.5; Cek suhu modul PA; Bersihkan filter debu',
        notes: 'Sesuai SOP-COM-01',
      },
      {
        equipment_code: 'NAV-ILS-001',
        title: 'PM Triwulanan Kalibrasi Ground Check DDM',
        frequency_type: 'QUARTERLY',
        interval_days: 90,
        next_due_date: '2026-07-15',
        assigned_to: 'Tim Teknik NAV',
        checklist: 'Ukur DDM Centerline; Ukur SDM & RF Level; Cek alarm monitor Ch-1 & Ch-2; Verifikasi tegangan baterai backup',
        notes: 'Persiapan Flight Check BKFP',
      },
    ],
  },
};

// ============================================================================
// PARSING & NORMALIZATION HELPERS
// ============================================================================
function normalizeHeaderKey(h) {
  return String(h || '')
    .replace(/^\uFEFF/, '')
    .replace(/\*/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function cellToString(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return '';
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if (val.result !== undefined && val.result !== null) return cellToString(val.result);
    if (Array.isArray(val.richText)) return val.richText.map((t) => t.text || '').join('').trim();
    if (val.text !== undefined) return String(val.text).trim();
  }
  return String(val).trim();
}

function parseDateValue(raw) {
  if (raw === null || raw === undefined || raw === '') return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  // Excel numeric date serial (e.g. 45321)
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
    const epoch = new Date(Date.UTC(1899, 11, 30));
    epoch.setUTCDate(epoch.getUTCDate() + Math.floor(raw));
    return epoch.toISOString().slice(0, 10);
  }
  const s = cellToString(raw);
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  return null; // invalid date format
}

function parseNumberValue(raw, fallback = 0) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback;
  const cleaned = cellToString(raw)
    .replace(/^Rp\.?\s*/i, '')
    .replace(/\s+/g, '');
  if (!cleaned) return fallback;
  // Handle Indonesian thousand separator dots (e.g., 250.000.000) vs decimal
  const normalized =
    /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.replace(/,/g, '');
  const n = Number(normalized);
  return Number.isFinite(n) ? n : fallback;
}

function parseCsvText(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delim = semiCount > commaCount ? ';' : ',';

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      // ignore CR
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

async function parseUploadedRows(file, spec) {
  const name = String(file.originalname || '').toLowerCase();
  let rawRows = [];

  if (name.endsWith('.csv')) {
    rawRows = parseCsvText(file.buffer.toString('utf8'));
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer);
    const ws = wb.worksheets[0];
    if (!ws) throw new Error('File Excel tidak memiliki worksheet.');
    ws.eachRow({ includeEmpty: false }, (excelRow) => {
      const vals = [];
      const maxCol = Math.max(excelRow.cellCount, spec.columns.length);
      for (let c = 1; c <= maxCol; c++) {
        vals.push(excelRow.getCell(c).value);
      }
      if (vals.some((v) => cellToString(v) !== '')) {
        rawRows.push(vals);
      }
    });
  }

  if (rawRows.length < 2) {
    throw new Error('File tidak memiliki baris data (minimal 1 baris header dan 1 baris data).');
  }

  // Build header index map via column aliases
  const headerCells = rawRows[0].map((v) => normalizeHeaderKey(cellToString(v)));
  const colIndexByKey = {};

  for (const col of spec.columns) {
    const candidates = new Set([col.key.toLowerCase(), normalizeHeaderKey(col.header), ...(col.aliases || [])]);
    const idx = headerCells.findIndex((h) => candidates.has(h));
    if (idx !== -1) {
      colIndexByKey[col.key] = idx;
    }
  }

  const missingRequiredHeaders = spec.columns.filter((c) => c.required && colIndexByKey[c.key] === undefined);
  if (missingRequiredHeaders.length > 0) {
    throw new Error(
      `Kolom wajib tidak ditemukan di baris header: ${missingRequiredHeaders.map((c) => c.header.replace('*', '')).join(', ')}. Gunakan Template resmi agar nama kolom sesuai.`
    );
  }

  const mapped = [];
  for (let i = 1; i < rawRows.length; i++) {
    const rowVals = rawRows[i];
    const obj = {};
    let hasAnyValue = false;
    for (const col of spec.columns) {
      const idx = colIndexByKey[col.key];
      const rawVal = idx !== undefined ? rowVals[idx] : '';
      obj[col.key] = rawVal;
      if (cellToString(rawVal) !== '') hasAnyValue = true;
    }
    if (hasAnyValue) {
      mapped.push({ rowNumber: i + 1, raw: obj });
    }
  }

  if (mapped.length === 0) {
    throw new Error('Tidak ada baris data yang terisi di bawah baris header.');
  }
  if (mapped.length > 5000) {
    throw new Error('Maksimal 5.000 baris per sekali import agar proses tetap cepat dan aman.');
  }

  return mapped;
}

// ============================================================================
// ROW VALIDATION ENGINE
// ============================================================================
function prepareImportPlan(entity, parsedRows, req, options) {
  const duplicateMode = options.duplicateMode === 'update' ? 'update' : 'skip';
  const defaultBranchId = resolveTargetBranchId(req, options.branchId) || (isHqRole(req.user.role) ? null : Number(req.user.branch_id));

  const branches = db.prepare('SELECT id, code, name, is_central_warehouse FROM branches').all();
  const branchByCode = new Map(branches.map((b) => [String(b.code).toUpperCase(), b]));
  const branchById = new Map(branches.map((b) => [Number(b.id), b]));
  const centralWh = branches.find((b) => Number(b.is_central_warehouse) === 1 || String(b.code).toUpperCase() === 'HQ') || null;
  const firstOperational = branches.find((b) => Number(b.is_central_warehouse) !== 1) || branches[0] || null;

  const fallbackBranch =
    (defaultBranchId && branchById.get(Number(defaultBranchId))) ||
    (isHqRole(req.user.role)
      ? (entity === 'spare_parts' ? (centralWh || branches[0]) : firstOperational)
      : branchById.get(Number(req.user.branch_id))) ||
    null;

  function resolveRowBranch(rawCode) {
    if (!isHqRole(req.user.role)) {
      const br = branchById.get(Number(req.user.branch_id));
      return br ? { branch: br } : { error: 'Akun cabang tidak memiliki lokasi cabang valid.' };
    }
    const code = cellToString(rawCode).toUpperCase();
    if (code) {
      const br = branchByCode.get(code);
      if (!br) return { error: `Kode Cabang "${code}" tidak terdaftar di sistem.` };
      return { branch: br };
    }
    if (fallbackBranch) return { branch: fallbackBranch };
    return { error: 'Pilih Cabang tujuan atau isi kolom Kode Cabang.' };
  }

  const seenKeys = new Set();
  const planRows = [];
  const errors = [];
  let insertCount = 0;
  let updateCount = 0;
  let skipCount = 0;

  if (entity === 'equipment') {
    const existingMap = new Map(
      db.prepare('SELECT id, code, branch_id FROM equipment').all().map((r) => [String(r.code).toUpperCase(), r])
    );
    const validCats = new Set(['COM', 'NAV', 'SUR', 'ATM', 'SUP']);
    const validStatuses = new Set(['NORMAL', 'DEGRADED', 'MAINTENANCE', 'FAULT', 'DECOMMISSIONED']);
    const validRedundancy = new Set(['DUAL_ACTIVE_STANDBY', 'DUAL_MAIN_MAIN', 'SINGLE']);

    for (const { rowNumber, raw } of parsedRows) {
      const rowErrs = [];
      const code = cellToString(raw.code).toUpperCase();
      const name = cellToString(raw.name);
      const category = cellToString(raw.category).toUpperCase();
      const location = cellToString(raw.location);
      const status = (cellToString(raw.status) || 'NORMAL').toUpperCase();
      const redundancy = (cellToString(raw.redundancy_mode) || 'DUAL_ACTIVE_STANDBY').toUpperCase();

      if (!code) rowErrs.push('Kode Alat wajib diisi');
      if (!name) rowErrs.push('Nama Peralatan wajib diisi');
      if (!validCats.has(category)) rowErrs.push(`Kategori "${category || '-'}" harus COM/NAV/SUR/ATM/SUP`);
      if (!location) rowErrs.push('Lokasi wajib diisi');
      if (!validStatuses.has(status)) rowErrs.push(`Status "${status}" tidak valid`);
      if (!validRedundancy.has(redundancy)) rowErrs.push(`Redundansi "${redundancy}" tidak valid`);

      const brRes = resolveRowBranch(raw.branch_code);
      if (brRes.error) rowErrs.push(brRes.error);

      const purchase_date = parseDateValue(raw.purchase_date);
      const warranty_until = parseDateValue(raw.warranty_until);
      const install_date = parseDateValue(raw.install_date);
      const commissioning_date = parseDateValue(raw.commissioning_date);
      if (purchase_date === null) rowErrs.push('Format Tgl Beli tidak valid');
      if (warranty_until === null) rowErrs.push('Format Garansi s/d tidak valid');
      if (install_date === null) rowErrs.push('Format Tgl Terpasang tidak valid');
      if (commissioning_date === null) rowErrs.push('Format Tgl Commissioning tidak valid');

      if (code && seenKeys.has(code)) {
        rowErrs.push(`Kode Alat "${code}" duplikat di dalam file`);
      }

      const existing = code ? existingMap.get(code) : null;
      let action = 'INSERT';
      if (existing && rowErrs.length === 0) {
        if (!hasBranchAccess(req, existing.branch_id)) {
          rowErrs.push(`Kode "${code}" sudah dipakai cabang lain`);
        } else {
          action = duplicateMode === 'update' ? 'UPDATE' : 'SKIP';
        }
      }

      if (rowErrs.length > 0) {
        action = 'ERROR';
        errors.push({ rowNumber, key: code || `Baris ${rowNumber}`, message: rowErrs.join('; ') });
      } else {
        seenKeys.add(code);
        if (action === 'INSERT') insertCount++;
        else if (action === 'UPDATE') updateCount++;
        else skipCount++;
      }

      planRows.push({
        rowNumber,
        action,
        error: rowErrs.join('; '),
        existingId: existing?.id || null,
        summary: {
          col1: code,
          col2: name,
          col3: category,
          col4: location,
          col5: brRes.branch?.code || '-',
        },
        data: {
          code,
          name,
          category,
          sub_category: cellToString(raw.sub_category),
          brand: cellToString(raw.brand),
          model: cellToString(raw.model),
          serial_number: cellToString(raw.serial_number),
          asset_number: cellToString(raw.asset_number),
          location,
          status,
          branch_id: brRes.branch?.id || null,
          unit_branch: brRes.branch ? `${brRes.branch.code} - ${brRes.branch.name}` : 'Cabang Utama',
          purchase_date: purchase_date || null,
          purchase_price: parseNumberValue(raw.purchase_price, 0),
          vendor: cellToString(raw.vendor),
          po_number: cellToString(raw.po_number),
          warranty_until: warranty_until || null,
          install_date: install_date || null,
          commissioning_date: commissioning_date || null,
          ba_install_number: cellToString(raw.ba_install_number),
          expected_life_years: Math.max(1, Math.round(parseNumberValue(raw.expected_life_years, 10))),
          frequency: cellToString(raw.frequency),
          power_rating: cellToString(raw.power_rating),
          redundancy_mode: redundancy,
          firmware_version: cellToString(raw.firmware_version),
          specs_notes: cellToString(raw.specs_notes),
        },
      });
    }
  } else if (entity === 'spare_parts') {
    const existingMap = new Map(
      db.prepare('SELECT id, part_code, branch_id FROM spare_parts').all().map((r) => [String(r.part_code).toUpperCase(), r])
    );
    const validCats = new Set(['COM', 'NAV', 'SUR', 'ATM', 'SUP', 'GENERAL']);
    const validAmo = new Set(['SERVICEABLE', 'QUARANTINE', 'UNSERVICEABLE']);

    for (const { rowNumber, raw } of parsedRows) {
      const rowErrs = [];
      const part_code = cellToString(raw.part_code).toUpperCase();
      const part_number = cellToString(raw.part_number);
      const name = cellToString(raw.name);
      const category = cellToString(raw.category).toUpperCase();
      const amo_condition = (cellToString(raw.amo_condition) || 'QUARANTINE').toUpperCase();

      if (!part_code) rowErrs.push('Kode Part wajib diisi');
      if (!part_number) rowErrs.push('Part Number wajib diisi');
      if (!name) rowErrs.push('Nama Spare Part wajib diisi');
      if (!validCats.has(category)) rowErrs.push(`Kategori "${category || '-'}" harus COM/NAV/SUR/ATM/SUP/GENERAL`);
      if (!validAmo.has(amo_condition)) rowErrs.push(`Status AMO "${amo_condition}" harus SERVICEABLE/QUARANTINE/UNSERVICEABLE`);

      const brRes = resolveRowBranch(raw.branch_code);
      if (brRes.error) rowErrs.push(brRes.error);

      const shelf_life_until = parseDateValue(raw.shelf_life_until);
      if (shelf_life_until === null) rowErrs.push('Format Shelf-Life tidak valid');

      if (part_code && seenKeys.has(part_code)) {
        rowErrs.push(`Kode Part "${part_code}" duplikat di dalam file`);
      }

      const existing = part_code ? existingMap.get(part_code) : null;
      let action = 'INSERT';
      if (existing && rowErrs.length === 0) {
        if (!hasBranchAccess(req, existing.branch_id)) {
          rowErrs.push(`Kode Part "${part_code}" sudah dipakai cabang lain`);
        } else {
          action = duplicateMode === 'update' ? 'UPDATE' : 'SKIP';
        }
      }

      if (rowErrs.length > 0) {
        action = 'ERROR';
        errors.push({ rowNumber, key: part_code || `Baris ${rowNumber}`, message: rowErrs.join('; ') });
      } else {
        seenKeys.add(part_code);
        if (action === 'INSERT') insertCount++;
        else if (action === 'UPDATE') updateCount++;
        else skipCount++;
      }

      planRows.push({
        rowNumber,
        action,
        error: rowErrs.join('; '),
        existingId: existing?.id || null,
        summary: {
          col1: part_code,
          col2: name,
          col3: `${Math.max(0, Math.round(parseNumberValue(raw.stock_qty, 0)))} ${cellToString(raw.unit) || 'Unit'}`,
          col4: amo_condition,
          col5: brRes.branch?.code || '-',
        },
        data: {
          part_code,
          part_number,
          name,
          category,
          brand: cellToString(raw.brand),
          compatible_equipment: cellToString(raw.compatible_equipment),
          storage_location: cellToString(raw.storage_location),
          stock_qty: Math.max(0, Math.round(parseNumberValue(raw.stock_qty, 0))),
          min_stock: Math.max(0, Math.round(parseNumberValue(raw.min_stock, 2))),
          unit: cellToString(raw.unit) || 'Unit',
          unit_price: Math.max(0, parseNumberValue(raw.unit_price, 0)),
          expected_life_days: Math.max(0, Math.round(parseNumberValue(raw.expected_life_days, 0))),
          reminder_before_days: Math.max(0, Math.round(parseNumberValue(raw.reminder_before_days, 30))),
          durability_notes: cellToString(raw.durability_notes),
          amo_condition,
          batch_lot_no: cellToString(raw.batch_lot_no),
          coc_number: cellToString(raw.coc_number),
          shelf_life_until: shelf_life_until || '',
          branch_id: brRes.branch?.id || null,
          notes: cellToString(raw.notes),
        },
      });
    }
  } else if (entity === 'test_equipment') {
    const existingMap = new Map(
      db.prepare('SELECT id, tool_code, branch_id FROM test_equipment').all().map((r) => [String(r.tool_code).toUpperCase(), r])
    );
    const validCats = new Set(['RF', 'POWER', 'OPTICAL', 'AUDIO', 'GENERAL']);
    const validStatus = new Set(['ACTIVE', 'IN_CALIBRATION', 'OUT_OF_SERVICE']);

    for (const { rowNumber, raw } of parsedRows) {
      const rowErrs = [];
      const tool_code = cellToString(raw.tool_code).toUpperCase();
      const name = cellToString(raw.name);
      const category = (cellToString(raw.category) || 'RF').toUpperCase();
      const status = (cellToString(raw.status) || 'ACTIVE').toUpperCase();

      if (!tool_code) rowErrs.push('Kode Alat Ukur wajib diisi');
      if (!name) rowErrs.push('Nama Alat Ukur wajib diisi');
      if (!validCats.has(category)) rowErrs.push(`Kategori "${category}" harus RF/POWER/OPTICAL/AUDIO/GENERAL`);
      if (!validStatus.has(status)) rowErrs.push(`Status "${status}" harus ACTIVE/IN_CALIBRATION/OUT_OF_SERVICE`);

      const brRes = resolveRowBranch(raw.branch_code);
      if (brRes.error) rowErrs.push(brRes.error);

      const last_cal_date = parseDateValue(raw.last_cal_date);
      const next_cal_due = parseDateValue(raw.next_cal_due);
      if (last_cal_date === null) rowErrs.push('Format Tgl Kalibrasi tidak valid');
      if (next_cal_due === null) rowErrs.push('Format Berlaku s/d tidak valid');

      if (tool_code && seenKeys.has(tool_code)) {
        rowErrs.push(`Kode Alat Ukur "${tool_code}" duplikat di dalam file`);
      }

      const existing = tool_code ? existingMap.get(tool_code) : null;
      let action = 'INSERT';
      if (existing && rowErrs.length === 0) {
        if (!hasBranchAccess(req, existing.branch_id)) {
          rowErrs.push(`Kode Alat Ukur "${tool_code}" sudah dipakai cabang lain`);
        } else {
          action = duplicateMode === 'update' ? 'UPDATE' : 'SKIP';
        }
      }

      if (rowErrs.length > 0) {
        action = 'ERROR';
        errors.push({ rowNumber, key: tool_code || `Baris ${rowNumber}`, message: rowErrs.join('; ') });
      } else {
        seenKeys.add(tool_code);
        if (action === 'INSERT') insertCount++;
        else if (action === 'UPDATE') updateCount++;
        else skipCount++;
      }

      planRows.push({
        rowNumber,
        action,
        error: rowErrs.join('; '),
        existingId: existing?.id || null,
        summary: {
          col1: tool_code,
          col2: name,
          col3: category,
          col4: next_cal_due || '-',
          col5: brRes.branch?.code || '-',
        },
        data: {
          branch_id: brRes.branch?.id || null,
          tool_code,
          name,
          category,
          brand: cellToString(raw.brand),
          model: cellToString(raw.model),
          serial_number: cellToString(raw.serial_number),
          location: cellToString(raw.location),
          calibration_lab: cellToString(raw.calibration_lab),
          cert_number: cellToString(raw.cert_number),
          last_cal_date: last_cal_date || null,
          next_cal_due: next_cal_due || null,
          status,
          notes: cellToString(raw.notes),
        },
      });
    }
  } else if (entity === 'pm_schedules') {
    const eqMap = new Map(
      db.prepare('SELECT id, code, name, branch_id FROM equipment').all().map((r) => [String(r.code).toUpperCase(), r])
    );
    const existingScheds = new Map(
      db
        .prepare('SELECT id, equipment_id, title FROM pm_schedules')
        .all()
        .map((r) => [`${r.equipment_id}::${String(r.title).trim().toLowerCase()}`, r])
    );
    const validFreq = new Set(Object.keys(FREQ_DEFAULT_DAYS));

    for (const { rowNumber, raw } of parsedRows) {
      const rowErrs = [];
      const eqCode = cellToString(raw.equipment_code).toUpperCase();
      const title = cellToString(raw.title);
      const frequency_type = (cellToString(raw.frequency_type) || 'MONTHLY').toUpperCase();
      const next_due_date = parseDateValue(raw.next_due_date);

      if (!eqCode) rowErrs.push('Kode Alat wajib diisi');
      if (!title) rowErrs.push('Judul Jadwal PM wajib diisi');
      if (!validFreq.has(frequency_type)) rowErrs.push(`Frekuensi "${frequency_type}" tidak valid`);
      if (!next_due_date) rowErrs.push('Jatuh Tempo wajib diisi (YYYY-MM-DD)');

      const eq = eqCode ? eqMap.get(eqCode) : null;
      if (eqCode && !eq) {
        rowErrs.push(`Kode Alat "${eqCode}" belum terdaftar di Master Peralatan`);
      } else if (eq && !hasBranchAccess(req, eq.branch_id)) {
        rowErrs.push(`Alat "${eqCode}" milik cabang lain`);
      }

      const key = eq ? `${eq.id}::${title.toLowerCase()}` : '';
      if (key && seenKeys.has(key)) {
        rowErrs.push('Kombinasi Kode Alat & Judul PM duplikat di dalam file');
      }

      const existing = key ? existingScheds.get(key) : null;
      let action = 'INSERT';
      if (existing && rowErrs.length === 0) {
        action = duplicateMode === 'update' ? 'UPDATE' : 'SKIP';
      }

      if (rowErrs.length > 0) {
        action = 'ERROR';
        errors.push({ rowNumber, key: eqCode || `Baris ${rowNumber}`, message: rowErrs.join('; ') });
      } else {
        seenKeys.add(key);
        if (action === 'INSERT') insertCount++;
        else if (action === 'UPDATE') updateCount++;
        else skipCount++;
      }

      const parsedInterval = Math.round(parseNumberValue(raw.interval_days, 0));
      const interval_days = parsedInterval > 0 ? parsedInterval : FREQ_DEFAULT_DAYS[frequency_type] || 30;
      const checklistArr = cellToString(raw.checklist)
        .split(/[;\n]/)
        .map((s) => s.trim())
        .filter(Boolean);

      planRows.push({
        rowNumber,
        action,
        error: rowErrs.join('; '),
        existingId: existing?.id || null,
        summary: {
          col1: eqCode,
          col2: title,
          col3: `${frequency_type} (${interval_days}h)`,
          col4: next_due_date || '-',
          col5: eq ? (branchById.get(Number(eq.branch_id))?.code || '-') : '-',
        },
        data: {
          equipment_id: eq?.id || null,
          title,
          frequency_type,
          interval_days,
          checklist: JSON.stringify(checklistArr),
          next_due_date: next_due_date || '',
          assigned_to: cellToString(raw.assigned_to),
          notes: cellToString(raw.notes),
        },
      });
    }
  }

  return {
    duplicate_mode: duplicateMode,
    total_rows: planRows.length,
    insert_count: insertCount,
    update_count: updateCount,
    skip_count: skipCount,
    error_count: errors.length,
    planRows,
    errors: errors.slice(0, 200),
  };
}

// ============================================================================
// GET /api/imports/template/:entity.xlsx — Download Official Styled Template
// ============================================================================
router.get('/template/:entityFile', requireAuth, async (req, res) => {
  try {
    const entity = String(req.params.entityFile || '').replace(/\.xlsx$/i, '');
    if (!VALID_ENTITIES.has(entity)) {
      return res.status(404).json({ error: 'Template import tidak ditemukan.' });
    }
    const spec = ENTITY_SPECS[entity];
    const wb = new ExcelJS.Workbook();
    wb.creator = 'SIPAL AirNav Indonesia';
    wb.created = new Date();

    // Sheet 1: Data Import
    const ws = wb.addWorksheet(spec.sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = spec.columns.map((c) => ({ header: c.header, key: c.key, width: c.width }));

    const headerRow = ws.getRow(1);
    headerRow.height = 26;
    headerRow.eachCell((cell, colNumber) => {
      const col = spec.columns[colNumber - 1];
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: col?.required ? 'FF0B2545' : 'FF1E3A5F' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'medium', color: { argb: 'FF38BDF8' } },
        left: { style: 'thin', color: { argb: 'FF334155' } },
        right: { style: 'thin', color: { argb: 'FF334155' } },
      };
    });

    // Customize sample branch_code to user's branch when applicable
    const userBranch = req.user.branch_id
      ? db.prepare('SELECT code FROM branches WHERE id = ?').get(req.user.branch_id)
      : null;

    for (const sample of spec.samples) {
      const rowData = { ...sample };
      if (userBranch?.code && 'branch_code' in rowData) {
        rowData.branch_code = userBranch.code;
      }
      const r = ws.addRow(rowData);
      r.font = { size: 10, color: { argb: 'FF334155' } };
      r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    }

    // Sheet 2: Panduan Pengisian
    const guide = wb.addWorksheet('Panduan Pengisian');
    guide.columns = [
      { header: 'Nama Kolom', key: 'header', width: 24 },
      { header: 'Wajib?', key: 'req', width: 12 },
      { header: 'Penjelasan & Nilai yang Diizinkan', key: 'desc', width: 70 },
    ];
    const gh = guide.getRow(1);
    gh.height = 24;
    gh.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    gh.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2545' } };
    gh.alignment = { vertical: 'middle', horizontal: 'center' };

    for (const col of spec.columns) {
      guide.addRow({
        header: col.header,
        req: col.required ? 'WAJIB (*)' : 'Opsional',
        desc: col.desc,
      });
    }
    guide.addRow({});
    guide.addRow({
      header: 'TIPS PENTING',
      req: '',
      desc: 'Jangan mengubah urutan/nama kolom di Sheet 1. Hapus 2 baris contoh sebelum mengisi data asli, atau ganti langsung nilainya. File dapat diunggah dalam format .xlsx maupun .csv (pemisah koma atau titik koma).',
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${spec.filename}"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// POST /api/imports/preview/:entity — Parse & Dry-Run Validation
// ============================================================================
router.post(
  '/preview/:entity',
  requireAuth,
  requireRole('hq_admin', 'branch_admin', 'technician'),
  upload.single('file'),
  async (req, res) => {
    try {
      const entity = String(req.params.entity || '');
      if (!VALID_ENTITIES.has(entity)) {
        return res.status(404).json({ error: 'Jenis import tidak valid.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Silakan pilih file Excel (.xlsx) atau CSV (.csv).' });
      }

      const spec = ENTITY_SPECS[entity];
      const parsedRows = await parseUploadedRows(req.file, spec);
      const plan = prepareImportPlan(entity, parsedRows, req, {
        duplicateMode: req.body?.duplicate_mode,
        branchId: req.body?.branch_id,
      });

      res.json({
        entity,
        label: spec.label,
        filename: req.file.originalname,
        duplicate_mode: plan.duplicate_mode,
        total_rows: plan.total_rows,
        insert_count: plan.insert_count,
        update_count: plan.update_count,
        skip_count: plan.skip_count,
        error_count: plan.error_count,
        preview_rows: plan.planRows.slice(0, 100).map((r) => ({
          rowNumber: r.rowNumber,
          action: r.action,
          error: r.error,
          summary: r.summary,
        })),
        errors: plan.errors,
      });
    } catch (err) {
      res.status(400).json({ error: err.message || 'Gagal membaca file import.' });
    }
  }
);

// ============================================================================
// POST /api/imports/commit/:entity — Atomic Transactional Bulk Import
// ============================================================================
router.post(
  '/commit/:entity',
  requireAuth,
  requireRole('hq_admin', 'branch_admin', 'technician'),
  upload.single('file'),
  async (req, res) => {
    try {
      const entity = String(req.params.entity || '');
      if (!VALID_ENTITIES.has(entity)) {
        return res.status(404).json({ error: 'Jenis import tidak valid.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Silakan pilih file Excel (.xlsx) atau CSV (.csv).' });
      }

      const spec = ENTITY_SPECS[entity];
      const parsedRows = await parseUploadedRows(req.file, spec);
      const plan = prepareImportPlan(entity, parsedRows, req, {
        duplicateMode: req.body?.duplicate_mode,
        branchId: req.body?.branch_id,
      });

      const executable = plan.planRows.filter((r) => r.action === 'INSERT' || r.action === 'UPDATE');
      if (executable.length === 0) {
        return res.status(400).json({
          error:
            plan.error_count > 0
              ? `Tidak ada baris valid untuk diimpor (${plan.error_count} baris bermasalah). Perbaiki file terlebih dahulu.`
              : `Semua baris (${plan.skip_count}) dilewati karena kode sudah terdaftar. Ubah mode duplikat ke "Perbarui Data" jika ingin menimpa.`,
        });
      }

      let inserted = 0;
      let updated = 0;

      db.exec('BEGIN;');
      try {
        if (entity === 'equipment') {
          const insStmt = db.prepare(`
            INSERT INTO equipment (
              branch_id, code, name, category, sub_category, brand, model, serial_number, asset_number,
              location, unit_branch, status, purchase_date, purchase_price, vendor, po_number, warranty_until,
              install_date, commissioning_date, ba_install_number, expected_life_years, frequency, power_rating,
              redundancy_mode, firmware_version, specs_notes, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          const updStmt = db.prepare(`
            UPDATE equipment SET
              branch_id=?, name=?, category=?, sub_category=?, brand=?, model=?, serial_number=?, asset_number=?,
              location=?, unit_branch=?, status=?, purchase_date=?, purchase_price=?, vendor=?, po_number=?, warranty_until=?,
              install_date=?, commissioning_date=?, ba_install_number=?, expected_life_years=?, frequency=?, power_rating=?,
              redundancy_mode=?, firmware_version=?, specs_notes=?, updated_at=datetime('now','localtime')
            WHERE id=?
          `);

          for (const row of executable) {
            const d = row.data;
            if (row.action === 'INSERT') {
              insStmt.run(
                d.branch_id, d.code, d.name, d.category, d.sub_category, d.brand, d.model, d.serial_number, d.asset_number,
                d.location, d.unit_branch, d.status, d.purchase_date, d.purchase_price, d.vendor, d.po_number, d.warranty_until,
                d.install_date, d.commissioning_date, d.ba_install_number, d.expected_life_years, d.frequency, d.power_rating,
                d.redundancy_mode, d.firmware_version, d.specs_notes, req.user.id
              );
              inserted++;
            } else {
              updStmt.run(
                d.branch_id, d.name, d.category, d.sub_category, d.brand, d.model, d.serial_number, d.asset_number,
                d.location, d.unit_branch, d.status, d.purchase_date, d.purchase_price, d.vendor, d.po_number, d.warranty_until,
                d.install_date, d.commissioning_date, d.ba_install_number, d.expected_life_years, d.frequency, d.power_rating,
                d.redundancy_mode, d.firmware_version, d.specs_notes, row.existingId
              );
              updated++;
            }
          }
        } else if (entity === 'spare_parts') {
          const insStmt = db.prepare(`
            INSERT INTO spare_parts (
              branch_id, part_code, part_number, name, category, brand, compatible_equipment, storage_location,
              stock_qty, min_stock, unit, unit_price, expected_life_days, reminder_before_days, durability_notes,
              amo_condition, batch_lot_no, coc_number, shelf_life_until, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          const movStmt = db.prepare(`
            INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, notes, created_by)
            VALUES (?, 'IN', ?, 'IMPORT_EXCEL', ?, ?)
          `);
          const updStmt = db.prepare(`
            UPDATE spare_parts SET
              branch_id=?, part_number=?, name=?, category=?, brand=?, compatible_equipment=?, storage_location=?,
              stock_qty=?, min_stock=?, unit=?, unit_price=?, expected_life_days=?, reminder_before_days=?, durability_notes=?,
              amo_condition=?, batch_lot_no=?, coc_number=?, shelf_life_until=?, notes=?, updated_at=datetime('now','localtime')
            WHERE id=?
          `);

          for (const row of executable) {
            const d = row.data;
            if (row.action === 'INSERT') {
              const info = insStmt.run(
                d.branch_id, d.part_code, d.part_number, d.name, d.category, d.brand, d.compatible_equipment, d.storage_location,
                d.stock_qty, d.min_stock, d.unit, d.unit_price, d.expected_life_days, d.reminder_before_days, d.durability_notes,
                d.amo_condition, d.batch_lot_no, d.coc_number, d.shelf_life_until, d.notes
              );
              if (d.stock_qty > 0) {
                movStmt.run(Number(info.lastInsertRowid), d.stock_qty, `Import Excel: ${req.file.originalname}`, req.user.id);
              }
              inserted++;
            } else {
              updStmt.run(
                d.branch_id, d.part_number, d.name, d.category, d.brand, d.compatible_equipment, d.storage_location,
                d.stock_qty, d.min_stock, d.unit, d.unit_price, d.expected_life_days, d.reminder_before_days, d.durability_notes,
                d.amo_condition, d.batch_lot_no, d.coc_number, d.shelf_life_until, d.notes, row.existingId
              );
              updated++;
            }
          }
        } else if (entity === 'test_equipment') {
          const insStmt = db.prepare(`
            INSERT INTO test_equipment (
              branch_id, tool_code, name, category, brand, model, serial_number, location,
              calibration_lab, cert_number, last_cal_date, next_cal_due, status, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          const updStmt = db.prepare(`
            UPDATE test_equipment SET
              branch_id=?, name=?, category=?, brand=?, model=?, serial_number=?, location=?,
              calibration_lab=?, cert_number=?, last_cal_date=?, next_cal_due=?, status=?, notes=?,
              updated_at=datetime('now','localtime')
            WHERE id=?
          `);

          for (const row of executable) {
            const d = row.data;
            if (row.action === 'INSERT') {
              insStmt.run(
                d.branch_id, d.tool_code, d.name, d.category, d.brand, d.model, d.serial_number, d.location,
                d.calibration_lab, d.cert_number, d.last_cal_date, d.next_cal_due, d.status, d.notes
              );
              inserted++;
            } else {
              updStmt.run(
                d.branch_id, d.name, d.category, d.brand, d.model, d.serial_number, d.location,
                d.calibration_lab, d.cert_number, d.last_cal_date, d.next_cal_due, d.status, d.notes, row.existingId
              );
              updated++;
            }
          }
        } else if (entity === 'pm_schedules') {
          const insStmt = db.prepare(`
            INSERT INTO pm_schedules (
              equipment_id, title, frequency_type, interval_days, checklist, next_due_date, assigned_to, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `);
          const updStmt = db.prepare(`
            UPDATE pm_schedules SET
              frequency_type=?, interval_days=?, checklist=?, next_due_date=?, assigned_to=?, notes=?, is_active=1
            WHERE id=?
          `);

          for (const row of executable) {
            const d = row.data;
            if (row.action === 'INSERT') {
              insStmt.run(
                d.equipment_id, d.title, d.frequency_type, d.interval_days, d.checklist, d.next_due_date, d.assigned_to, d.notes
              );
              inserted++;
            } else {
              updStmt.run(
                d.frequency_type, d.interval_days, d.checklist, d.next_due_date, d.assigned_to, d.notes, row.existingId
              );
              updated++;
            }
          }
        }

        db.exec('COMMIT;');
      } catch (txErr) {
        try {
          db.exec('ROLLBACK;');
        } catch {
          // ignore
        }
        throw txErr;
      }

      const targetBranchId = resolveTargetBranchId(req, req.body?.branch_id);
      logAudit(req, {
        branchId: targetBranchId,
        action: 'BULK_IMPORT',
        entityType: entity,
        entityCode: req.file.originalname,
        summary: `Import massal ${spec.label} dari "${req.file.originalname}": ${inserted} ditambah, ${updated} diperbarui, ${plan.skip_count} dilewati, ${plan.error_count} gagal validasi.`,
        after: {
          filename: req.file.originalname,
          duplicate_mode: plan.duplicate_mode,
          inserted,
          updated,
          skipped: plan.skip_count,
          errors: plan.error_count,
        },
      });

      res.json({
        ok: true,
        entity,
        label: spec.label,
        filename: req.file.originalname,
        inserted,
        updated,
        skipped: plan.skip_count,
        error_count: plan.error_count,
        errors: plan.errors,
      });
    } catch (err) {
      res.status(400).json({ error: err.message || 'Gagal mengimpor data.' });
    }
  }
);

export default router;

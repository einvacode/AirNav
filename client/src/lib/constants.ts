import type {
  AmoStatus,
  DocType,
  EquipmentCategory,
  EquipmentStatus,
  FrequencyType,
  MaintenanceType,
  PartDisposition,
  PartReason,
  Role,
} from '../types';

export const AMO_STATUS_META: Record<AmoStatus, { label: string; short: string; badge: string }> = {
  OPEN: {
    label: 'Open / Dalam Pengerjaan',
    short: 'OPEN',
    badge: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200',
  },
  PENDING_INSPECTION: {
    label: 'Menunggu Verifikasi RTS',
    short: 'MENUNGGU RTS',
    badge: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
  },
  RELEASED: {
    label: 'Return to Service (RTS)',
    short: 'RTS RELEASED',
    badge: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300',
  },
  REJECTED: {
    label: 'Dikembalikan / Revisi',
    short: 'PERLU REVISI',
    badge: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
  },
};

export const ATSEP_RATING_OPTIONS: EquipmentCategory[] = ['COM', 'NAV', 'SUR', 'ATM', 'SUP'];

export const CATEGORY_META: Record<
  EquipmentCategory,
  { label: string; short: string; desc: string; badge: string; color: string }
> = {
  COM: {
    label: 'Komunikasi (COM)',
    short: 'COM',
    desc: 'VHF/HF, VCCS, Recorder, ATIS',
    badge: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200',
    color: '#0284c7',
  },
  NAV: {
    label: 'Navigasi (NAV)',
    short: 'NAV',
    desc: 'DVOR, DME, ILS, NDB',
    badge: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200',
    color: '#4f46e5',
  },
  SUR: {
    label: 'Surveillance (SUR)',
    short: 'SUR',
    desc: 'Radar PSR/MSSR, ADS-B, MLAT',
    badge: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200',
    color: '#7c3aed',
  },
  ATM: {
    label: 'Otomasi & Data (ATM)',
    short: 'ATM',
    desc: 'ATC System, AMHS, AFTN',
    badge: 'bg-teal-50 text-teal-700 ring-1 ring-teal-200',
    color: '#0d9488',
  },
  SUP: {
    label: 'Penunjang (SUP)',
    short: 'SUP',
    desc: 'UPS, Genset, AC Presisi, Shelter',
    badge: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    color: '#d97706',
  },
};

export const STATUS_META: Record<
  EquipmentStatus,
  { label: string; badge: string; dot: string }
> = {
  NORMAL: {
    label: 'Normal / Serviceable',
    badge: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
    dot: 'bg-emerald-500',
  },
  DEGRADED: {
    label: 'Degraded / Terbatas',
    badge: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    dot: 'bg-amber-500',
  },
  MAINTENANCE: {
    label: 'Dalam Pemeliharaan',
    badge: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200',
    dot: 'bg-sky-500',
  },
  FAULT: {
    label: 'Gangguan / U/S',
    badge: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
    dot: 'bg-rose-500',
  },
  DECOMMISSIONED: {
    label: 'Tidak Aktif',
    badge: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200',
    dot: 'bg-slate-400',
  },
};

export const MAINT_TYPE_META: Record<MaintenanceType, { label: string; badge: string }> = {
  PREVENTIVE: { label: 'Preventive (Berkala)', badge: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' },
  CORRECTIVE: { label: 'Corrective (Perbaikan)', badge: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' },
  CALIBRATION: { label: 'Kalibrasi / Flight Check', badge: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' },
  INSPECTION: { label: 'Inspeksi / Audit', badge: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200' },
  INSTALLATION: { label: 'Instalasi / Upgrade', badge: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200' },
};

export const REASON_LABELS: Record<PartReason, string> = {
  RUSAK: 'Rusak / Fault',
  UMUR_PAKAI: 'Umur Pakai Habis',
  PREVENTIVE: 'Preventive / Berkala',
  UPGRADE: 'Upgrade / Modifikasi',
  LAINNYA: 'Lainnya',
};

export const DISPOSITION_LABELS: Record<PartDisposition, string> = {
  SCRAP: 'Scrap / Afkir',
  KIRIM_REPAIR: 'Kirim Repair Vendor',
  KALIBRASI: 'Kirim Kalibrasi',
  DISIMPAN: 'Disimpan di Gudang',
};

export const FREQ_LABELS: Record<FrequencyType, string> = {
  DAILY: 'Harian (1 Hari)',
  WEEKLY: 'Mingguan (7 Hari)',
  MONTHLY: 'Bulanan (30 Hari)',
  QUARTERLY: 'Triwulanan (90 Hari)',
  SEMIANNUAL: 'Semesteran (180 Hari)',
  ANNUAL: 'Tahunan (365 Hari)',
  CUSTOM: 'Kustom',
};

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  FOTO_ALAT: 'Foto Peralatan',
  FOTO_KERUSAKAN: 'Foto Kerusakan / Temuan',
  FOTO_PERBAIKAN: 'Foto Hasil Perbaikan',
  BERITA_ACARA: 'Berita Acara (BA)',
  MANUAL: 'Manual / Datasheet PDF',
  KALIBRASI: 'Sertifikat Kalibrasi',
  LAINNYA: 'Dokumen Lainnya',
};

export const ROLE_LABELS: Record<Role, string> = {
  hq_admin: 'Super Admin Pusat',
  hq_viewer: 'Monitoring / Pimpinan Pusat',
  branch_admin: 'Admin Teknik Cabang',
  branch_lead: 'Pimpinan Cabang',
  technician: 'Teknisi Cabang',
  viewer: 'Viewer Cabang',
};

export function formatDate(val: string | null | undefined): string {
  if (!val) return '—';
  const clean = val.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return val;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const m = Number(parts[1]) - 1;
  return `${parts[2]} ${months[m] || parts[1]} ${parts[0]}`;
}

export function formatDateTime(val: string | null | undefined): string {
  if (!val) return '—';
  const d = formatDate(val);
  if (val.length >= 16 && (val.includes('T') || val.includes(' '))) {
    return `${d} ${val.slice(11, 16)}`;
  }
  return d;
}

export function formatCurrency(amount: number | null | undefined): string {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function calcAgeString(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const start = new Date(dateStr.slice(0, 10));
  if (Number.isNaN(start.getTime())) return '—';
  const now = new Date();
  let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  if (months < 0) return 'Belum mulai';
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (years === 0) return `${rem} bulan`;
  if (rem === 0) return `${years} tahun`;
  return `${years} thn ${rem} bln`;
}

export const DURABILITY_PRESETS = [
  { label: 'Tidak dipantau (0)', days: 0 },
  { label: '3 Bulan (90 hari)', days: 90 },
  { label: '6 Bulan (180 hari)', days: 180 },
  { label: '1 Tahun (365 hari)', days: 365 },
  { label: '2 Tahun (730 hari)', days: 730 },
  { label: '3 Tahun (1095 hari)', days: 1095 },
  { label: '4 Tahun (1460 hari)', days: 1460 },
  { label: '5 Tahun (1825 hari)', days: 1825 },
];

export function formatLifeDays(days: number | null | undefined): string {
  const d = Number(days) || 0;
  if (d <= 0) return 'Tidak ditentukan';
  if (d % 365 === 0) return `${d / 365} Tahun (${d} hari)`;
  if (d % 30 === 0 && d < 365) return `${d / 30} Bulan (${d} hari)`;
  return `${d} Hari`;
}

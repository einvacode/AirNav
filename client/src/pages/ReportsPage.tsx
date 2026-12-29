import { useState } from 'react';
import { FileText, FileSpreadsheet, Radio, Wrench, Package } from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { EquipmentDetailResponse, MaintenanceLog, PaginatedResponse, PartReplacement, SparePart } from '../types';
import { exportEquipmentCardPdf, exportMaintenanceReportPdf, exportPartsReportPdf } from '../lib/pdfExport';
import { EquipmentPicker } from '../components/EquipmentPicker';

export function ReportsPage() {
  const { settings } = useAuth();
  const [selectedEqId, setSelectedEqId] = useState('');
  const [category, setCategory] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [busy, setBusy] = useState('');

  const handleEqCardPdf = async () => {
    if (!selectedEqId) return;
    setBusy('eq-pdf');
    try {
      const detail = await api.get<EquipmentDetailResponse>(`/equipment/${selectedEqId}`);
      await exportEquipmentCardPdf(detail, settings);
    } finally {
      setBusy('');
    }
  };

  const handleMaintPdf = async () => {
    setBusy('maint-pdf');
    try {
      const qs = new URLSearchParams({ page: '1', limit: '200' });
      if (category !== 'ALL') qs.set('category', category);
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);
      const res = await api.get<PaginatedResponse<MaintenanceLog>>(`/maintenance?${qs.toString()}`);
      await exportMaintenanceReportPdf(
        res.items,
        `Periode: ${dateFrom || 'Semua'} s/d ${dateTo || 'Sekarang'} • Kategori: ${category} (${res.items.length}/${res.total} log)`,
        settings
      );
    } finally {
      setBusy('');
    }
  };

  const handlePartsPdf = async () => {
    setBusy('parts-pdf');
    try {
      const qs = new URLSearchParams({ page: '1', limit: '200' });
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);
      const [reps, inv] = await Promise.all([
        api.get<PaginatedResponse<PartReplacement>>(`/parts/replacements/list?${qs.toString()}`),
        api.get<PaginatedResponse<SparePart>>('/parts?page=1&limit=200'),
      ]);
      await exportPartsReportPdf(
        reps.items,
        inv.items,
        `Periode: ${dateFrom || 'Semua'} s/d ${dateTo || 'Sekarang'}`,
        settings
      );
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Pusat Laporan &amp; Export Audit (PDF / Excel)</h1>
        <p className="text-xs text-slate-500">
          Untuk data ribuan baris, gunakan Export Excel (.xlsx) untuk rekap penuh atau filter tanggal terlebih dahulu sebelum cetak PDF.
        </p>
      </div>

      {/* Global Filter Bar */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <h2 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          Filter Periode &amp; Kategori Laporan
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Kategori Peralatan</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            >
              <option value="ALL">Semua Kategori CNS-ATM</option>
              <option value="COM">COM — Komunikasi</option>
              <option value="NAV">NAV — Navigasi</option>
              <option value="SUR">SUR — Surveillance</option>
              <option value="ATM">ATM — Otomasi &amp; Data</option>
              <option value="SUP">SUP — Fasilitas Penunjang</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Dari Tanggal</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Sampai Tanggal</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Report Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-sky-50 p-2.5 text-sky-700">
              <Radio className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-slate-900">Kartu Riwayat Peralatan (Per Alat)</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Cari cepat dari ribuan alat untuk mengunduh Kartu Riwayat resmi lengkap dengan logo &amp; tanda tangan.
              </p>
            </div>
          </div>

          <div className="mt-3.5">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Cari &amp; Pilih Peralatan</label>
            <EquipmentPicker value={selectedEqId} onChange={setSelectedEqId} />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!selectedEqId || busy === 'eq-pdf'}
              onClick={handleEqCardPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              {busy === 'eq-pdf' ? 'Menyiapkan PDF...' : 'Kartu Riwayat (PDF)'}
            </button>
            <button
              type="button"
              disabled={!selectedEqId}
              onClick={() => downloadExcel(`/reports/export/equipment-card/${selectedEqId}.xlsx`)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" /> Excel (.xlsx)
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-slate-900">Rekap Inventaris Seluruh Peralatan</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Export Excel penuh seluruh peralatan CNS-ATM (mampu mengekspor ribuan baris dengan cepat).
              </p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => downloadExcel('/reports/export/equipment.xlsx', { category })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-4 w-4" /> Unduh Daftar Peralatan (.xlsx)
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-700">
              <Wrench className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-slate-900">Laporan Log Pemeliharaan (PM / CM / Kalibrasi)</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Rekap kegiatan pemeliharaan lengkap sesuai filter periode &amp; kategori di atas.
              </p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy === 'maint-pdf'}
              onClick={handleMaintPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              <FileText className="h-4 w-4" />
              {busy === 'maint-pdf' ? 'Menyiapkan PDF...' : 'Unduh PDF (Maks 200 terbaru)'}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadExcel('/reports/export/maintenance.xlsx', {
                  category,
                  date_from: dateFrom,
                  date_to: dateTo,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-4 w-4" /> Unduh Semua Excel (.xlsx)
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-amber-50 p-2.5 text-amber-700">
              <Package className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-slate-900">Laporan Pergantian Part &amp; Stok Gudang</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Riwayat pergantian part/modul (S/N lama &amp; baru) serta posisi stok gudang suku cadang terkini.
              </p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy === 'parts-pdf'}
              onClick={handlePartsPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              <FileText className="h-4 w-4" />
              {busy === 'parts-pdf' ? 'Menyiapkan PDF...' : 'Unduh PDF'}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadExcel('/reports/export/parts.xlsx', {
                  date_from: dateFrom,
                  date_to: dateTo,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-4 w-4" /> Unduh Semua Excel (.xlsx)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

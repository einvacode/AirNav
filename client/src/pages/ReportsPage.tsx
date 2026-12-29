import { useEffect, useState } from 'react';
import { FileText, FileSpreadsheet, Radio, Wrench, Package } from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Equipment, EquipmentDetailResponse, MaintenanceLog, PartReplacement, SparePart } from '../types';
import {
  exportEquipmentCardPdf,
  exportMaintenanceReportPdf,
  exportPartsReportPdf,
} from '../lib/pdfExport';

export function ReportsPage() {
  const { settings } = useAuth();
  const [equipmentList, setEquipmentList] = useState<Equipment[]>([]);
  const [selectedEqId, setSelectedEqId] = useState('');
  const [category, setCategory] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    api.get<Equipment[]>('/equipment').then((list) => {
      setEquipmentList(list);
      if (list[0]) setSelectedEqId(String(list[0].id));
    });
  }, []);

  const handleEqCardPdf = async () => {
    if (!selectedEqId) return;
    setBusy('eq-pdf');
    try {
      const detail = await api.get<EquipmentDetailResponse>(`/equipment/${selectedEqId}`);
      exportEquipmentCardPdf(detail, settings);
    } finally {
      setBusy('');
    }
  };

  const handleMaintPdf = async () => {
    setBusy('maint-pdf');
    try {
      const qs = new URLSearchParams();
      if (category !== 'ALL') qs.set('category', category);
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);
      const logs = await api.get<MaintenanceLog[]>(`/maintenance?${qs.toString()}`);
      exportMaintenanceReportPdf(
        logs,
        `Periode: ${dateFrom || 'Semua'} s/d ${dateTo || 'Sekarang'} • Kategori: ${category}`,
        settings
      );
    } finally {
      setBusy('');
    }
  };

  const handlePartsPdf = async () => {
    setBusy('parts-pdf');
    try {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);
      const [reps, inv] = await Promise.all([
        api.get<PartReplacement[]>(`/parts/replacements/list?${qs.toString()}`),
        api.get<SparePart[]>('/parts'),
      ]);
      exportPartsReportPdf(
        reps,
        inv,
        `Periode: ${dateFrom || 'Semua'} s/d ${dateTo || 'Sekarang'}`,
        settings
      );
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
          Pusat Laporan &amp; Export Audit (PDF / Excel)
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Unduh Kartu Riwayat Peralatan, Log Pemeliharaan, dan Laporan Pergantian Part &amp; Stok Gudang siap cetak.
        </p>
      </div>

      {/* Global Filter Bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
          Filter Periode &amp; Kategori Laporan
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Kategori Peralatan</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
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
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Sampai Tanggal</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Report Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Card 1: Kartu Riwayat Alat */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-sky-50 p-3 text-sky-700">
              <Radio className="h-6 w-6" />
            </div>
            <div className="flex-1">
              <h3 className="text-base font-bold text-slate-900">Kartu Riwayat Peralatan (Per Alat)</h3>
              <p className="mt-1 text-xs text-slate-500">
                Dokumen lengkap identitas, tanggal beli, pemasangan, commissioning, seluruh riwayat pemeliharaan, pergantian part (S/N lama → baru), dan blok tanda tangan.
              </p>
            </div>
          </div>

          <div className="mt-4">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Pilih Peralatan</label>
            <select
              value={selectedEqId}
              onChange={(e) => setSelectedEqId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs"
            >
              {equipmentList.map((eq) => (
                <option key={eq.id} value={eq.id}>
                  [{eq.code}] {eq.name}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!selectedEqId || busy === 'eq-pdf'}
              onClick={handleEqCardPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              {busy === 'eq-pdf' ? 'Menyiapkan PDF...' : 'Unduh Kartu Riwayat (PDF)'}
            </button>
            <button
              type="button"
              disabled={!selectedEqId}
              onClick={() => downloadExcel(`/reports/export/equipment-card/${selectedEqId}.xlsx`)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" /> Unduh Excel (.xlsx)
            </button>
          </div>
        </div>

        {/* Card 2: Daftar Master Inventaris */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-emerald-50 p-3 text-emerald-700">
              <FileSpreadsheet className="h-6 w-6" />
            </div>
            <div className="flex-1">
              <h3 className="text-base font-bold text-slate-900">Rekap Inventaris Seluruh Peralatan</h3>
              <p className="mt-1 text-xs text-slate-500">
                Tabel Excel lengkap seluruh peralatan CNS-ATM mencakup Kode Alat, BMN, S/N, Tanggal Beli, Nilai Perolehan, Tanggal Pasang, Garansi, Status, dan jumlah pemeliharaan.
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => downloadExcel('/reports/export/equipment.xlsx', { category })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-4 w-4" /> Unduh Daftar Peralatan (.xlsx)
            </button>
          </div>
        </div>

        {/* Card 3: Laporan Log Pemeliharaan */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-indigo-50 p-3 text-indigo-700">
              <Wrench className="h-6 w-6" />
            </div>
            <div className="flex-1">
              <h3 className="text-base font-bold text-slate-900">Laporan Log Pemeliharaan (PM / CM / Kalibrasi)</h3>
              <p className="mt-1 text-xs text-slate-500">
                Rekapitulasi kegiatan pemeliharaan lengkap dengan No. WO, gejala, root cause, tindakan, parameter ukur, downtime, dan teknisi sesuai filter di atas.
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy === 'maint-pdf'}
              onClick={handleMaintPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              <FileText className="h-4 w-4" />
              {busy === 'maint-pdf' ? 'Menyiapkan PDF...' : 'Unduh Laporan PDF'}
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-4 w-4" /> Unduh Excel (.xlsx)
            </button>
          </div>
        </div>

        {/* Card 4: Laporan Pergantian Part & Stok */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-amber-50 p-3 text-amber-700">
              <Package className="h-6 w-6" />
            </div>
            <div className="flex-1">
              <h3 className="text-base font-bold text-slate-900">Laporan Pergantian Part &amp; Stok Gudang</h3>
              <p className="mt-1 text-xs text-slate-500">
                Berisi dua bagian: riwayat pergantian part/modul (lengkap S/N lama &amp; baru) serta posisi stok gudang suku cadang terkini.
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy === 'parts-pdf'}
              onClick={handlePartsPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              <FileText className="h-4 w-4" />
              {busy === 'parts-pdf' ? 'Menyiapkan PDF...' : 'Unduh Laporan PDF'}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadExcel('/reports/export/parts.xlsx', {
                  date_from: dateFrom,
                  date_to: dateTo,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-4 w-4" /> Unduh Excel (.xlsx)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Search,
  FileText,
  FileSpreadsheet,
  Trash2,
  Cpu,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  Lock,
  Award,
  XCircle,
  AlertTriangle,
  Gauge,
  ClipboardCheck,
} from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { postWithOfflineQueue } from '../lib/offlineQueue';
import { useAuth } from '../context/AuthContext';
import type { AmoStatus, MaintenanceLog, PaginatedResponse, SparePart, TaskMeasurementRow, TestEquipment } from '../types';
import { CategoryBadge, MaintTypeBadge, StatusBadge } from '../components/Badges';
import { AMO_STATUS_META, formatCurrency, formatDate, formatDateTime } from '../lib/constants';
import { exportMaintenanceReportPdf, exportRtsCertificatePdf } from '../lib/pdfExport';
import { Modal } from '../components/Modal';
import { Pagination } from '../components/Pagination';
import { EquipmentPicker } from '../components/EquipmentPicker';
import {
  MultiPartReplacementInput,
  serializePartDrafts,
  type InlinePartDraft,
} from '../components/MultiPartReplacementInput';

export function MaintenancePage() {
  const { canEdit, isAdmin, isHq, activeBranchId, user, settings } = useAuth();
  const canInspectAmo = Boolean(
    user &&
      (['hq_admin', 'branch_admin', 'branch_lead'].includes(user.role) || Number(user.inspector_auth) === 1)
  );
  const showBranchBadge = isHq && activeBranchId === 'ALL';
  const [logs, setLogs] = useState<MaintenanceLog[]>([]);
  const [total, setTotal] = useState(0);
  const [amoCounts, setAmoCounts] = useState({ open: 0, pending_inspection: 0, released: 0, rejected: 0 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [totalPages, setTotalPages] = useState(1);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [spareParts, setSpareParts] = useState<SparePart[]>([]);
  const [availableTools, setAvailableTools] = useState<TestEquipment[]>([]);
  const [selectedToolIds, setSelectedToolIds] = useState<number[]>([]);
  const [taskRows, setTaskRows] = useState<TaskMeasurementRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [type, setType] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  const [amoStatusFilter, setAmoStatusFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Feedback & AMO Inspection Modal
  const [bannerMsg, setBannerMsg] = useState('');
  const [bannerWarn, setBannerWarn] = useState<string[]>([]);
  const [bannerErr, setBannerErr] = useState('');
  const [inspectTarget, setInspectTarget] = useState<MaintenanceLog | null>(null);
  const [inspectNotes, setInspectNotes] = useState('');
  const [inspectBusy, setInspectBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [inlineParts, setInlineParts] = useState<InlinePartDraft[]>([]);
  const [form, setForm] = useState({
    equipment_id: '',
    type: 'PREVENTIVE',
    work_order_no: '',
    doc_reference: '',
    notam_number: '',
    title: '',
    start_date: new Date().toISOString().slice(0, 16),
    end_date: '',
    downtime_minutes: '0',
    symptoms: '',
    root_cause: '',
    actions_taken: '',
    measurements: '',
    condition_after: 'NORMAL',
    technician_name: '',
    supervisor_name: '',
    cost: '0',
    notes: '',
  });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (debouncedSearch) qs.set('search', debouncedSearch);
    if (type !== 'ALL') qs.set('type', type);
    if (category !== 'ALL') qs.set('category', category);
    if (amoStatusFilter !== 'ALL') qs.set('amo_status', amoStatusFilter);
    if (dateFrom) qs.set('date_from', dateFrom);
    if (dateTo) qs.set('date_to', dateTo);
    api
      .get<PaginatedResponse<MaintenanceLog>>(`/maintenance?${qs.toString()}`)
      .then((res) => {
        setLogs(res.items);
        setTotal(res.total);
        setTotalPages(res.total_pages);
        if (res.amo_counts) setAmoCounts(res.amo_counts);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [page, limit, debouncedSearch, type, category, amoStatusFilter, dateFrom, dateTo]);

  useEffect(() => {
    if (modalOpen) {
      api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
      api.get<TestEquipment[]>('/tools/options').then(setAvailableTools).catch(() => {});
    }
  }, [modalOpen]);

  const toggleToolSelection = (toolId: number) => {
    setSelectedToolIds((prev) =>
      prev.includes(toolId) ? prev.filter((id) => id !== toolId) : [...prev, toolId]
    );
  };

  const applyTaskPreset = (preset: 'VHF' | 'NAV' | 'POWER') => {
    if (preset === 'VHF') {
      setTaskRows([
        { param: 'RF Carrier Power Output', unit: 'Watt', tolerance: '45 - 55 W', as_found: '', as_left: '', result: 'PASS' },
        { param: 'Antenna VSWR', unit: 'Ratio', tolerance: '<= 1.50', as_found: '', as_left: '', result: 'PASS' },
        { param: 'Frequency Error', unit: 'Hz', tolerance: '+/- 100 Hz', as_found: '', as_left: '', result: 'PASS' },
        { param: 'AM Modulation Depth', unit: '%', tolerance: '80 - 90 %', as_found: '', as_left: '', result: 'PASS' },
      ]);
    } else if (preset === 'NAV') {
      setTaskRows([
        { param: 'Course Alignment / Bearing Error', unit: 'Deg / DDM', tolerance: '<= 1.0 deg', as_found: '', as_left: '', result: 'PASS' },
        { param: 'Modulation 30Hz / 9960Hz', unit: '%', tolerance: '28 - 32 %', as_found: '', as_left: '', result: 'PASS' },
        { param: 'Carrier RF Output Power', unit: 'Watt', tolerance: '90 - 110 W', as_found: '', as_left: '', result: 'PASS' },
      ]);
    } else {
      setTaskRows([
        { param: 'Output Voltage (L-N / DC Bus)', unit: 'Volt', tolerance: '220V +/- 2%', as_found: '', as_left: '', result: 'PASS' },
        { param: 'Output Frequency', unit: 'Hz', tolerance: '50.0 +/- 0.2 Hz', as_found: '', as_left: '', result: 'PASS' },
        { param: 'Battery Bank Voltage', unit: 'V DC', tolerance: '535 - 550 V', as_found: '', as_left: '', result: 'PASS' },
      ]);
    }
  };

  useEffect(() => {
    if (user?.full_name) {
      setForm((f) => ({ ...f, technician_name: f.technician_name || user.full_name }));
    }
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setBannerErr('');
    setBannerWarn([]);
    try {
      const result = await postWithOfflineQueue<any>(
        '/maintenance',
        {
          equipment_id: Number(form.equipment_id),
          type: form.type,
          work_order_no: form.work_order_no,
          doc_reference: form.doc_reference,
          notam_number: form.notam_number,
          title: form.title,
          start_date: form.start_date,
          end_date: form.end_date || null,
          downtime_minutes: Number(form.downtime_minutes) || 0,
          symptoms: form.symptoms,
          root_cause: form.root_cause,
          actions_taken: form.actions_taken,
          measurements: form.measurements,
          condition_after: form.condition_after,
          technician_name: form.technician_name,
          supervisor_name: form.supervisor_name,
          cost: Number(form.cost) || 0,
          notes: form.notes,
          tools_used_ids: selectedToolIds,
          task_measurements: taskRows,
          part_replacements: serializePartDrafts(inlineParts),
        },
        `Log Pemeliharaan: ${form.title}`
      );

      setModalOpen(false);
      setInlineParts([]);
      setSelectedToolIds([]);
      setTaskRows([]);
      if (result.queued) {
        setBannerMsg('Perangkat sedang OFFLINE — log pemeliharaan disimpan aman ke Antrean Sync dan akan terkirim otomatis saat sinyal kembali!');
      } else {
        const created = result.data || {};
        setBannerMsg(`Log pemeliharaan ${created.work_order_no || ''} tersimpan (Status AMO: Menunggu Verifikasi RTS).`);
        if (Array.isArray(created.amo_warnings) && created.amo_warnings.length > 0) {
          setBannerWarn(created.amo_warnings);
        }
        load();
      }
      setForm((f) => ({
        ...f,
        title: '',
        work_order_no: '',
        doc_reference: '',
        notam_number: '',
        symptoms: '',
        root_cause: '',
        actions_taken: '',
        measurements: '',
        notes: '',
      }));
      load();
    } catch (err: any) {
      setBannerErr(err.message || 'Gagal menyimpan log pemeliharaan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReleaseRts = async () => {
    if (!inspectTarget) return;
    setInspectBusy(true);
    setBannerErr('');
    try {
      const res = await api.post<{ message: string }>(`/maintenance/${inspectTarget.id}/release`, {
        inspection_notes: inspectNotes,
      });
      setInspectTarget(null);
      setInspectNotes('');
      setBannerMsg(res.message);
      load();
    } catch (err: any) {
      setBannerErr(err.message);
    } finally {
      setInspectBusy(false);
    }
  };

  const handleRejectRts = async () => {
    if (!inspectTarget) return;
    if (!inspectNotes.trim()) {
      setBannerErr('Isi catatan alasan pengembalian / revisi terlebih dahulu.');
      return;
    }
    setInspectBusy(true);
    setBannerErr('');
    try {
      const res = await api.post<{ message: string }>(`/maintenance/${inspectTarget.id}/reject`, {
        inspection_notes: inspectNotes,
      });
      setInspectTarget(null);
      setInspectNotes('');
      setBannerMsg(res.message);
      load();
    } catch (err: any) {
      setBannerErr(err.message);
    } finally {
      setInspectBusy(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Hapus catatan pemeliharaan ini?')) return;
    setBannerErr('');
    try {
      await api.delete(`/maintenance/${id}`);
      load();
    } catch (err: any) {
      setBannerErr(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Riwayat Pemeliharaan (E-Logbook)</h1>
            <span className="rounded-full bg-sky-100 px-2.5 py-0.5 font-mono text-xs font-bold text-sky-800">
              {total.toLocaleString('id-ID')} Log
            </span>
          </div>
          <p className="text-xs text-slate-500">Klik baris untuk membuka rincian temuan, parameter ukur, dan daftar part diganti.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              exportMaintenanceReportPdf(
                logs,
                `Halaman ${page} • Periode: ${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'} • Kategori: ${category}`,
                settings
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-3.5 w-3.5 text-rose-600" /> PDF
          </button>
          <button
            type="button"
            onClick={() =>
              downloadExcel('/reports/export/maintenance.xlsx', {
                category,
                type,
                date_from: dateFrom,
                date_to: dateTo,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Excel
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#134074]"
            >
              <Plus className="h-3.5 w-3.5" /> Catat Pemeliharaan
            </button>
          )}
        </div>
      </div>

      {/* AMO Feedback & ATSEP Warning Banners */}
      {bannerMsg && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" /> {bannerMsg}
          </span>
          <button type="button" onClick={() => setBannerMsg('')} className="text-[11px] underline">Tutup</button>
        </div>
      )}
      {bannerWarn.length > 0 && (
        <div className="rounded-xl bg-amber-50 px-4 py-2.5 text-xs text-amber-900 ring-1 ring-amber-200">
          <p className="flex items-center gap-1.5 font-bold">
            <AlertTriangle className="h-4 w-4 text-amber-600" /> Catatan Kepatuhan Lisensi ATSEP (CASR Part 69):
          </p>
          <ul className="mt-1 list-disc pl-5 text-[11px]">
            {bannerWarn.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}
      {bannerErr && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800 ring-1 ring-rose-200">
          <span>{bannerErr}</span>
          <button type="button" onClick={() => setBannerErr('')} className="text-[11px] underline">Tutup</button>
        </div>
      )}

      {/* AMO Workflow Filter Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: 'ALL', label: 'Semua Status AMO', count: amoCounts.open + amoCounts.pending_inspection + amoCounts.released + amoCounts.rejected },
          { key: 'PENDING_INSPECTION', label: 'Menunggu Verifikasi RTS', count: amoCounts.pending_inspection, tone: 'amber' },
          { key: 'RELEASED', label: 'Released / RTS 🔒', count: amoCounts.released, tone: 'emerald' },
          { key: 'REJECTED', label: 'Perlu Revisi', count: amoCounts.rejected, tone: 'rose' },
          { key: 'OPEN', label: 'Open / Proses', count: amoCounts.open, tone: 'slate' },
        ].map((tab) => {
          const active = amoStatusFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setAmoStatusFilter(tab.key);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? 'bg-[#0B2545] text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact Filters */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari No. WO, kode/nama alat, pekerjaan, teknisi..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="ALL">Semua Kategori</option>
            <option value="COM">COM</option>
            <option value="NAV">NAV</option>
            <option value="SUR">SUR</option>
            <option value="ATM">ATM</option>
            <option value="SUP">SUP</option>
          </select>

          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="ALL">Semua Jenis</option>
            <option value="PREVENTIVE">Preventive</option>
            <option value="CORRECTIVE">Corrective</option>
            <option value="CALIBRATION">Kalibrasi</option>
            <option value="INSPECTION">Inspeksi</option>
            <option value="INSTALLATION">Instalasi</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
          />
          <span className="text-[11px] text-slate-400">s/d</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
          />
        </div>
      </div>

      {/* Compact Expandable Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="w-7 px-2 py-2.5"></th>
                <th className="px-3 py-2.5">Tanggal &amp; WO</th>
                <th className="px-3 py-2.5">Peralatan</th>
                <th className="px-3 py-2.5">Pekerjaan &amp; Part</th>
                <th className="px-3 py-2.5">Jenis</th>
                <th className="px-3 py-2.5">Status Alat</th>
                <th className="px-3 py-2.5">Status AMO / RTS</th>
                <th className="px-3 py-2.5">Teknisi</th>
                <th className="px-3 py-2.5 text-right">Aksi AMO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-xs text-slate-500">
                    Memuat riwayat pemeliharaan...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-xs text-slate-500">
                    Belum ada catatan pemeliharaan sesuai filter.
                  </td>
                </tr>
              ) : (
                logs.map((m) => {
                  const isOpen = expandedId === m.id;
                  return (
                    <React.Fragment key={m.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : m.id)}
                        className={`cursor-pointer transition ${isOpen ? 'bg-sky-50/60' : 'hover:bg-slate-50/80'}`}
                      >
                        <td className="px-2 py-2 text-slate-400">
                          {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono">
                          <p className="font-bold text-slate-800">{formatDateTime(m.start_date)}</p>
                          <p className="text-[10px] text-slate-500">{m.work_order_no || '-'}</p>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {showBranchBadge && m.branch_code && (
                              <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                                {m.branch_code}
                              </span>
                            )}
                            {m.equipment_category && <CategoryBadge category={m.equipment_category} />}
                            <Link
                              to={`/equipment/${m.equipment_id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="font-mono text-xs font-bold text-[#0B2545] hover:text-sky-600 hover:underline"
                            >
                              {m.equipment_code}
                            </Link>
                          </div>
                          <p className="max-w-[180px] truncate text-[10px] text-slate-500">{m.equipment_name}</p>
                        </td>
                        <td className="max-w-[280px] px-3 py-2">
                          <p className="truncate text-xs font-semibold text-slate-900" title={m.title}>
                            {m.title}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            {(m.parts_replaced_count || 0) > 0 && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                                <Cpu className="h-2.5 w-2.5" /> {m.parts_replaced_count} Part
                              </span>
                            )}
                            {m.downtime_minutes > 0 && (
                              <span className="font-mono text-[10px] font-semibold text-rose-600">
                                DT: {m.downtime_minutes}m
                              </span>
                            )}
                            {m.notam_number && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-800">
                                NOTAM: {m.notam_number}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <MaintTypeBadge type={m.type} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <StatusBadge status={m.condition_after} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {(() => {
                            const st = (m.amo_status || 'PENDING_INSPECTION') as AmoStatus;
                            const meta = AMO_STATUS_META[st] || AMO_STATUS_META.PENDING_INSPECTION;
                            return (
                              <div>
                                <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${meta.badge}`}>
                                  {st === 'RELEASED' && <Lock className="h-2.5 w-2.5" />}
                                  {meta.short}
                                </span>
                                {m.rts_cert_no && (
                                  <p className="mt-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                                    {m.rts_cert_no}
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="max-w-[140px] px-3 py-2">
                          <p className="truncate font-medium text-slate-700">{m.technician_name}</p>
                          {m.technician_license_no && (
                            <p className="truncate font-mono text-[9px] text-slate-400">{m.technician_license_no}</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1">
                            {m.amo_status === 'RELEASED' ? (
                              <button
                                type="button"
                                onClick={() => exportRtsCertificatePdf(m, settings)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                                title="Cetak Sertifikat Return to Service (RTS)"
                              >
                                <Award className="h-3 w-3" /> RTS PDF
                              </button>
                            ) : (
                              <>
                                {canInspectAmo && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInspectTarget(m);
                                      setInspectNotes(m.inspection_notes || '');
                                      setBannerErr('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
                                    title="Verifikasi QA & Terbitkan Return to Service (RTS)"
                                  >
                                    <ShieldCheck className="h-3 w-3" /> Verifikasi RTS
                                  </button>
                                )}
                                {isAdmin && !m.is_locked && (
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(m.id)}
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    title="Hapus log (hanya sebelum RTS)"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={9} className="px-6 py-3.5 text-xs text-slate-700">
                            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                              {m.symptoms && (
                                <p>
                                  <strong className="text-slate-500">Gejala/Temuan:</strong> {m.symptoms}
                                </p>
                              )}
                              {m.root_cause && m.root_cause !== '-' && (
                                <p>
                                  <strong className="text-slate-500">Root Cause:</strong> {m.root_cause}
                                </p>
                              )}
                              <p className="md:col-span-2">
                                <strong className="text-slate-500">Tindakan:</strong> {m.actions_taken}
                              </p>
                              {m.measurements && (
                                <div className="rounded-lg bg-white px-3 py-1.5 font-mono text-[11px] ring-1 ring-slate-200 md:col-span-2">
                                  <strong className="text-sky-800">Parameter Ukur:</strong> {m.measurements}
                                </div>
                              )}
                              {m.doc_reference && (
                                <div className="text-[11px] text-slate-600 md:col-span-2">
                                  <strong className="text-slate-500">Ref. Dokumen / SOP &amp; Revisi:</strong>{' '}
                                  <span className="font-mono font-semibold text-[#0B2545]">{m.doc_reference}</span>
                                </div>
                              )}
                              {m.task_measurements && m.task_measurements.length > 0 && (
                                <div className="rounded-lg border border-sky-200 bg-white p-2.5 md:col-span-2">
                                  <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-[#0B2545]">
                                    <ClipboardCheck className="h-3.5 w-3.5 text-sky-600" />
                                    Task Card Parameter (As-Found vs As-Left) — {m.task_measurements.length} Item
                                  </p>
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left text-[10px]">
                                      <thead>
                                        <tr className="border-b border-slate-200 bg-slate-50 font-bold uppercase text-slate-500">
                                          <th className="px-2 py-1">Parameter</th>
                                          <th className="px-2 py-1">Toleransi</th>
                                          <th className="px-2 py-1">As-Found</th>
                                          <th className="px-2 py-1">As-Left</th>
                                          <th className="px-2 py-1 text-center">Hasil</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 font-mono">
                                        {m.task_measurements.map((tm, i) => (
                                          <tr key={i}>
                                            <td className="px-2 py-1 font-sans font-semibold text-slate-800">
                                              {tm.param} {tm.unit ? <span className="text-slate-400">({tm.unit})</span> : ''}
                                            </td>
                                            <td className="px-2 py-1 text-slate-500">{tm.tolerance || '-'}</td>
                                            <td className="px-2 py-1 text-amber-800">{tm.as_found || '-'}</td>
                                            <td className="px-2 py-1 font-bold text-sky-800">{tm.as_left || '-'}</td>
                                            <td className="px-2 py-1 text-center">
                                              <span
                                                className={`rounded px-1.5 py-0.5 font-sans text-[9px] font-extrabold ${
                                                  tm.result === 'PASS'
                                                    ? 'bg-emerald-100 text-emerald-800'
                                                    : tm.result === 'FAIL'
                                                      ? 'bg-rose-100 text-rose-700'
                                                      : 'bg-slate-100 text-slate-600'
                                                }`}
                                              >
                                                {tm.result}
                                              </span>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}
                              {m.tools_used && m.tools_used.length > 0 && (
                                <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-2.5 md:col-span-2">
                                  <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-teal-900">
                                    <Gauge className="h-3.5 w-3.5 text-teal-700" />
                                    Traceability Alat Ukur &amp; Kalibrasi ({m.tools_used.length} Unit):
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {m.tools_used.map((tl, i) => (
                                      <div key={tl.id || i} className="rounded bg-white px-2.5 py-1 text-[10px] ring-1 ring-teal-200">
                                        <span className="font-mono font-bold text-[#0B2545]">{tl.tool_code}</span>{' '}
                                        <span className="font-semibold text-slate-700">{tl.name}</span>
                                        <span className="ml-1.5 font-mono text-slate-500">
                                          (S/N: {tl.serial_number || '-'} • Cert: {tl.cert_number || '-'} • s/d {formatDate(tl.next_cal_due)})
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {m.replaced_parts && m.replaced_parts.length > 0 && (
                                <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-2.5 md:col-span-2">
                                  <p className="mb-1.5 text-[11px] font-bold text-indigo-900">
                                    Part Diganti dalam Pekerjaan Ini ({m.replaced_parts.length}):
                                  </p>
                                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                    {m.replaced_parts.map((rp, idx) => (
                                      <div key={rp.id || idx} className="rounded bg-white px-2.5 py-1.5 text-[11px] ring-1 ring-indigo-100">
                                        <p className="font-bold text-slate-800">
                                          {rp.part_name} ({rp.quantity} {rp.unit || 'Unit'})
                                          {rp.part_brand ? <span className="font-normal text-sky-700"> • {rp.part_brand}</span> : null}
                                        </p>
                                        {(rp.old_serial_number || rp.new_serial_number) && (
                                          <p className="font-mono text-[10px] text-slate-500">
                                            S/N: {rp.old_serial_number || '-'} → {rp.new_serial_number || '-'}
                                          </p>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                              <div className="flex flex-wrap items-center justify-between pt-1 text-[11px] text-slate-500 md:col-span-2">
                                <span>
                                  Pemeriksa / Inspector: <strong>{m.inspector_name || m.supervisor_name || '—'}</strong>
                                  {m.inspector_license_no ? ` (${m.inspector_license_no})` : ''}
                                  {m.inspected_at ? ` • ${formatDateTime(m.inspected_at)}` : ''}
                                  {m.notes ? ` • Catatan: ${m.notes}` : ''}
                                </span>
                                {m.cost > 0 && <span className="font-mono font-bold text-slate-800">{formatCurrency(m.cost)}</span>}
                              </div>
                              {m.inspection_notes && (
                                <div
                                  className={`rounded-lg px-3 py-2 text-[11px] md:col-span-2 ${
                                    m.amo_status === 'REJECTED'
                                      ? 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
                                      : 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200'
                                  }`}
                                >
                                  <strong>Catatan Verifikasi QA/Inspector ({m.rts_cert_no || m.amo_status}):</strong> {m.inspection_notes}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={page}
          limit={limit}
          total={total}
          totalPages={totalPages}
          onPageChange={setPage}
          onLimitChange={(n) => {
            setLimit(n);
            setPage(1);
          }}
          label="log pemeliharaan"
        />
      </div>

      {/* Create Maintenance Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Catat Log Pemeliharaan Baru"
        subtitle="Cari alat cepat, perbarui status alat otomatis, dan catat banyak pergantian part sekaligus."
        size="xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Cari &amp; Pilih Peralatan *</label>
              <EquipmentPicker
                required
                value={form.equipment_id}
                onChange={(val) => setForm({ ...form, equipment_id: val })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jenis Pemeliharaan *</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="PREVENTIVE">Preventive (Berkala)</option>
                <option value="CORRECTIVE">Corrective (Perbaikan)</option>
                <option value="CALIBRATION">Kalibrasi / Flight Check</option>
                <option value="INSPECTION">Inspeksi / Audit</option>
                <option value="INSTALLATION">Instalasi / Modifikasi</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Judul Pekerjaan *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Contoh: Perbaikan Modul PA & Verifikasi VSWR"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">No. Work Order</label>
              <input
                value={form.work_order_no}
                onChange={(e) => setForm({ ...form, work_order_no: e.target.value })}
                placeholder="Auto jika kosong"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Waktu Mulai *</label>
              <input
                required
                type="datetime-local"
                value={form.start_date}
                onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Waktu Selesai</label>
              <input
                type="datetime-local"
                value={form.end_date}
                onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Downtime (Menit)</label>
              <input
                type="number"
                min="0"
                value={form.downtime_minutes}
                onChange={(e) => setForm({ ...form, downtime_minutes: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Gejala / Keluhan Awal</label>
              <input
                value={form.symptoms}
                onChange={(e) => setForm({ ...form, symptoms: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Analisis Penyebab (Root Cause)</label>
              <input
                value={form.root_cause}
                onChange={(e) => setForm({ ...form, root_cause: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tindakan Pemeliharaan / Perbaikan *</label>
              <textarea
                required
                rows={3}
                value={form.actions_taken}
                onChange={(e) => setForm({ ...form, actions_taken: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Parameter Pengukuran</label>
              <input
                value={form.measurements}
                onChange={(e) => setForm({ ...form, measurements: e.target.value })}
                placeholder="TX Power: 50W | VSWR: 1.15 | Suhu: 38°C"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status Alat Setelah Pekerjaan</label>
              <select
                value={form.condition_after}
                onChange={(e) => setForm({ ...form, condition_after: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="NORMAL">Normal / Serviceable</option>
                <option value="DEGRADED">Degraded / Terbatas</option>
                <option value="MAINTENANCE">Dalam Pemeliharaan</option>
                <option value="FAULT">Gangguan / U/S</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Teknisi Pelaksana *</label>
              <input
                required
                value={form.technician_name}
                onChange={(e) => setForm({ ...form, technician_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Supervisor / Pemeriksa</label>
              <input
                value={form.supervisor_name}
                onChange={(e) => setForm({ ...form, supervisor_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Referensi Dokumen / Manual / SOP &amp; Revisi (Standar AMO)
              </label>
              <input
                value={form.doc_reference}
                onChange={(e) => setForm({ ...form, doc_reference: e.target.value })}
                placeholder="Contoh: AMM-RS-M3TR-4200 Rev. 4.1 / SOP-CNS-VHF-01"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">No. NOTAM (Bila Ada Outage)</label>
              <input
                value={form.notam_number}
                onChange={(e) => setForm({ ...form, notam_number: e.target.value })}
                placeholder="Contoh: A2814/26 NOTAMN"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          {/* AMO Phase 2: Calibrated Test Equipment Picker */}
          <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-bold text-teal-950">
                <Gauge className="h-4 w-4 text-teal-700" />
                Alat Ukur &amp; Kalibrasi yang Dipakai ({selectedToolIds.length} dipilih)
              </p>
              <span className="text-[10px] text-teal-800">Alat ukur EXPIRED otomatis dikunci sesuai standar AMO</span>
            </div>
            {availableTools.length === 0 ? (
              <p className="text-[11px] text-slate-500">Belum ada alat ukur terdaftar di cabang ini.</p>
            ) : (
              <div className="grid max-h-36 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                {availableTools.map((tl) => {
                  const blocked = tl.cal_status === 'EXPIRED' || tl.cal_status === 'OUT_OF_SERVICE' || tl.cal_status === 'IN_CALIBRATION';
                  const checked = selectedToolIds.includes(tl.id);
                  return (
                    <label
                      key={tl.id}
                      className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition ${
                        blocked
                          ? 'cursor-not-allowed border-rose-200 bg-rose-50/70 opacity-75'
                          : checked
                            ? 'cursor-pointer border-teal-500 bg-white ring-1 ring-teal-400'
                            : 'cursor-pointer border-slate-200 bg-white hover:border-teal-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={blocked}
                        checked={checked}
                        onChange={() => toggleToolSelection(tl.id)}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold text-slate-800">
                          <span className="font-mono text-[#0B2545]">{tl.tool_code}</span> — {tl.name}
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-500">
                          S/N: {tl.serial_number || '-'} •{' '}
                          {blocked ? (
                            <span className="font-bold text-rose-700">{tl.cal_status} (DILARANG PAKAI)</span>
                          ) : (
                            <span className={tl.cal_status === 'DUE_SOON' ? 'font-bold text-amber-700' : 'text-emerald-700'}>
                              Valid s/d {formatDate(tl.next_cal_due)}
                            </span>
                          )}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* AMO Phase 2: Task Card Checklist As-Found vs As-Left */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#0B2545]">
                <ClipboardCheck className="h-4 w-4 text-sky-700" />
                Task Card Parameter Ukur (As-Found vs As-Left)
              </p>
              <div className="flex flex-wrap gap-1">
                <button type="button" onClick={() => applyTaskPreset('VHF')} className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-sky-800 ring-1 ring-sky-200 hover:bg-sky-100">
                  + Preset VHF/RF
                </button>
                <button type="button" onClick={() => applyTaskPreset('NAV')} className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-indigo-800 ring-1 ring-indigo-200 hover:bg-indigo-100">
                  + Preset DVOR/ILS
                </button>
                <button type="button" onClick={() => applyTaskPreset('POWER')} className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100">
                  + Preset UPS/Power
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTaskRows([...taskRows, { param: '', unit: '', tolerance: '', as_found: '', as_left: '', result: 'PASS' }])
                  }
                  className="rounded bg-[#0B2545] px-2 py-0.5 text-[10px] font-bold text-white hover:bg-[#134074]"
                >
                  + Baris
                </button>
              </div>
            </div>
            {taskRows.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Opsional: klik salah satu preset di atas atau "+ Baris" untuk mencatat parameter As-Found &amp; As-Left terstruktur.
              </p>
            ) : (
              <div className="space-y-1.5">
                {taskRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 rounded-lg bg-white p-1.5 ring-1 ring-slate-200">
                    <input
                      value={row.param}
                      onChange={(e) => {
                        const copy = [...taskRows];
                        copy[idx] = { ...copy[idx], param: e.target.value };
                        setTaskRows(copy);
                      }}
                      placeholder="Parameter"
                      className="col-span-3 rounded border border-slate-200 px-2 py-1 text-[11px]"
                    />
                    <input
                      value={row.unit}
                      onChange={(e) => {
                        const copy = [...taskRows];
                        copy[idx] = { ...copy[idx], unit: e.target.value };
                        setTaskRows(copy);
                      }}
                      placeholder="Satuan"
                      className="col-span-1 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                    />
                    <input
                      value={row.tolerance}
                      onChange={(e) => {
                        const copy = [...taskRows];
                        copy[idx] = { ...copy[idx], tolerance: e.target.value };
                        setTaskRows(copy);
                      }}
                      placeholder="Toleransi"
                      className="col-span-2 rounded border border-slate-200 px-2 py-1 font-mono text-[11px]"
                    />
                    <input
                      value={row.as_found}
                      onChange={(e) => {
                        const copy = [...taskRows];
                        copy[idx] = { ...copy[idx], as_found: e.target.value };
                        setTaskRows(copy);
                      }}
                      placeholder="As-Found"
                      className="col-span-2 rounded border border-amber-200 bg-amber-50/30 px-2 py-1 font-mono text-[11px]"
                    />
                    <input
                      value={row.as_left}
                      onChange={(e) => {
                        const copy = [...taskRows];
                        copy[idx] = { ...copy[idx], as_left: e.target.value };
                        setTaskRows(copy);
                      }}
                      placeholder="As-Left"
                      className="col-span-2 rounded border border-sky-200 bg-sky-50/30 px-2 py-1 font-mono text-[11px]"
                    />
                    <select
                      value={row.result}
                      onChange={(e) => {
                        const copy = [...taskRows];
                        copy[idx] = { ...copy[idx], result: e.target.value as any };
                        setTaskRows(copy);
                      }}
                      className="col-span-1 rounded border border-slate-200 bg-white px-1 py-1 text-[10px] font-bold"
                    >
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                      <option value="NA">N/A</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setTaskRows(taskRows.filter((_, i) => i !== idx))}
                      className="col-span-1 flex items-center justify-center rounded text-rose-500 hover:bg-rose-50"
                      title="Hapus baris"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <MultiPartReplacementInput
            items={inlineParts}
            onChange={setInlineParts}
            spareParts={spareParts}
            defaultReason={form.type === 'PREVENTIVE' ? 'PREVENTIVE' : 'RUSAK'}
          />

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white hover:bg-[#134074]">
              {submitting ? 'Menyimpan...' : 'Simpan Log Pemeliharaan'}
            </button>
          </div>
        </form>
      </Modal>
      {/* AMO Inspection & Return to Service (RTS) Modal */}
      <Modal
        open={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        title="Verifikasi QA & Return to Service (RTS)"
        subtitle="Dual Sign-Off standar AMO: setelah diterbitkan RTS, log terkunci permanen dan sertifikat RTS dapat dicetak."
        size="lg"
      >
        {inspectTarget && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-sm font-extrabold text-[#0B2545]">
                  {inspectTarget.work_order_no} • {inspectTarget.equipment_code}
                </p>
                <StatusBadge status={inspectTarget.condition_after} />
              </div>
              <p className="mt-1 font-bold text-slate-800">{inspectTarget.title}</p>
              <p className="mt-1 text-slate-600">{inspectTarget.actions_taken}</p>
              {inspectTarget.measurements && (
                <p className="mt-1.5 rounded bg-white px-2.5 py-1 font-mono text-[11px] text-sky-900 ring-1 ring-slate-200">
                  Parameter Ukur: {inspectTarget.measurements}
                </p>
              )}
              <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-slate-200 pt-2 sm:grid-cols-2">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Teknisi Pelaksana</span>
                  <p className="font-bold text-slate-800">{inspectTarget.technician_name}</p>
                  <p className="font-mono text-[10px] text-slate-500">
                    Lisensi ATSEP: {inspectTarget.technician_license_no || 'Belum tercatat'}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Certifying Inspector (Anda)</span>
                  <p className="font-bold text-emerald-800">{user?.full_name}</p>
                  <p className="font-mono text-[10px] text-emerald-700">
                    Lisensi ATSEP: {user?.atsep_license_no || 'Belum diisi di Profil'}
                  </p>
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Catatan Verifikasi QA / Alasan Revisi
              </label>
              <textarea
                rows={3}
                value={inspectNotes}
                onChange={(e) => setInspectNotes(e.target.value)}
                placeholder="Contoh: Parameter RF/Modulasi sesuai toleransi CASR 171 & ICAO Annex 10. Layak Return to Service."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="rounded-xl bg-amber-50 p-3 text-[11px] text-amber-900 ring-1 ring-amber-200">
              <strong>Perhatian Audit AMO:</strong> Begitu Anda menekan <strong>Terbitkan RTS &amp; Kunci Permanen</strong>,
              catatan ini tidak lagi bisa diedit atau dihapus, dan akan tercatat di <em>Immutable Audit Trail</em>.
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                disabled={inspectBusy}
                onClick={handleRejectRts}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" /> Kembalikan untuk Revisi
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInspectTarget(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={inspectBusy}
                  onClick={handleReleaseRts}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {inspectBusy ? 'Memproses...' : 'Terbitkan RTS & Kunci Permanen'}
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

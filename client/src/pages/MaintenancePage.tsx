import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, FileText, FileSpreadsheet, Trash2, Cpu, ChevronDown, ChevronRight } from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { MaintenanceLog, PaginatedResponse, SparePart } from '../types';
import { CategoryBadge, MaintTypeBadge, StatusBadge } from '../components/Badges';
import { formatCurrency, formatDateTime } from '../lib/constants';
import { exportMaintenanceReportPdf } from '../lib/pdfExport';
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
  const showBranchBadge = isHq && activeBranchId === 'ALL';
  const [logs, setLogs] = useState<MaintenanceLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [totalPages, setTotalPages] = useState(1);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [spareParts, setSpareParts] = useState<SparePart[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [type, setType] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [inlineParts, setInlineParts] = useState<InlinePartDraft[]>([]);
  const [form, setForm] = useState({
    equipment_id: '',
    type: 'PREVENTIVE',
    work_order_no: '',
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
    if (dateFrom) qs.set('date_from', dateFrom);
    if (dateTo) qs.set('date_to', dateTo);
    api
      .get<PaginatedResponse<MaintenanceLog>>(`/maintenance?${qs.toString()}`)
      .then((res) => {
        setLogs(res.items);
        setTotal(res.total);
        setTotalPages(res.total_pages);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [page, limit, debouncedSearch, type, category, dateFrom, dateTo]);

  useEffect(() => {
    if (modalOpen) {
      api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
    }
  }, [modalOpen]);

  useEffect(() => {
    if (user?.full_name) {
      setForm((f) => ({ ...f, technician_name: f.technician_name || user.full_name }));
    }
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/maintenance', {
        equipment_id: Number(form.equipment_id),
        type: form.type,
        work_order_no: form.work_order_no,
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
        part_replacements: serializePartDrafts(inlineParts),
      });

      setModalOpen(false);
      setInlineParts([]);
      setForm((f) => ({
        ...f,
        title: '',
        work_order_no: '',
        symptoms: '',
        root_cause: '',
        actions_taken: '',
        measurements: '',
        notes: '',
      }));
      load();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Hapus catatan pemeliharaan ini?')) return;
    await api.delete(`/maintenance/${id}`);
    load();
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
                <th className="px-3 py-2.5">Status Akhir</th>
                <th className="px-3 py-2.5">Teknisi</th>
                {isAdmin && <th className="px-3 py-2.5 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="px-4 py-8 text-center text-xs text-slate-500">
                    Memuat riwayat pemeliharaan...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="px-4 py-8 text-center text-xs text-slate-500">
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
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <MaintTypeBadge type={m.type} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <StatusBadge status={m.condition_after} />
                        </td>
                        <td className="max-w-[140px] truncate px-3 py-2 font-medium text-slate-700">
                          {m.technician_name}
                        </td>
                        {isAdmin && (
                          <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleDelete(m.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>

                      {isOpen && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={isAdmin ? 8 : 7} className="px-6 py-3.5 text-xs text-slate-700">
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
                                  Pemeriksa: <strong>{m.supervisor_name || '—'}</strong>
                                  {m.notes ? ` • Catatan: ${m.notes}` : ''}
                                </span>
                                {m.cost > 0 && <span className="font-mono font-bold text-slate-800">{formatCurrency(m.cost)}</span>}
                              </div>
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
    </div>
  );
}

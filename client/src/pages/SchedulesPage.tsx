import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, Gauge, Play, Plus, Upload, AlertTriangle, Clock, Trash2, Search } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { FrequencyType, PaginatedResponse, PartReplacement, PmSchedule, SparePart } from '../types';
import { CategoryBadge } from '../components/Badges';
import { formatDate, formatLifeDays, FREQ_LABELS } from '../lib/constants';
import { Modal } from '../components/Modal';
import { ImportExcelModal } from '../components/ImportExcelModal';
import { Pagination } from '../components/Pagination';
import { EquipmentPicker } from '../components/EquipmentPicker';
import {
  MultiPartReplacementInput,
  serializePartDrafts,
  type InlinePartDraft,
} from '../components/MultiPartReplacementInput';

export function SchedulesPage() {
  const { canEdit, isAdmin, isHq, activeBranchId, user } = useAuth();
  const showBranchBadge = isHq && activeBranchId === 'ALL';
  const [schedules, setSchedules] = useState<PmSchedule[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [totalPages, setTotalPages] = useState(1);
  const [counts, setCounts] = useState({ all: 0, overdue: 0, due_soon: 0, on_track: 0 });

  const [durabilityAlerts, setDurabilityAlerts] = useState<PartReplacement[]>([]);
  const [spareParts, setSpareParts] = useState<SparePart[]>([]);
  const [execInlineParts, setExecInlineParts] = useState<InlinePartDraft[]>([]);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [execSchedule, setExecSchedule] = useState<PmSchedule | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    equipment_id: '',
    title: '',
    frequency_type: 'MONTHLY' as FrequencyType,
    interval_days: '30',
    next_due_date: new Date().toISOString().slice(0, 10),
    assigned_to: '',
    checklistText: '',
    notes: '',
  });

  const [execForm, setExecForm] = useState({
    done_date: new Date().toISOString().slice(0, 10),
    actions_taken: '',
    measurements: '',
    condition_after: 'NORMAL',
    technician_name: '',
    supervisor_name: '',
    downtime_minutes: '0',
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
    if (statusFilter !== 'ALL') qs.set('status', statusFilter);
    if (category !== 'ALL') qs.set('category', category);
    if (debouncedSearch) qs.set('search', debouncedSearch);

    api
      .get<PaginatedResponse<PmSchedule>>(`/schedules?${qs.toString()}`)
      .then((res) => {
        setSchedules(res.items);
        setTotal(res.total);
        setTotalPages(res.total_pages);
        if (res.counts) setCounts(res.counts);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [page, limit, statusFilter, category, debouncedSearch]);

  useEffect(() => {
    api
      .get<PaginatedResponse<PartReplacement>>('/parts/durability/reminders?status=ALERT&page=1&limit=4')
      .then((r) => setDurabilityAlerts(r.items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (execSchedule) {
      api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
    }
  }, [execSchedule]);

  useEffect(() => {
    if (user?.full_name) {
      setForm((f) => ({ ...f, assigned_to: f.assigned_to || user.full_name }));
      setExecForm((f) => ({ ...f, technician_name: f.technician_name || user.full_name }));
    }
  }, [user]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/schedules', {
        equipment_id: Number(form.equipment_id),
        title: form.title,
        frequency_type: form.frequency_type,
        interval_days: Number(form.interval_days) || 30,
        next_due_date: form.next_due_date,
        assigned_to: form.assigned_to,
        checklist: form.checklistText.split('\n').map((s) => s.trim()).filter(Boolean),
        notes: form.notes,
      });
      setCreateOpen(false);
      setForm((f) => ({ ...f, equipment_id: '', title: '', checklistText: '', notes: '' }));
      load();
    } finally {
      setSaving(false);
    }
  };

  const openExec = (s: PmSchedule) => {
    setExecSchedule(s);
    setExecInlineParts([]);
    setExecForm({
      done_date: new Date().toISOString().slice(0, 10),
      actions_taken: s.checklist.length > 0 ? `Checklist dilaksanakan:\n- ${s.checklist.join('\n- ')}` : 'Pemeliharaan berkala dilaksanakan sesuai SOP.',
      measurements: '',
      condition_after: 'NORMAL',
      technician_name: user?.full_name || s.assigned_to || '',
      supervisor_name: '',
      downtime_minutes: '0',
      notes: '',
    });
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!execSchedule) return;
    setSaving(true);
    try {
      await api.post(`/schedules/${execSchedule.id}/complete`, {
        ...execForm,
        downtime_minutes: Number(execForm.downtime_minutes) || 0,
        part_replacements: serializePartDrafts(execInlineParts),
      });
      setExecSchedule(null);
      setExecInlineParts([]);
      load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            Jadwal Pemeliharaan Berkala (Preventive Maintenance)
          </h1>
          <p className="text-xs text-slate-500">
            Tampilan tabel ringkas ber-halaman untuk memantau ratusan hingga ribuan jadwal PM secara cepat.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100"
            >
              <Upload className="h-3.5 w-3.5 text-sky-700" /> Import Excel
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#134074]"
            >
              <Plus className="h-3.5 w-3.5" /> Buat Jadwal PM
            </button>
          </div>
        )}
      </div>

      {/* Proactive Part Durability Banner */}
      {durabilityAlerts.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
              <Gauge className="h-4 w-4 text-amber-700" />
              Part Mendekati Batas Usia Pakai (Rawat/Ganti Preventif Sebelum Rusak)
            </div>
            <Link to="/parts" className="text-xs font-bold text-sky-700 hover:underline">
              Lihat Semua di Tracker Durability →
            </Link>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
            {durabilityAlerts.map((pa) => (
              <Link
                key={pa.id}
                to={`/equipment/${pa.equipment_id}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs ring-1 ring-amber-200 hover:bg-amber-50/40"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-800">
                    {pa.equipment_code} • {pa.part_name} {pa.part_brand ? `(${pa.part_brand})` : ''}
                  </p>
                  <p className="truncate text-[10px] text-slate-500">
                    Usia rata-rata: {formatLifeDays(pa.expected_life_days)} • Target: {formatDate(pa.next_service_due)}
                  </p>
                </div>
                <span className="shrink-0 rounded bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-800">
                  {pa.durability_status === 'EXPIRED' ? `Lewat ${Math.abs(pa.days_remaining || 0)}h` : `Sisa ${pa.days_remaining}h`}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-white p-3 shadow-xs">
        <div className="flex flex-wrap gap-1">
          {[
            { id: 'ALL', label: `Semua (${counts.all})` },
            { id: 'OVERDUE', label: `Terlambat (${counts.overdue})` },
            { id: 'DUE_SOON', label: `≤ 7 Hari (${counts.due_soon})` },
            { id: 'ON_TRACK', label: `Aman (${counts.on_track})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setStatusFilter(f.id);
                setPage(1);
              }}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                statusFilter === f.id ? 'bg-[#0B2545] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari alat, judul PM, PIC..."
              className="w-52 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Compact Schedules Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-3 py-2.5">Jatuh Tempo</th>
                <th className="px-3 py-2.5">Peralatan</th>
                <th className="px-3 py-2.5">Jadwal &amp; Checklist</th>
                <th className="px-3 py-2.5">Frekuensi</th>
                <th className="px-3 py-2.5">Terakhir / PIC</th>
                <th className="px-3 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">Memuat jadwal PM...</td>
                </tr>
              ) : schedules.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">Tidak ada jadwal sesuai filter.</td>
                </tr>
              ) : (
                schedules.map((s) => {
                  const isOverdue = s.due_status === 'OVERDUE';
                  const isSoon = s.due_status === 'DUE_SOON';
                  return (
                    <tr
                      key={s.id}
                      className={isOverdue ? 'bg-rose-50/35 hover:bg-rose-50/60' : isSoon ? 'bg-amber-50/30 hover:bg-amber-50/50' : 'hover:bg-slate-50'}
                    >
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                            isOverdue
                              ? 'bg-rose-100 text-rose-700'
                              : isSoon
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {isOverdue ? <AlertTriangle className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                          {formatDate(s.next_due_date)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {showBranchBadge && s.branch_code && (
                            <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                              {s.branch_code}
                            </span>
                          )}
                          {s.equipment_category && <CategoryBadge category={s.equipment_category} />}
                          <Link
                            to={`/equipment/${s.equipment_id}`}
                            className="font-mono text-xs font-bold text-[#0B2545] hover:text-sky-600 hover:underline"
                          >
                            {s.equipment_code}
                          </Link>
                        </div>
                        <p className="max-w-[180px] truncate text-[10px] text-slate-500">{s.equipment_location}</p>
                      </td>
                      <td className="max-w-[300px] px-3 py-2.5">
                        <p className="truncate text-xs font-bold text-slate-900" title={s.title}>
                          {s.title}
                        </p>
                        {s.checklist.length > 0 && (
                          <p className="truncate text-[10px] text-slate-500">
                            {s.checklist.length} checklist: {s.checklist[0]}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          {FREQ_LABELS[s.frequency_type] || `${s.interval_days} Hari`}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-[10px] text-slate-600">
                        <p className="font-mono">{formatDate(s.last_done_date)}</p>
                        <p className="truncate text-slate-500">{s.assigned_to || '—'}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openExec(s)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                            >
                              <Play className="h-3 w-3" /> Kerjakan
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!confirm('Hapus jadwal PM ini?')) return;
                                await api.delete(`/schedules/${s.id}`);
                                load();
                              }}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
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
          label="jadwal PM"
        />
      </div>

      {/* Create Schedule Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Buat Jadwal Pemeliharaan Berkala (PM)"
        subtitle="Cari alat dengan cepat dan atur interval pengingat otomatis."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Cari &amp; Pilih Peralatan *</label>
              <EquipmentPicker
                required
                value={form.equipment_id}
                onChange={(val) => setForm({ ...form, equipment_id: val })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Judul Jadwal *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Contoh: Pemeliharaan Bulanan VHF TX/RX"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Frekuensi *</label>
              <select
                value={form.frequency_type}
                onChange={(e) => setForm({ ...form, frequency_type: e.target.value as FrequencyType })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="DAILY">Harian (1 Hari)</option>
                <option value="WEEKLY">Mingguan (7 Hari)</option>
                <option value="MONTHLY">Bulanan (30 Hari)</option>
                <option value="QUARTERLY">Triwulanan (90 Hari)</option>
                <option value="SEMIANNUAL">Semesteran (180 Hari)</option>
                <option value="ANNUAL">Tahunan (365 Hari)</option>
                <option value="CUSTOM">Kustom (Hari)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jatuh Tempo Berikutnya *</label>
              <input
                required
                type="date"
                value={form.next_due_date}
                onChange={(e) => setForm({ ...form, next_due_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            {form.frequency_type === 'CUSTOM' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Interval (Hari) *</label>
                <input
                  type="number"
                  min="1"
                  value={form.interval_days}
                  onChange={(e) => setForm({ ...form, interval_days: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
            )}
            <div className={form.frequency_type === 'CUSTOM' ? '' : 'sm:col-span-2'}>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Teknisi Penanggung Jawab (PIC)</label>
              <input
                value={form.assigned_to}
                onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Checklist Pekerjaan (1 baris per item)</label>
              <textarea
                rows={4}
                value={form.checklistText}
                onChange={(e) => setForm({ ...form, checklistText: e.target.value })}
                placeholder={'Ukur TX Output Power\nCek VSWR Antena\nBersihkan Filter Udara'}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">
              Simpan Jadwal PM
            </button>
          </div>
        </form>
      </Modal>

      {/* Execute PM Modal */}
      <Modal
        open={Boolean(execSchedule)}
        onClose={() => setExecSchedule(null)}
        title={`Eksekusi PM — ${execSchedule?.equipment_code}`}
        subtitle={`${execSchedule?.title} (Otomatis mencatat log pemeliharaan & menggeser jadwal berikutnya)`}
        size="xl"
      >
        <form onSubmit={handleComplete} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Pelaksanaan *</label>
              <input
                required
                type="date"
                value={execForm.done_date}
                onChange={(e) => setExecForm({ ...execForm, done_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kondisi Alat Setelah PM</label>
              <select
                value={execForm.condition_after}
                onChange={(e) => setExecForm({ ...execForm, condition_after: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="NORMAL">Normal / Serviceable</option>
                <option value="DEGRADED">Degraded / Terbatas</option>
                <option value="MAINTENANCE">Perlu Tindak Lanjut</option>
                <option value="FAULT">Gangguan / U/S</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Hasil Pelaksanaan / Checklist *</label>
              <textarea
                required
                rows={4}
                value={execForm.actions_taken}
                onChange={(e) => setExecForm({ ...execForm, actions_taken: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Parameter Pengukuran</label>
              <input
                value={execForm.measurements}
                onChange={(e) => setExecForm({ ...execForm, measurements: e.target.value })}
                placeholder="TX Power, VSWR, Tegangan, Suhu, dll."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Teknisi Pelaksana *</label>
              <input
                required
                value={execForm.technician_name}
                onChange={(e) => setExecForm({ ...execForm, technician_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Pemeriksa / Supervisor</label>
              <input
                value={execForm.supervisor_name}
                onChange={(e) => setExecForm({ ...execForm, supervisor_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <MultiPartReplacementInput
            items={execInlineParts}
            onChange={setExecInlineParts}
            spareParts={spareParts}
            defaultReason="PREVENTIVE"
          />

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setExecSchedule(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700">
              <CalendarClock className="h-4 w-4" />
              {saving ? 'Menyimpan...' : 'Selesaikan PM & Perbarui Jadwal'}
            </button>
          </div>
        </form>
      </Modal>

      <ImportExcelModal open={importOpen} entity="pm_schedules" onClose={() => setImportOpen(false)} onImported={() => load()} />
    </div>
  );
}

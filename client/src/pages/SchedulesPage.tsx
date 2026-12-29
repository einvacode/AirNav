import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CheckCircle2, Gauge, Play, Plus, AlertTriangle, Clock, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Equipment, FrequencyType, PartReplacement, PmSchedule } from '../types';
import { CategoryBadge } from '../components/Badges';
import { formatDate, formatLifeDays, FREQ_LABELS } from '../lib/constants';
import { Modal } from '../components/Modal';

export function SchedulesPage() {
  const { canEdit, isAdmin, user } = useAuth();
  const [schedules, setSchedules] = useState<PmSchedule[]>([]);
  const [durabilityAlerts, setDurabilityAlerts] = useState<PartReplacement[]>([]);
  const [equipmentList, setEquipmentList] = useState<Equipment[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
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

  const load = () => {
    setLoading(true);
    const qs = statusFilter !== 'ALL' ? `?status=${statusFilter}` : '';
    api
      .get<PmSchedule[]>(`/schedules${qs}`)
      .then(setSchedules)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [statusFilter]);

  useEffect(() => {
    api.get<Equipment[]>('/equipment').then(setEquipmentList).catch(() => {});
    api.get<PartReplacement[]>('/parts/durability/reminders?status=ALERT').then(setDurabilityAlerts).catch(() => {});
  }, []);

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
      setForm((f) => ({ ...f, title: '', checklistText: '', notes: '' }));
      load();
    } finally {
      setSaving(false);
    }
  };

  const openExec = (s: PmSchedule) => {
    setExecSchedule(s);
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
      });
      setExecSchedule(null);
      load();
    } finally {
      setSaving(false);
    }
  };

  const overdueCount = schedules.filter((s) => s.due_status === 'OVERDUE').length;
  const dueSoonCount = schedules.filter((s) => s.due_status === 'DUE_SOON').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Jadwal Pemeliharaan Berkala (Preventive Maintenance)
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Pengingat otomatis jadwal Harian, Mingguan, Bulanan, Triwulanan, hingga Tahunan beserta checklist pekerjaan.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#134074]"
          >
            <Plus className="h-4 w-4" /> Buat Jadwal PM
          </button>
        )}
      </div>

      {/* Proactive Part Durability Banner */}
      {durabilityAlerts.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/70 p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
              <Gauge className="h-4 w-4 text-amber-700" />
              {durabilityAlerts.length} Part Terpasang Mendekati Batas Usia Pakai (Rawat/Ganti Preventif Sebelum Rusak)
            </div>
            <Link to="/parts" className="text-xs font-bold text-sky-700 hover:underline">
              Kelola di Tracker Durability →
            </Link>
          </div>
          <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2">
            {durabilityAlerts.slice(0, 4).map((pa) => (
              <Link
                key={pa.id}
                to={`/equipment/${pa.equipment_id}`}
                className="flex items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 text-xs ring-1 ring-amber-200 hover:bg-amber-50/40"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-800">
                    {pa.equipment_code} • {pa.part_name} {pa.part_brand ? `(${pa.part_brand})` : ''}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    Usia rata-rata: {formatLifeDays(pa.expected_life_days)} • Target: {formatDate(pa.next_service_due)}
                  </p>
                </div>
                <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-800">
                  {pa.durability_status === 'EXPIRED' ? `Lewat ${Math.abs(pa.days_remaining || 0)}h` : `Sisa ${pa.days_remaining}h`}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-xs">
        {[
          { id: 'ALL', label: `Semua Jadwal (${schedules.length})` },
          { id: 'OVERDUE', label: `Terlambat (${overdueCount})` },
          { id: 'DUE_SOON', label: `Jatuh Tempo ≤ 7 Hari (${dueSoonCount})` },
          { id: 'ON_TRACK', label: 'Terjadwal Aman' },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setStatusFilter(f.id)}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              statusFilter === f.id ? 'bg-[#0B2545] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Schedule Cards */}
      {loading ? (
        <div className="rounded-2xl bg-white p-10 text-center text-xs text-slate-500">Memuat jadwal PM...</div>
      ) : schedules.length === 0 ? (
        <div className="rounded-2xl bg-white p-10 text-center text-xs text-slate-500">Tidak ada jadwal sesuai filter.</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {schedules.map((s) => {
            const isOverdue = s.due_status === 'OVERDUE';
            const isSoon = s.due_status === 'DUE_SOON';
            return (
              <div
                key={s.id}
                className={`rounded-2xl border bg-white p-5 shadow-xs ${
                  isOverdue ? 'border-rose-300 ring-1 ring-rose-100' : isSoon ? 'border-amber-300 ring-1 ring-amber-100' : 'border-slate-200/80'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {s.equipment_category && <CategoryBadge category={s.equipment_category} />}
                      <Link
                        to={`/equipment/${s.equipment_id}`}
                        className="font-mono text-xs font-bold text-[#0B2545] hover:text-sky-600 hover:underline"
                      >
                        {s.equipment_code}
                      </Link>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        {FREQ_LABELS[s.frequency_type] || `${s.interval_days} Hari`}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-bold text-slate-900">{s.title}</h3>
                    <p className="text-[11px] text-slate-500">{s.equipment_name} • {s.equipment_location}</p>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold ${
                      isOverdue
                        ? 'bg-rose-100 text-rose-700'
                        : isSoon
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {isOverdue ? <AlertTriangle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                    {formatDate(s.next_due_date)}
                  </span>
                </div>

                {s.checklist.length > 0 && (
                  <div className="mt-3 rounded-xl bg-slate-50 p-3">
                    <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Checklist Pekerjaan
                    </p>
                    <ul className="space-y-1 text-xs text-slate-700">
                      {s.checklist.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="text-[11px] text-slate-500">
                    <span>Terakhir: <strong>{formatDate(s.last_done_date)}</strong></span>
                    <span className="mx-1.5">•</span>
                    <span>PIC: <strong>{s.assigned_to || '-'}</strong></span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openExec(s)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <Play className="h-3.5 w-3.5" /> Kerjakan &amp; Catat Log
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
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Schedule Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Buat Jadwal Pemeliharaan Berkala (PM)"
        subtitle="Sistem akan mengingatkan otomatis ketika mendekati atau melewati jatuh tempo."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Peralatan *</label>
              <select
                required
                value={form.equipment_id}
                onChange={(e) => setForm({ ...form, equipment_id: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">— Pilih Peralatan —</option>
                {equipmentList.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    [{eq.code}] {eq.name}
                  </option>
                ))}
              </select>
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
            {form.frequency_type === 'CUSTOM' ? (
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
            ) : (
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
            )}
            {form.frequency_type === 'CUSTOM' && (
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
            )}
            <div className="sm:col-span-2">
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
    </div>
  );
}

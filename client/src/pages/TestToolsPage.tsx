import React, { useEffect, useState } from 'react';
import {
  Gauge,
  Plus,
  Upload,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Award,
  Edit2,
  Trash2,
  CalendarClock,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { TestEquipment, ToolCategory } from '../types';
import { formatDate } from '../lib/constants';
import { Modal } from '../components/Modal';
import { ImportExcelModal } from '../components/ImportExcelModal';

interface ToolsResponse {
  items: TestEquipment[];
  summary: {
    total: number;
    valid: number;
    due_soon: number;
    expired: number;
    unavailable: number;
  };
}

const TOOL_CAT_LABELS: Record<ToolCategory, string> = {
  RF: 'RF & Navigasi',
  POWER: 'Listrik & Power',
  OPTICAL: 'Fiber Optik',
  AUDIO: 'Audio / VCCS',
  GENERAL: 'Elektronika Umum',
};

export function TestToolsPage() {
  const { canEdit, isAdmin, isHq, activeBranchId } = useAuth();
  const showBranchBadge = isHq && activeBranchId === 'ALL';

  const [items, setItems] = useState<TestEquipment[]>([]);
  const [summary, setSummary] = useState<ToolsResponse['summary']>({
    total: 0,
    valid: 0,
    due_soon: 0,
    expired: 0,
    unavailable: 0,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [calFilter, setCalFilter] = useState('ALL');

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Create / Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<TestEquipment | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    tool_code: '',
    name: '',
    category: 'RF' as ToolCategory,
    brand: '',
    model: '',
    serial_number: '',
    location: '',
    calibration_lab: 'Balai Kalibrasi Fasilitas Penerbangan / KAN',
    cert_number: '',
    last_cal_date: new Date().toISOString().slice(0, 10),
    next_cal_due: '',
    status: 'ACTIVE' as TestEquipment['status'],
    notes: '',
  });

  // Quick Re-Calibrate Modal
  const [calTarget, setCalTarget] = useState<TestEquipment | null>(null);
  const [calForm, setCalForm] = useState({
    cert_number: '',
    calibration_lab: '',
    last_cal_date: new Date().toISOString().slice(0, 10),
    next_cal_due: '',
    notes: '',
  });

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (search.trim()) qs.set('search', search.trim());
    if (category !== 'ALL') qs.set('category', category);
    if (calFilter !== 'ALL') qs.set('cal_status', calFilter);
    api
      .get<ToolsResponse>(`/tools?${qs.toString()}`)
      .then((res) => {
        setItems(res.items);
        setSummary(res.summary);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [search, category, calFilter]);

  const openCreate = () => {
    setEditing(null);
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    setForm({
      tool_code: '',
      name: '',
      category: 'RF',
      brand: '',
      model: '',
      serial_number: '',
      location: '',
      calibration_lab: 'KAN / Balai Kalibrasi Fasilitas Penerbangan',
      cert_number: '',
      last_cal_date: new Date().toISOString().slice(0, 10),
      next_cal_due: nextYear.toISOString().slice(0, 10),
      status: 'ACTIVE',
      notes: '',
    });
    setFormOpen(true);
  };

  const openEdit = (t: TestEquipment) => {
    setEditing(t);
    setForm({
      tool_code: t.tool_code,
      name: t.name,
      category: t.category,
      brand: t.brand || '',
      model: t.model || '',
      serial_number: t.serial_number || '',
      location: t.location || '',
      calibration_lab: t.calibration_lab || '',
      cert_number: t.cert_number || '',
      last_cal_date: t.last_cal_date || '',
      next_cal_due: t.next_cal_due || '',
      status: t.status,
      notes: t.notes || '',
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      if (editing) {
        await api.put(`/tools/${editing.id}`, form);
        setMsg(`Alat ukur ${form.tool_code} berhasil diperbarui.`);
      } else {
        await api.post('/tools', form);
        setMsg(`Alat ukur ${form.tool_code} berhasil didaftarkan.`);
      }
      setFormOpen(false);
      load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const openCalModal = (t: TestEquipment) => {
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    setCalTarget(t);
    setCalForm({
      cert_number: '',
      calibration_lab: t.calibration_lab || 'KAN / Balai Kalibrasi Fasilitas Penerbangan',
      last_cal_date: new Date().toISOString().slice(0, 10),
      next_cal_due: nextYear.toISOString().slice(0, 10),
      notes: t.notes || '',
    });
  };

  const handleCalibrate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calTarget) return;
    setSaving(true);
    setErr('');
    try {
      const res = await api.post<{ message: string }>(`/tools/${calTarget.id}/calibrate`, calForm);
      setMsg(res.message);
      setCalTarget(null);
      load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (t: TestEquipment) => {
    if (!confirm(`Hapus alat ukur ${t.tool_code} — ${t.name}?`)) return;
    try {
      await api.delete(`/tools/${t.id}`);
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              Alat Ukur &amp; Kalibrasi (AMO Traceability)
            </h1>
            <span className="rounded-full bg-sky-100 px-2.5 py-0.5 font-mono text-xs font-bold text-sky-800">
              {summary.total} Unit
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Alat ukur yang <strong>EXPIRED kalibrasi</strong> otomatis diblokir agar tidak dapat dipilih pada Work Order pemeliharaan.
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
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
            >
              <Plus className="h-4 w-4" /> Tambah Alat Ukur
            </button>
          </div>
        )}
      </div>

      {msg && (
        <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="underline">Tutup</button>
        </div>
      )}
      {err && (
        <div className="flex items-center justify-between rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800 ring-1 ring-rose-200">
          <span>{err}</span>
          <button type="button" onClick={() => setErr('')} className="underline">Tutup</button>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { key: 'ALL', label: 'Total Alat Ukur', val: summary.total, tone: 'text-[#0B2545] border-slate-200', icon: Gauge },
          { key: 'VALID', label: 'Kalibrasi Valid', val: summary.valid, tone: 'text-emerald-700 border-emerald-200', icon: CheckCircle2 },
          { key: 'DUE_SOON', label: 'H-30 Jatuh Tempo', val: summary.due_soon, tone: 'text-amber-700 border-amber-200', icon: CalendarClock },
          { key: 'EXPIRED', label: 'Expired / Dilarang Pakai', val: summary.expired, tone: 'text-rose-700 border-rose-200', icon: XCircle },
        ].map((k) => {
          const Icon = k.icon;
          const active = calFilter === k.key;
          return (
            <button
              key={k.key}
              type="button"
              onClick={() => setCalFilter(k.key)}
              className={`rounded-xl border bg-white p-4 text-left shadow-xs transition ${k.tone} ${
                active ? 'ring-2 ring-[#0B2545]' : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase text-slate-500">{k.label}</span>
                <Icon className="h-4 w-4" />
              </div>
              <p className="mt-1 font-mono text-2xl font-extrabold">{k.val}</p>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-3 shadow-xs">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode alat ukur, nama, merk, S/N, nomor sertifikat..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Semua Kategori</option>
          {Object.entries(TOOL_CAT_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2.5">Kode &amp; Alat Ukur</th>
                <th className="px-4 py-2.5">Merk / Model / S/N</th>
                <th className="px-4 py-2.5">Sertifikat &amp; Lab Kalibrasi</th>
                <th className="px-4 py-2.5">Status Kalibrasi</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">Memuat daftar alat ukur...</td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">Belum ada alat ukur sesuai filter.</td>
                </tr>
              ) : (
                items.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {showBranchBadge && t.branch_code && (
                          <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                            {t.branch_code}
                          </span>
                        )}
                        <span className="font-mono font-extrabold text-[#0B2545]">{t.tool_code}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {TOOL_CAT_LABELS[t.category] || t.category}
                        </span>
                      </div>
                      <p className="mt-0.5 font-bold text-slate-900">{t.name}</p>
                      {t.location && <p className="text-[11px] text-slate-500">{t.location}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{t.brand || '—'} {t.model || ''}</p>
                      <p className="font-mono text-[11px] text-slate-500">S/N: {t.serial_number || '—'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-sky-800">{t.cert_number || 'Belum ada sertifikat'}</p>
                      <p className="text-[11px] text-slate-500">{t.calibration_lab || '—'}</p>
                      {t.last_cal_date && (
                        <p className="text-[10px] text-slate-400">Terakhir: {formatDate(t.last_cal_date)}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {t.cal_status === 'VALID' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                          <CheckCircle2 className="h-3 w-3" /> Valid s/d {formatDate(t.next_cal_due)}
                          {t.cal_days_remaining !== null ? ` (${t.cal_days_remaining} hr)` : ''}
                        </span>
                      )}
                      {t.cal_status === 'DUE_SOON' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-300">
                          <AlertTriangle className="h-3 w-3" /> H-{t.cal_days_remaining} ({formatDate(t.next_cal_due)})
                        </span>
                      )}
                      {t.cal_status === 'EXPIRED' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-700 ring-1 ring-rose-300">
                          <XCircle className="h-3 w-3" /> EXPIRED ({formatDate(t.next_cal_due)}) — DILARANG PAKAI
                        </span>
                      )}
                      {(t.cal_status === 'IN_CALIBRATION' || t.cal_status === 'OUT_OF_SERVICE') && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                          {t.cal_status}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openCalModal(t)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                              title="Catat Sertifikat Kalibrasi Baru"
                            >
                              <Award className="h-3 w-3" /> Kalibrasi
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(t)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                              title="Edit Alat Ukur"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDelete(t)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Hapus"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Test Equipment Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Alat Ukur: ${editing.tool_code}` : 'Daftarkan Alat Ukur / Kalibrasi Baru'}
        subtitle="Pastikan S/N dan tanggal masa berlaku sertifikat kalibrasi sesuai dokumen lab KAN / BKFP."
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kode Alat Ukur *</label>
              <input
                required
                value={form.tool_code}
                onChange={(e) => setForm({ ...form, tool_code: e.target.value })}
                placeholder="CAL-WIII-005"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Alat Ukur *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Contoh: Spectrum Analyzer Handheld 9kHz-8GHz"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kategori</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as ToolCategory })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                {Object.entries(TOOL_CAT_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Merk</label>
              <input
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                placeholder="Rohde & Schwarz / Fluke"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Model / Tipe</label>
              <input
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Serial Number *</label>
              <input
                required
                value={form.serial_number}
                onChange={(e) => setForm({ ...form, serial_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Lokasi Penyimpanan</label>
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Lab CNS / Workshop"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status Operasional</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as any })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="ACTIVE">ACTIVE (Siap Pakai)</option>
                <option value="IN_CALIBRATION">IN_CALIBRATION (Sedang Dikalibrasi)</option>
                <option value="OUT_OF_SERVICE">OUT_OF_SERVICE (Rusak / Tidak Aktif)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">No. Sertifikat Kalibrasi</label>
              <input
                value={form.cert_number}
                onChange={(e) => setForm({ ...form, cert_number: e.target.value })}
                placeholder="CERT-KAN-2026-XXXX"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Lembaga / Lab Kalibrasi</label>
              <input
                value={form.calibration_lab}
                onChange={(e) => setForm({ ...form, calibration_lab: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Kalibrasi Terakhir</label>
              <input
                type="date"
                value={form.last_cal_date}
                onChange={(e) => setForm({ ...form, last_cal_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Berlaku s/d (Next Cal Due) *</label>
              <input
                required
                type="date"
                value={form.next_cal_due}
                onChange={(e) => setForm({ ...form, next_cal_due: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan</label>
              <input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={() => setFormOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">
              {saving ? 'Menyimpan...' : 'Simpan Alat Ukur'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Re-Calibrate Modal */}
      <Modal
        open={Boolean(calTarget)}
        onClose={() => setCalTarget(null)}
        title={`Perbarui Kalibrasi: ${calTarget?.tool_code || ''}`}
        subtitle={calTarget?.name}
        size="md"
      >
        <form onSubmit={handleCalibrate} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">No. Sertifikat Kalibrasi Baru *</label>
            <input
              required
              value={calForm.cert_number}
              onChange={(e) => setCalForm({ ...calForm, cert_number: e.target.value })}
              placeholder="CERT-KAN-2026-XXXX"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Laboratorium Kalibrasi</label>
            <input
              value={calForm.calibration_lab}
              onChange={(e) => setCalForm({ ...calForm, calibration_lab: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Kalibrasi *</label>
              <input
                required
                type="date"
                value={calForm.last_cal_date}
                onChange={(e) => setCalForm({ ...calForm, last_cal_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Berlaku s/d *</label>
              <input
                required
                type="date"
                value={calForm.next_cal_due}
                onChange={(e) => setCalForm({ ...calForm, next_cal_due: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan Hasil Kalibrasi</label>
            <input
              value={calForm.notes}
              onChange={(e) => setCalForm({ ...calForm, notes: e.target.value })}
              placeholder="Lulus kalibrasi tahunan sesuai standar KAN"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCalTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700">
              {saving ? 'Menyimpan...' : 'Simpan Sertifikat Kalibrasi'}
            </button>
          </div>
        </form>
      </Modal>

      <ImportExcelModal open={importOpen} entity="test_equipment" onClose={() => setImportOpen(false)} onImported={() => load()} />
    </div>
  );
}

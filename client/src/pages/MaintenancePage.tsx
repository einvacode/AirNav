import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, FileText, FileSpreadsheet, Trash2, Cpu } from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Equipment, MaintenanceLog, SparePart } from '../types';
import { CategoryBadge, MaintTypeBadge, StatusBadge } from '../components/Badges';
import { formatCurrency, formatDateTime } from '../lib/constants';
import { exportMaintenanceReportPdf } from '../lib/pdfExport';
import { Modal } from '../components/Modal';

export function MaintenancePage() {
  const { canEdit, isAdmin, user, settings } = useAuth();
  const [logs, setLogs] = useState<MaintenanceLog[]>([]);
  const [equipmentList, setEquipmentList] = useState<Equipment[]>([]);
  const [spareParts, setSpareParts] = useState<SparePart[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [type, setType] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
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
    includePart: false,
    part_spare_id: '',
    part_name: '',
    part_number: '',
    part_qty: '1',
    part_old_sn: '',
    part_new_sn: '',
    part_reason: 'RUSAK',
  });

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (search.trim()) qs.set('search', search.trim());
    if (type !== 'ALL') qs.set('type', type);
    if (category !== 'ALL') qs.set('category', category);
    if (dateFrom) qs.set('date_from', dateFrom);
    if (dateTo) qs.set('date_to', dateTo);
    api
      .get<MaintenanceLog[]>(`/maintenance?${qs.toString()}`)
      .then(setLogs)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [type, category, dateFrom, dateTo]);

  useEffect(() => {
    api.get<Equipment[]>('/equipment').then(setEquipmentList).catch(() => {});
    api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
  }, []);

  useEffect(() => {
    if (user?.full_name) {
      setForm((f) => ({ ...f, technician_name: f.technician_name || user.full_name }));
    }
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const partReplacements =
        form.includePart && (form.part_name || form.part_spare_id)
          ? [
              {
                spare_part_id: form.part_spare_id ? Number(form.part_spare_id) : null,
                part_name: form.part_name,
                part_number: form.part_number,
                quantity: Number(form.part_qty) || 1,
                old_serial_number: form.part_old_sn,
                new_serial_number: form.part_new_sn,
                reason: form.part_reason,
              },
            ]
          : [];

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
        part_replacements: partReplacements,
      });

      setModalOpen(false);
      setForm((f) => ({
        ...f,
        title: '',
        work_order_no: '',
        symptoms: '',
        root_cause: '',
        actions_taken: '',
        measurements: '',
        notes: '',
        includePart: false,
        part_spare_id: '',
        part_name: '',
        part_number: '',
        part_old_sn: '',
        part_new_sn: '',
      }));
      load();
      api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Riwayat Pemeliharaan (E-Logbook)
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Seluruh catatan pemeliharaan berkala (PM), perbaikan gangguan (CM), kalibrasi, dan inspeksi peralatan.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              exportMaintenanceReportPdf(
                logs,
                `Periode: ${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'} • Kategori: ${category}`,
                settings
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-4 w-4 text-rose-600" /> Export PDF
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Export Excel
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
            >
              <Plus className="h-4 w-4" /> Catat Pemeliharaan
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              load();
            }}
            className="flex flex-1 min-w-[220px] items-center gap-1.5"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari No. WO, alat, pekerjaan, teknisi..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
              />
            </div>
            <button type="submit" className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold text-white">
              Cari
            </button>
          </form>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium"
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
            onChange={(e) => setType(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium"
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
            onChange={(e) => setDateFrom(e.target.value)}
            title="Dari Tanggal"
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
          />
          <span className="text-xs text-slate-400">s/d</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            title="Sampai Tanggal"
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
          />
        </div>
      </div>

      {/* Logs List */}
      <div className="space-y-3">
        {loading ? (
          <div className="rounded-2xl bg-white p-10 text-center text-xs text-slate-500">Memuat riwayat pemeliharaan...</div>
        ) : logs.length === 0 ? (
          <div className="rounded-2xl bg-white p-10 text-center text-xs text-slate-500">Belum ada catatan pemeliharaan sesuai filter.</div>
        ) : (
          logs.map((m) => (
            <div key={m.id} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {m.equipment_category && <CategoryBadge category={m.equipment_category} />}
                    <Link
                      to={`/equipment/${m.equipment_id}`}
                      className="font-mono text-xs font-bold text-[#0B2545] hover:text-sky-600 hover:underline"
                    >
                      {m.equipment_code} — {m.equipment_name}
                    </Link>
                    <MaintTypeBadge type={m.type} />
                    <StatusBadge status={m.condition_after} />
                    {(m.parts_replaced_count || 0) > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        <Cpu className="h-3 w-3" /> {m.parts_replaced_count} Part Diganti
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2 text-sm font-bold text-slate-900">{m.title}</h3>
                </div>

                <div className="flex items-start gap-3">
                  <div className="text-right font-mono text-xs">
                    <p className="font-bold text-slate-700">{m.work_order_no || '-'}</p>
                    <p className="text-[11px] text-slate-500">{formatDateTime(m.start_date)}</p>
                    {m.downtime_minutes > 0 && (
                      <p className="text-[11px] font-semibold text-rose-600">Downtime: {m.downtime_minutes} mnt</p>
                    )}
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleDelete(m.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-slate-700 md:grid-cols-2">
                {m.symptoms && (
                  <p>
                    <span className="font-bold text-slate-500">Temuan/Gejala:</span> {m.symptoms}
                  </p>
                )}
                {m.root_cause && m.root_cause !== '-' && (
                  <p>
                    <span className="font-bold text-slate-500">Root Cause:</span> {m.root_cause}
                  </p>
                )}
                <p className="md:col-span-2">
                  <span className="font-bold text-slate-500">Tindakan:</span> {m.actions_taken}
                </p>
                {m.measurements && (
                  <div className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-700 md:col-span-2">
                    <strong className="text-sky-800">Parameter Ukur:</strong> {m.measurements}
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                <span>
                  Teknisi: <strong className="text-slate-700">{m.technician_name}</strong>
                  {m.supervisor_name ? ` • Pemeriksa: ${m.supervisor_name}` : ''}
                </span>
                {m.cost > 0 && <span className="font-mono font-bold text-slate-700">{formatCurrency(m.cost)}</span>}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create Maintenance Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Catat Log Pemeliharaan Baru"
        subtitle="Otomatis memperbarui status peralatan dan dapat sekaligus mencatat pergantian spare part."
        size="xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
                    [{eq.code}] {eq.name} ({eq.location})
                  </option>
                ))}
              </select>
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

          {/* Optional inline part replacement */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-indigo-900">
              <input
                type="checkbox"
                checked={form.includePart}
                onChange={(e) => setForm({ ...form, includePart: e.target.checked })}
              />
              Sekaligus catat pergantian suku cadang / modul pada pemeliharaan ini
            </label>

            {form.includePart && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-3">
                  <select
                    value={form.part_spare_id}
                    onChange={(e) => {
                      const sid = e.target.value;
                      const sp = spareParts.find((x) => String(x.id) === sid);
                      setForm((f) => ({
                        ...f,
                        part_spare_id: sid,
                        part_name: sp ? sp.name : f.part_name,
                        part_number: sp ? sp.part_number : f.part_number,
                      }));
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">— Pilih dari Stok Gudang (otomatis potong stok) atau isi manual —</option>
                    {spareParts.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        [{sp.part_code}] {sp.name} — Stok: {sp.stock_qty} {sp.unit}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  placeholder="Nama Part *"
                  value={form.part_name}
                  onChange={(e) => setForm({ ...form, part_name: e.target.value })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                />
                <input
                  placeholder="Part Number (P/N)"
                  value={form.part_number}
                  onChange={(e) => setForm({ ...form, part_number: e.target.value })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
                />
                <input
                  type="number"
                  min="1"
                  placeholder="Qty"
                  value={form.part_qty}
                  onChange={(e) => setForm({ ...form, part_qty: e.target.value })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
                />
                <input
                  placeholder="S/N Part Lama"
                  value={form.part_old_sn}
                  onChange={(e) => setForm({ ...form, part_old_sn: e.target.value })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
                />
                <input
                  placeholder="S/N Part Baru"
                  value={form.part_new_sn}
                  onChange={(e) => setForm({ ...form, part_new_sn: e.target.value })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
                />
                <select
                  value={form.part_reason}
                  onChange={(e) => setForm({ ...form, part_reason: e.target.value })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <option value="RUSAK">Alasan: Rusak</option>
                  <option value="UMUR_PAKAI">Umur Pakai</option>
                  <option value="PREVENTIVE">Preventive</option>
                  <option value="UPGRADE">Upgrade</option>
                </select>
              </div>
            )}
          </div>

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

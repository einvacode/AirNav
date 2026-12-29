import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Package,
  Cpu,
  AlertTriangle,
  ArrowUpDown,
  Gauge,
  History,
  FileText,
  FileSpreadsheet,
  Edit2,
  Trash2,
} from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Equipment, PartDisposition, PartReason, PartReplacement, SparePart } from '../types';
import { CategoryBadge } from '../components/Badges';
import {
  DISPOSITION_LABELS,
  DURABILITY_PRESETS,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatLifeDays,
  REASON_LABELS,
} from '../lib/constants';
import { exportPartsReportPdf } from '../lib/pdfExport';
import { Modal } from '../components/Modal';

export function PartsPage() {
  const { canEdit, isAdmin, user, settings } = useAuth();
  const [tab, setTab] = useState<'durability' | 'replacements' | 'inventory'>('durability');
  const [durabilityList, setDurabilityList] = useState<PartReplacement[]>([]);
  const [durabilityFilter, setDurabilityFilter] = useState<'ALL' | 'ALERT' | 'HEALTHY'>('ALL');
  const [replacements, setReplacements] = useState<PartReplacement[]>([]);
  const [inventory, setInventory] = useState<SparePart[]>([]);
  const [equipmentList, setEquipmentList] = useState<Equipment[]>([]);
  const [lowOnly, setLowOnly] = useState(false);

  // Modals
  const [repModal, setRepModal] = useState(false);
  const [spModal, setSpModal] = useState(false);
  const [editingSp, setEditingSp] = useState<SparePart | null>(null);
  const [stockModal, setStockModal] = useState<SparePart | null>(null);
  const [historyModal, setHistoryModal] = useState<{ part: SparePart; rows: any[] } | null>(null);

  const [repForm, setRepForm] = useState({
    equipment_id: '',
    spare_part_id: '',
    supersedes_replacement_id: '',
    replacement_date: new Date().toISOString().slice(0, 10),
    part_name: '',
    part_brand: '',
    part_number: '',
    quantity: '1',
    unit: 'Unit',
    old_serial_number: '',
    new_serial_number: '',
    reason: 'RUSAK' as PartReason,
    old_part_disposition: 'DISIMPAN' as PartDisposition,
    unit_cost: '0',
    expected_life_days: '365',
    reminder_before_days: '30',
    durability_notes: '',
    technician_name: '',
    notes: '',
    deduct_stock: true,
  });

  const [spForm, setSpForm] = useState({
    part_code: '',
    part_number: '',
    name: '',
    category: 'COM',
    brand: '',
    compatible_equipment: '',
    storage_location: '',
    stock_qty: '1',
    min_stock: '2',
    unit: 'Unit',
    unit_price: '0',
    expected_life_days: '365',
    reminder_before_days: '30',
    durability_notes: '',
    notes: '',
  });

  const [stockForm, setStockForm] = useState({ movement_type: 'IN', quantity: '1', notes: '' });
  const [saving, setSaving] = useState(false);

  const loadAll = () => {
    api.get<PartReplacement[]>('/parts/durability/reminders').then(setDurabilityList).catch(() => {});
    api.get<PartReplacement[]>('/parts/replacements/list').then(setReplacements).catch(() => {});
    api.get<SparePart[]>(`/parts${lowOnly ? '?low_stock=1' : ''}`).then(setInventory).catch(() => {});
  };

  useEffect(() => {
    loadAll();
  }, [lowOnly]);

  useEffect(() => {
    api.get<Equipment[]>('/equipment').then(setEquipmentList).catch(() => {});
  }, []);

  useEffect(() => {
    if (user?.full_name) {
      setRepForm((f) => ({ ...f, technician_name: f.technician_name || user.full_name }));
    }
  }, [user]);

  const openPreventiveReplace = (oldPart: PartReplacement) => {
    setRepForm({
      equipment_id: String(oldPart.equipment_id),
      spare_part_id: oldPart.spare_part_id ? String(oldPart.spare_part_id) : '',
      supersedes_replacement_id: String(oldPart.id),
      replacement_date: new Date().toISOString().slice(0, 10),
      part_name: oldPart.part_name,
      part_brand: oldPart.part_brand || '',
      part_number: oldPart.part_number || '',
      quantity: String(oldPart.quantity || 1),
      unit: oldPart.unit || 'Unit',
      old_serial_number: oldPart.new_serial_number || '',
      new_serial_number: '',
      reason: 'PREVENTIVE',
      old_part_disposition: 'DISIMPAN',
      unit_cost: String(oldPart.unit_cost || 0),
      expected_life_days: String(oldPart.expected_life_days || 365),
      reminder_before_days: String(oldPart.reminder_before_days || 30),
      durability_notes: oldPart.durability_notes || '',
      technician_name: user?.full_name || '',
      notes: 'Penggantian preventif sesuai reminder usia pakai part sebelum rusak.',
      deduct_stock: Boolean(oldPart.spare_part_id),
    });
    setRepModal(true);
  };

  const handleSaveReplacement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/parts/replacements', {
        ...repForm,
        equipment_id: Number(repForm.equipment_id),
        spare_part_id: repForm.spare_part_id ? Number(repForm.spare_part_id) : null,
        supersedes_replacement_id: repForm.supersedes_replacement_id ? Number(repForm.supersedes_replacement_id) : null,
        quantity: Number(repForm.quantity) || 1,
        unit_cost: Number(repForm.unit_cost) || 0,
        expected_life_days: Number(repForm.expected_life_days) || 0,
        reminder_before_days: Number(repForm.reminder_before_days) || 30,
      });
      setRepModal(false);
      setRepForm((f) => ({
        ...f,
        spare_part_id: '',
        supersedes_replacement_id: '',
        part_name: '',
        part_brand: '',
        part_number: '',
        old_serial_number: '',
        new_serial_number: '',
        durability_notes: '',
        notes: '',
      }));
      loadAll();
    } finally {
      setSaving(false);
    }
  };

  const openSpModal = (sp?: SparePart) => {
    if (sp) {
      setEditingSp(sp);
      setSpForm({
        part_code: sp.part_code,
        part_number: sp.part_number,
        name: sp.name,
        category: sp.category,
        brand: sp.brand,
        compatible_equipment: sp.compatible_equipment,
        storage_location: sp.storage_location,
        stock_qty: String(sp.stock_qty),
        min_stock: String(sp.min_stock),
        unit: sp.unit,
        unit_price: String(sp.unit_price),
        expected_life_days: String(sp.expected_life_days || 0),
        reminder_before_days: String(sp.reminder_before_days || 30),
        durability_notes: sp.durability_notes || '',
        notes: sp.notes,
      });
    } else {
      setEditingSp(null);
      setSpForm({
        part_code: '',
        part_number: '',
        name: '',
        category: 'COM',
        brand: '',
        compatible_equipment: '',
        storage_location: '',
        stock_qty: '1',
        min_stock: '2',
        unit: 'Unit',
        unit_price: '0',
        expected_life_days: '365',
        reminder_before_days: '30',
        durability_notes: '',
        notes: '',
      });
    }
    setSpModal(true);
  };

  const handleSaveSparePart = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...spForm,
        stock_qty: Number(spForm.stock_qty) || 0,
        min_stock: Number(spForm.min_stock) || 1,
        unit_price: Number(spForm.unit_price) || 0,
        expected_life_days: Number(spForm.expected_life_days) || 0,
        reminder_before_days: Number(spForm.reminder_before_days) || 30,
      };
      if (editingSp) await api.put(`/parts/${editingSp.id}`, payload);
      else await api.post('/parts', payload);
      setSpModal(false);
      loadAll();
    } finally {
      setSaving(false);
    }
  };

  const handleStockAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockModal) return;
    setSaving(true);
    try {
      await api.post(`/parts/${stockModal.id}/stock`, {
        movement_type: stockForm.movement_type,
        quantity: Number(stockForm.quantity) || 1,
        notes: stockForm.notes,
      });
      setStockModal(null);
      setStockForm({ movement_type: 'IN', quantity: '1', notes: '' });
      loadAll();
    } finally {
      setSaving(false);
    }
  };

  const openMovements = async (part: SparePart) => {
    const rows = await api.get<any[]>(`/parts/${part.id}/movements`);
    setHistoryModal({ part, rows });
  };

  const lowCount = inventory.filter((sp) => sp.stock_qty <= sp.min_stock).length;
  const durabilityAlertCount = durabilityList.filter(
    (d) => d.durability_status === 'EXPIRED' || d.durability_status === 'REMINDER'
  ).length;
  const filteredDurability = durabilityList.filter((d) => {
    if (durabilityFilter === 'ALERT') return d.durability_status === 'EXPIRED' || d.durability_status === 'REMINDER';
    if (durabilityFilter === 'HEALTHY') return d.durability_status === 'HEALTHY';
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Pergantian Part &amp; Stok Suku Cadang
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Pelacakan S/N part lama → baru serta manajemen gudang suku cadang yang terhubung otomatis.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => exportPartsReportPdf(replacements, inventory, 'Rekap Pergantian Part & Stok Gudang', settings)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-4 w-4 text-rose-600" /> Export PDF
          </button>
          <button
            type="button"
            onClick={() => downloadExcel('/reports/export/parts.xlsx')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Export Excel
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => setRepModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Cpu className="h-4 w-4" /> + Catat Ganti Part
              </button>
              <button
                type="button"
                onClick={() => openSpModal()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#134074]"
              >
                <Plus className="h-4 w-4" /> Tambah Stok Part
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab('durability')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'durability' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Gauge className="h-4 w-4" />
            Reminder Usia Pakai &amp; Durability ({durabilityList.length})
            {durabilityAlertCount > 0 && (
              <span className="ml-1 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {durabilityAlertCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('replacements')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'replacements' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Cpu className="h-4 w-4" />
            Riwayat Pergantian Part ({replacements.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('inventory')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'inventory' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Package className="h-4 w-4" />
            Stok Gudang Suku Cadang ({inventory.length})
            {lowCount > 0 && (
              <span className="ml-1 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {lowCount}
              </span>
            )}
          </button>
        </div>

        {tab === 'durability' && (
          <div className="flex gap-1.5 pr-1">
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'ALERT', label: `Perlu Rawat / Ganti (${durabilityAlertCount})` },
              { id: 'HEALTHY', label: 'Aman' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDurabilityFilter(f.id as any)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                  durabilityFilter === f.id ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        {tab === 'inventory' && (
          <label className="mr-2 flex cursor-pointer items-center gap-2 text-xs font-semibold text-rose-700">
            <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
            Tampilkan hanya stok menipis / kritis
          </label>
        )}
      </div>

      {/* TAB 0: DURABILITY TRACKER & REMINDERS */}
      {tab === 'durability' && (
        <div className="space-y-4">
          {filteredDurability.length === 0 ? (
            <div className="rounded-2xl bg-white p-10 text-center text-xs text-slate-500 shadow-xs">
              Belum ada part dengan pemantauan usia pakai sesuai filter ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredDurability.map((r) => {
                const isExpired = r.durability_status === 'EXPIRED';
                const isReminder = r.durability_status === 'REMINDER';
                return (
                  <div
                    key={r.id}
                    className={`rounded-2xl border bg-white p-5 shadow-xs ${
                      isExpired
                        ? 'border-rose-300 ring-1 ring-rose-100'
                        : isReminder
                        ? 'border-amber-300 ring-1 ring-amber-100'
                        : 'border-slate-200/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.equipment_category && <CategoryBadge category={r.equipment_category} />}
                          <Link
                            to={`/equipment/${r.equipment_id}`}
                            className="font-mono text-xs font-bold text-[#0B2545] hover:text-sky-600 hover:underline"
                          >
                            {r.equipment_code}
                          </Link>
                          {r.part_brand && (
                            <span className="rounded bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800 ring-1 ring-sky-200">
                              Merek: {r.part_brand}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-sm font-bold text-slate-900">{r.part_name}</h3>
                        <p className="text-[11px] text-slate-500">
                          {r.equipment_name} • P/N: {r.part_number || '—'} • S/N: {r.new_serial_number || '—'}
                        </p>
                      </div>

                      <span
                        className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold ${
                          isExpired
                            ? 'bg-rose-100 text-rose-700'
                            : isReminder
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {isExpired
                          ? `LEWAT ${Math.abs(r.days_remaining || 0)} HARI`
                          : isReminder
                          ? `SISA ${r.days_remaining} HARI`
                          : `Sisa ${r.days_remaining} hari`}
                      </span>
                    </div>

                    <div className="mt-3">
                      <div className="mb-1 flex justify-between text-[11px] text-slate-600">
                        <span>
                          Dipasang: <strong>{formatDate(r.replacement_date)}</strong> • Usia rata-rata:{' '}
                          <strong>{formatLifeDays(r.expected_life_days)}</strong>
                        </span>
                        <span className="font-mono font-bold">{r.usage_pct}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${
                            isExpired ? 'bg-rose-500' : isReminder ? 'bg-amber-500' : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.min(100, r.usage_pct || 0)}%` }}
                        />
                      </div>
                      <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                        <span>Terpakai {r.days_used} hari</span>
                        <span>
                          Reminder H-{r.reminder_before_days || 30} • Target Rawat/Ganti: {formatDate(r.next_service_due)}
                        </span>
                      </div>
                    </div>

                    {r.durability_notes && (
                      <div className="mt-3 rounded-xl bg-amber-50/60 px-3 py-2 text-xs text-slate-700 ring-1 ring-amber-200/70">
                        <strong className="text-amber-900">Catatan Durability:</strong> {r.durability_notes}
                      </div>
                    )}

                    <div className="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-3">
                      <Link
                        to={`/equipment/${r.equipment_id}`}
                        className="text-xs font-semibold text-sky-700 hover:underline"
                      >
                        Buka Kartu Alat →
                      </Link>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openPreventiveReplace(r)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                        >
                          <Cpu className="h-3.5 w-3.5" /> Ganti / Rawat Preventif
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 1: REPLACEMENTS */}
      {tab === 'replacements' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">Peralatan</th>
                  <th className="px-4 py-3">Suku Cadang / P/N</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">S/N Lama → Baru</th>
                  <th className="px-4 py-3">Alasan &amp; Disposisi</th>
                  <th className="px-4 py-3">Teknisi</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {replacements.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-3 font-mono">{formatDate(r.replacement_date)}</td>
                    <td className="px-4 py-3">
                      <Link to={`/equipment/${r.equipment_id}`} className="font-mono font-bold text-sky-700 hover:underline">
                        {r.equipment_code}
                      </Link>
                      <p className="max-w-[180px] truncate text-[11px] text-slate-500">{r.equipment_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-800">{r.part_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">P/N: {r.part_number || '—'}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono font-bold">
                      {r.quantity} {r.unit}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px]">
                      <p className="text-slate-500">Lama: {r.old_serial_number || '—'}</p>
                      <p className="font-semibold text-emerald-700">Baru: {r.new_serial_number || '—'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {REASON_LABELS[r.reason] || r.reason}
                      </span>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {DISPOSITION_LABELS[r.old_part_disposition] || r.old_part_disposition}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">{r.technician_name}</p>
                      {r.notes && <p className="max-w-[180px] truncate text-[11px] text-slate-500">{r.notes}</p>}
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!confirm('Hapus catatan pergantian part ini?')) return;
                            await api.delete(`/parts/replacements/${r.id}`);
                            loadAll();
                          }}
                          className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: INVENTORY */}
      {tab === 'inventory' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                  <th className="px-4 py-3">Kode &amp; Nama Part</th>
                  <th className="px-4 py-3">Part Number / Merk</th>
                  <th className="px-4 py-3">Durability / Usia Pakai</th>
                  <th className="px-4 py-3">Lokasi Gudang</th>
                  <th className="px-4 py-3 text-center">Stok / Min</th>
                  <th className="px-4 py-3">Harga Satuan</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inventory.map((sp) => {
                  const isLow = sp.stock_qty <= sp.min_stock;
                  return (
                    <tr key={sp.id} className={isLow ? 'bg-rose-50/35' : 'hover:bg-slate-50/60'}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <CategoryBadge category={sp.category} />
                          <span className="font-mono font-bold text-[#0B2545]">{sp.part_code}</span>
                        </div>
                        <p className="mt-1 font-bold text-slate-800">{sp.name}</p>
                        {sp.compatible_equipment && (
                          <p className="text-[11px] text-slate-500">{sp.compatible_equipment}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-slate-700">{sp.part_number}</p>
                        <p className="text-[11px] font-semibold text-sky-700">{sp.brand || '—'}</p>
                      </td>
                      <td className="max-w-[240px] px-4 py-3">
                        {(sp.expected_life_days || 0) > 0 ? (
                          <>
                            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200">
                              <Gauge className="h-3 w-3" /> {formatLifeDays(sp.expected_life_days)}
                            </span>
                            <p className="mt-0.5 text-[10px] text-slate-500">
                              Reminder H-{sp.reminder_before_days || 30}
                            </p>
                            {sp.durability_notes && (
                              <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">{sp.durability_notes}</p>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-400">Belum diatur</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{sp.storage_location || '—'}</td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs font-bold ${
                            isLow
                              ? 'bg-rose-100 text-rose-700 ring-1 ring-rose-300'
                              : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          }`}
                        >
                          {isLow && <AlertTriangle className="h-3 w-3" />}
                          {sp.stock_qty} {sp.unit}
                        </span>
                        <p className="mt-0.5 text-[10px] text-slate-400">Min: {sp.min_stock}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-700">
                        {formatCurrency(sp.unit_price)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setStockModal(sp);
                                setStockForm({ movement_type: 'IN', quantity: '1', notes: '' });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                            >
                              <ArrowUpDown className="h-3 w-3" /> Stok
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openMovements(sp)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                            title="Riwayat Mutasi Stok"
                          >
                            <History className="h-3.5 w-3.5" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openSpModal(sp)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                              title="Edit"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Record Part Replacement Modal */}
      <Modal
        open={repModal}
        onClose={() => setRepModal(false)}
        title="Catat Pergantian Part / Modul"
        subtitle="Stok gudang akan berkurang otomatis jika memilih part dari inventaris."
      >
        <form onSubmit={handleSaveReplacement} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Peralatan *</label>
              <select
                required
                value={repForm.equipment_id}
                onChange={(e) => setRepForm({ ...repForm, equipment_id: e.target.value })}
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">Pilih dari Stok Gudang (Opsional)</label>
              <select
                value={repForm.spare_part_id}
                onChange={(e) => {
                  const sid = e.target.value;
                  const found = inventory.find((x) => String(x.id) === sid);
                  setRepForm((f) => ({
                    ...f,
                    spare_part_id: sid,
                    part_name: found ? found.name : f.part_name,
                    part_brand: found ? found.brand : f.part_brand,
                    part_number: found ? found.part_number : f.part_number,
                    unit: found ? found.unit : f.unit,
                    unit_cost: found ? String(found.unit_price) : f.unit_cost,
                    expected_life_days: found && found.expected_life_days ? String(found.expected_life_days) : f.expected_life_days,
                    reminder_before_days: found && found.reminder_before_days ? String(found.reminder_before_days) : f.reminder_before_days,
                    durability_notes: found && found.durability_notes ? found.durability_notes : f.durability_notes,
                  }));
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">— Input Manual —</option>
                {inventory.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    [{sp.part_code}] {sp.name} ({sp.brand || '-'}) — Stok: {sp.stock_qty} {sp.unit}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Part *</label>
              <input
                required
                value={repForm.part_name}
                onChange={(e) => setRepForm({ ...repForm, part_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Merek Part</label>
              <input
                value={repForm.part_brand}
                onChange={(e) => setRepForm({ ...repForm, part_brand: e.target.value })}
                placeholder="Contoh: Rohde & Schwarz, EBM-Papst, Yuasa"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Part Number (P/N)</label>
              <input
                value={repForm.part_number}
                onChange={(e) => setRepForm({ ...repForm, part_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Ganti *</label>
              <input
                required
                type="date"
                value={repForm.replacement_date}
                onChange={(e) => setRepForm({ ...repForm, replacement_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Jumlah</label>
                <input
                  type="number"
                  min="1"
                  value={repForm.quantity}
                  onChange={(e) => setRepForm({ ...repForm, quantity: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Satuan</label>
                <input
                  value={repForm.unit}
                  onChange={(e) => setRepForm({ ...repForm, unit: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">S/N Part Lama</label>
              <input
                value={repForm.old_serial_number}
                onChange={(e) => setRepForm({ ...repForm, old_serial_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">S/N Part Baru</label>
              <input
                value={repForm.new_serial_number}
                onChange={(e) => setRepForm({ ...repForm, new_serial_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Alasan</label>
              <select
                value={repForm.reason}
                onChange={(e) => setRepForm({ ...repForm, reason: e.target.value as PartReason })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="RUSAK">Rusak / Fault</option>
                <option value="UMUR_PAKAI">Umur Pakai Habis</option>
                <option value="PREVENTIVE">Preventive</option>
                <option value="UPGRADE">Upgrade</option>
                <option value="LAINNYA">Lainnya</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status Part Lama</label>
              <select
                value={repForm.old_part_disposition}
                onChange={(e) => setRepForm({ ...repForm, old_part_disposition: e.target.value as PartDisposition })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="DISIMPAN">Disimpan di Gudang</option>
                <option value="KIRIM_REPAIR">Kirim Repair Vendor</option>
                <option value="KALIBRASI">Kirim Kalibrasi</option>
                <option value="SCRAP">Scrap / Afkir</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Teknisi *</label>
              <input
                required
                value={repForm.technician_name}
                onChange={(e) => setRepForm({ ...repForm, technician_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan</label>
              <input
                value={repForm.notes}
                onChange={(e) => setRepForm({ ...repForm, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 sm:col-span-2">
              <p className="mb-2 text-xs font-bold text-amber-900">
                Durability &amp; Reminder Usia Pakai (Cegah Rusak Sebelum Habis Umur)
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Rata-rata Usia Pakai (Hari)</label>
                  <input
                    type="number"
                    min="0"
                    value={repForm.expected_life_days}
                    onChange={(e) => setRepForm({ ...repForm, expected_life_days: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {DURABILITY_PRESETS.slice(1, 6).map((p) => (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => setRepForm({ ...repForm, expected_life_days: String(p.days) })}
                        className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-amber-100"
                      >
                        {p.label.split(' (')[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Ingatkan Sebelum Habis (Hari)</label>
                  <input
                    type="number"
                    min="1"
                    value={repForm.reminder_before_days}
                    onChange={(e) => setRepForm({ ...repForm, reminder_before_days: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Catatan Ketahanan / Durability Part &amp; Merek</label>
                  <textarea
                    rows={2}
                    value={repForm.durability_notes}
                    onChange={(e) => setRepForm({ ...repForm, durability_notes: e.target.value })}
                    placeholder="Contoh: Part ini dengan merek X rata-rata usia pakai 1 tahun; jadwalkan perawatan/penggantian preventif 30 hari sebelum 1 tahun."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setRepModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white">
              {saving ? 'Menyimpan...' : 'Simpan Pergantian'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Spare Part Create/Edit Modal */}
      <Modal
        open={spModal}
        onClose={() => setSpModal(false)}
        title={editingSp ? `Edit Spare Part: ${editingSp.part_code}` : 'Tambah Master Suku Cadang'}
      >
        <form onSubmit={handleSaveSparePart} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kode Part *</label>
              <input
                required
                value={spForm.part_code}
                onChange={(e) => setSpForm({ ...spForm, part_code: e.target.value })}
                placeholder="SP-COM-003"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Part Number (P/N) *</label>
              <input
                required
                value={spForm.part_number}
                onChange={(e) => setSpForm({ ...spForm, part_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Suku Cadang *</label>
              <input
                required
                value={spForm.name}
                onChange={(e) => setSpForm({ ...spForm, name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kategori</label>
              <select
                value={spForm.category}
                onChange={(e) => setSpForm({ ...spForm, category: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="COM">COM</option>
                <option value="NAV">NAV</option>
                <option value="SUR">SUR</option>
                <option value="ATM">ATM</option>
                <option value="SUP">SUP</option>
                <option value="GENERAL">GENERAL</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Merk</label>
              <input
                value={spForm.brand}
                onChange={(e) => setSpForm({ ...spForm, brand: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kompatibel Alat</label>
              <input
                value={spForm.compatible_equipment}
                onChange={(e) => setSpForm({ ...spForm, compatible_equipment: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Lokasi Penyimpanan</label>
              <input
                value={spForm.storage_location}
                onChange={(e) => setSpForm({ ...spForm, storage_location: e.target.value })}
                placeholder="Gudang CNS - Rak A1"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            {!editingSp && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Stok Awal</label>
                <input
                  type="number"
                  min="0"
                  value={spForm.stock_qty}
                  onChange={(e) => setSpForm({ ...spForm, stock_qty: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Stok Minimum (Alert)</label>
              <input
                type="number"
                min="0"
                value={spForm.min_stock}
                onChange={(e) => setSpForm({ ...spForm, min_stock: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Satuan</label>
              <input
                value={spForm.unit}
                onChange={(e) => setSpForm({ ...spForm, unit: e.target.value })}
                placeholder="Unit / Modul / Set / Pcs"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Harga Satuan (Rp)</label>
              <input
                type="number"
                min="0"
                value={spForm.unit_price}
                onChange={(e) => setSpForm({ ...spForm, unit_price: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 sm:col-span-2">
              <p className="mb-2 text-xs font-bold text-amber-900">
                Benchmark Durability &amp; Reminder Default untuk Part &amp; Merek Ini
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Rata-rata Usia Pakai (Hari)</label>
                  <input
                    type="number"
                    min="0"
                    value={spForm.expected_life_days}
                    onChange={(e) => setSpForm({ ...spForm, expected_life_days: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {DURABILITY_PRESETS.slice(1, 6).map((p) => (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => setSpForm({ ...spForm, expected_life_days: String(p.days) })}
                        className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-amber-100"
                      >
                        {p.label.split(' (')[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Ingatkan Sebelum Habis (Hari)</label>
                  <input
                    type="number"
                    min="1"
                    value={spForm.reminder_before_days}
                    onChange={(e) => setSpForm({ ...spForm, reminder_before_days: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Catatan Ketahanan / Durability</label>
                  <textarea
                    rows={2}
                    value={spForm.durability_notes}
                    onChange={(e) => setSpForm({ ...spForm, durability_notes: e.target.value })}
                    placeholder="Contoh: Rata-rata usia pakai 1 tahun pada operasi 24/7; lakukan pemeriksaan & penggantian preventif 30 hari sebelum genap 1 tahun."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setSpModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">
              {saving ? 'Menyimpan...' : 'Simpan Suku Cadang'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        open={Boolean(stockModal)}
        onClose={() => setStockModal(null)}
        title={`Kelola Stok — ${stockModal?.part_code}`}
        subtitle={`${stockModal?.name} (Stok saat ini: ${stockModal?.stock_qty} ${stockModal?.unit})`}
        size="md"
      >
        <form onSubmit={handleStockAdjust} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Jenis Transaksi</label>
            <select
              value={stockForm.movement_type}
              onChange={(e) => setStockForm({ ...stockForm, movement_type: e.target.value })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <option value="IN">Stok Masuk (Pengadaan / Terima Gudang)</option>
              <option value="OUT">Stok Keluar Manual</option>
              <option value="ADJUST">Opname / Set Jumlah Stok Aktual</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Jumlah</label>
            <input
              required
              type="number"
              min="1"
              value={stockForm.quantity}
              onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Keterangan / No. Dokumen</label>
            <input
              value={stockForm.notes}
              onChange={(e) => setStockForm({ ...stockForm, notes: e.target.value })}
              placeholder="Contoh: Pengadaan Triwulan II / Stock Opname"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStockModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-sky-600 px-5 py-2 text-xs font-bold text-white">
              Simpan Perubahan Stok
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock Movement History Modal */}
      <Modal
        open={Boolean(historyModal)}
        onClose={() => setHistoryModal(null)}
        title={`Riwayat Mutasi Stok — ${historyModal?.part.part_code}`}
        subtitle={historyModal?.part.name}
      >
        <div className="space-y-2">
          {historyModal?.rows.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">Belum ada riwayat mutasi.</p>
          ) : (
            historyModal?.rows.map((mv) => (
              <div key={mv.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                <div>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                      mv.movement_type === 'IN'
                        ? 'bg-emerald-50 text-emerald-700'
                        : mv.movement_type === 'OUT'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {mv.movement_type} ({mv.quantity})
                  </span>
                  <p className="mt-1 font-medium text-slate-800">{mv.notes || mv.reference_type}</p>
                  <p className="text-[11px] text-slate-400">Oleh: {mv.user_name || 'Sistem'}</p>
                </div>
                <span className="font-mono text-[11px] text-slate-500">{formatDateTime(mv.created_at)}</span>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}

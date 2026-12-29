import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Equipment, EquipmentCategory, EquipmentStatus } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  editing?: Equipment | null;
  onSaved: (eq: Equipment) => void;
}

const EMPTY_FORM = {
  branch_id: '',
  code: '',
  name: '',
  category: 'COM' as EquipmentCategory,
  sub_category: '',
  brand: '',
  model: '',
  serial_number: '',
  asset_number: '',
  location: '',
  unit_branch: 'Cabang Utama',
  status: 'NORMAL' as EquipmentStatus,
  purchase_date: '',
  purchase_price: '',
  vendor: '',
  po_number: '',
  warranty_until: '',
  install_date: '',
  commissioning_date: '',
  ba_install_number: '',
  expected_life_years: '10',
  frequency: '',
  power_rating: '',
  specs_notes: '',
};

export function EquipmentFormModal({ open, onClose, editing, onSaved }: Props) {
  const { isHqAdmin, branches, activeBranchId } = useAuth();
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editing) {
      setForm({
        branch_id: editing.branch_id ? String(editing.branch_id) : '',
        code: editing.code || '',
        name: editing.name || '',
        category: editing.category || 'COM',
        sub_category: editing.sub_category || '',
        brand: editing.brand || '',
        model: editing.model || '',
        serial_number: editing.serial_number || '',
        asset_number: editing.asset_number || '',
        location: editing.location || '',
        unit_branch: editing.unit_branch || 'Cabang Utama',
        status: editing.status || 'NORMAL',
        purchase_date: editing.purchase_date || '',
        purchase_price: editing.purchase_price ? String(editing.purchase_price) : '',
        vendor: editing.vendor || '',
        po_number: editing.po_number || '',
        warranty_until: editing.warranty_until || '',
        install_date: editing.install_date || '',
        commissioning_date: editing.commissioning_date || '',
        ba_install_number: editing.ba_install_number || '',
        expected_life_years: String(editing.expected_life_years || 10),
        frequency: editing.frequency || '',
        power_rating: editing.power_rating || '',
        specs_notes: editing.specs_notes || '',
      });
    } else {
      setForm({
        ...EMPTY_FORM,
        branch_id: activeBranchId !== 'ALL' ? activeBranchId : (branches[0] ? String(branches[0].id) : ''),
      });
    }
  }, [open, editing, activeBranchId, branches]);

  const set = (k: keyof typeof EMPTY_FORM, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        branch_id: form.branch_id ? Number(form.branch_id) : undefined,
        purchase_price: Number(form.purchase_price) || 0,
        expected_life_years: Number(form.expected_life_years) || 10,
      };
      const saved = editing
        ? await api.put<Equipment>(`/equipment/${editing.id}`, payload)
        : await api.post<Equipment>('/equipment', payload);
      onSaved(saved);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Gagal menyimpan data peralatan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Edit Peralatan: ${editing.code}` : 'Tambah Peralatan Baru'}
      subtitle="Lengkapi identitas alat, tanggal beli, pemasangan, commissioning, dan spesifikasi teknis."
      size="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
            {error}
          </div>
        )}

        {/* Section 1: Identitas */}
        <div>
          <h4 className="mb-3 border-b border-slate-200 pb-1.5 text-xs font-bold uppercase tracking-wider text-sky-800">
            1. Identitas &amp; Lokasi Peralatan
          </h4>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {isHqAdmin && branches.length > 0 && (
              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Cabang / Lokasi Tenant *</label>
                <select
                  required
                  value={form.branch_id}
                  onChange={(e) => set('branch_id', e.target.value)}
                  className="w-full rounded-lg border border-sky-200 bg-sky-50/40 px-3 py-2 text-xs font-semibold text-[#0B2545]"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      [{b.code}] {b.name} {b.region ? `(${b.region})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kode Alat *</label>
              <input
                required
                value={form.code}
                onChange={(e) => set('code', e.target.value)}
                placeholder="COM-VHF-002"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Peralatan *</label>
              <input
                required
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="VHF Transceiver APP Standby 119.75 MHz"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kategori CNS-ATM *</label>
              <select
                value={form.category}
                onChange={(e) => set('category', e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              >
                <option value="COM">COM — Komunikasi</option>
                <option value="NAV">NAV — Navigasi</option>
                <option value="SUR">SUR — Surveillance</option>
                <option value="ATM">ATM — Otomasi &amp; Data</option>
                <option value="SUP">SUP — Fasilitas Penunjang</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Sub-Kategori / Tipe</label>
              <input
                value={form.sub_category}
                onChange={(e) => set('sub_category', e.target.value)}
                placeholder="VHF TX/RX, DVOR, MSSR, UPS..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status Operasional</label>
              <select
                value={form.status}
                onChange={(e) => set('status', e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              >
                <option value="NORMAL">Normal / Serviceable</option>
                <option value="DEGRADED">Degraded / Operasi Terbatas</option>
                <option value="MAINTENANCE">Dalam Pemeliharaan</option>
                <option value="FAULT">Gangguan / Unserviceable</option>
                <option value="DECOMMISSIONED">Tidak Aktif / Dihapusbukukan</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Merk / Pabrikan</label>
              <input
                value={form.brand}
                onChange={(e) => set('brand', e.target.value)}
                placeholder="Rohde & Schwarz / Thales / Indra"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Model / Seri</label>
              <input
                value={form.model}
                onChange={(e) => set('model', e.target.value)}
                placeholder="Series 4200 (XU4200)"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Serial Number (S/N)</label>
              <input
                value={form.serial_number}
                onChange={(e) => set('serial_number', e.target.value)}
                placeholder="RS-4200-883412"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nomor BMN / Inventaris</label>
              <input
                value={form.asset_number}
                onChange={(e) => set('asset_number', e.target.value)}
                placeholder="BMN-2026-COM-0102"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Lokasi Penempatan *</label>
              <input
                required
                value={form.location}
                onChange={(e) => set('location', e.target.value)}
                placeholder="Gedung TX/RX - Rak COM-02"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Unit / Cabang</label>
              <input
                value={form.unit_branch}
                onChange={(e) => set('unit_branch', e.target.value)}
                placeholder="Cabang Utama"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Pengadaan & Instalasi */}
        <div>
          <h4 className="mb-3 border-b border-slate-200 pb-1.5 text-xs font-bold uppercase tracking-wider text-sky-800">
            2. Riwayat Pengadaan, Pemasangan &amp; Commissioning
          </h4>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Beli / Pengadaan</label>
              <input
                type="date"
                value={form.purchase_date}
                onChange={(e) => set('purchase_date', e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Terpasang (Instalasi)</label>
              <input
                type="date"
                value={form.install_date}
                onChange={(e) => set('install_date', e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Commissioning / Operasi</label>
              <input
                type="date"
                value={form.commissioning_date}
                onChange={(e) => set('commissioning_date', e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Vendor / Penyedia</label>
              <input
                value={form.vendor}
                onChange={(e) => set('vendor', e.target.value)}
                placeholder="PT. ..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">No. PO / Kontrak</label>
              <input
                value={form.po_number}
                onChange={(e) => set('po_number', e.target.value)}
                placeholder="PO/AN/2026/001"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nilai Perolehan (Rp)</label>
              <input
                type="number"
                min="0"
                value={form.purchase_price}
                onChange={(e) => set('purchase_price', e.target.value)}
                placeholder="350000000"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">No. Berita Acara Pemasangan</label>
              <input
                value={form.ba_install_number}
                onChange={(e) => set('ba_install_number', e.target.value)}
                placeholder="BA-SAT/COM/2026/010"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Masa Garansi s/d</label>
              <input
                type="date"
                value={form.warranty_until}
                onChange={(e) => set('warranty_until', e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Umur Teknis (Tahun)</label>
              <input
                type="number"
                min="1"
                max="50"
                value={form.expected_life_years}
                onChange={(e) => set('expected_life_years', e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Section 3: Spesifikasi Teknis */}
        <div>
          <h4 className="mb-3 border-b border-slate-200 pb-1.5 text-xs font-bold uppercase tracking-wider text-sky-800">
            3. Spesifikasi Teknis &amp; Catatan
          </h4>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Frekuensi / Kanal</label>
              <input
                value={form.frequency}
                onChange={(e) => set('frequency', e.target.value)}
                placeholder="118.100 MHz / 1090 MHz / 50 Hz"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Daya / Catu Daya</label>
              <input
                value={form.power_rating}
                onChange={(e) => set('power_rating', e.target.value)}
                placeholder="50 Watt RF / 220V AC + 28V DC"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan Teknis / Konfigurasi</label>
              <textarea
                rows={3}
                value={form.specs_notes}
                onChange={(e) => set('specs_notes', e.target.value)}
                placeholder="Konfigurasi redundant, antena, interface, catatan khusus..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white hover:bg-[#134074] disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Daftarkan Peralatan'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Edit2, Eye, MapPin, Plus, Trash2, Users, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Branch } from '../types';
import { Modal } from '../components/Modal';

const EMPTY_FORM = {
  code: '',
  name: '',
  region: 'Regional Barat',
  address: '',
  phone: '',
  email: '',
  manager_name: '',
  is_active: 1,
  is_central_warehouse: 0,
};

export function BranchesPage() {
  const { isHq, isHqAdmin, isBranchAdmin, setActiveBranchId, refreshBranches } = useAuth();
  const navigate = useNavigate();
  const [list, setList] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const load = () => {
    setLoading(true);
    api
      .get<Branch[]>('/branches')
      .then(setList)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setErr('');
    setModalOpen(true);
  };

  const openEdit = (b: Branch) => {
    setEditing(b);
    setForm({
      code: b.code,
      name: b.name,
      region: b.region || '',
      address: b.address || '',
      phone: b.phone || '',
      email: b.email || '',
      manager_name: b.manager_name || '',
      is_active: b.is_active ?? 1,
      is_central_warehouse: b.is_central_warehouse ? 1 : 0,
    });
    setErr('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      if (editing) {
        await api.put(`/branches/${editing.id}`, form);
      } else {
        await api.post('/branches', form);
      }
      setModalOpen(false);
      load();
      refreshBranches();
    } catch (e: any) {
      setErr(e.message || 'Gagal menyimpan data cabang.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (b: Branch) => {
    if (!confirm(`Hapus cabang "${b.code} — ${b.name}"?`)) return;
    try {
      await api.delete(`/branches/${b.id}`);
      load();
      refreshBranches();
    } catch (e: any) {
      alert(e.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            Manajemen Cabang / Lokasi AirNav ({list.length})
          </h1>
          <p className="text-xs text-slate-500">
            Setiap cabang adalah tenant terisolasi dengan akun pimpinan cabang, admin cabang, teknisi, peralatan, dan gudang spare part sendiri.
          </p>
        </div>
        {isHqAdmin && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
          >
            <Plus className="h-4 w-4" /> Tambah Cabang / Lokasi Baru
          </button>
        )}
      </div>

      {loading ? (
        <div className="rounded-xl bg-white p-10 text-center text-xs text-slate-500">Memuat daftar cabang...</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {list.map((b) => {
            const avail = b.availability_pct ?? 100;
            return (
              <div
                key={b.id}
                className={`rounded-2xl border bg-white p-5 shadow-xs ${
                  Number(b.is_central_warehouse) === 1
                    ? 'border-indigo-300 ring-1 ring-indigo-100'
                    : (b.equipment_fault || 0) > 0
                      ? 'border-rose-300 ring-1 ring-rose-100'
                      : 'border-slate-200/80'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-[#0B2545] px-2 py-0.5 font-mono text-xs font-extrabold text-sky-300">
                        {b.code}
                      </span>
                      {Number(b.is_central_warehouse) === 1 && (
                        <span className="rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-extrabold text-indigo-800">
                          GUDANG PUSAT (HQ)
                        </span>
                      )}
                      {b.region && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          {b.region}
                        </span>
                      )}
                      {!b.is_active && (
                        <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          Nonaktif
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 text-base font-extrabold text-slate-900">{b.name}</h3>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Pimpinan Cabang: <strong>{b.manager_name || '—'}</strong>
                    </p>
                    {b.address && (
                      <p className="mt-0.5 flex items-start gap-1 text-[11px] text-slate-500">
                        <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                        <span>{b.address}</span>
                      </p>
                    )}
                  </div>

                  <div className="shrink-0 text-right">
                    {Number(b.is_central_warehouse) === 1 ? (
                      <>
                        <p className="font-mono text-2xl font-extrabold text-indigo-700">
                          {b.spare_part_units || 0}
                        </p>
                        <p className="text-[10px] text-slate-400">Unit Stok Pusat</p>
                      </>
                    ) : (
                      <>
                        <p className={`font-mono text-2xl font-extrabold ${avail >= 90 ? 'text-emerald-600' : avail >= 75 ? 'text-amber-600' : 'text-rose-600'}`}>
                          {avail}%
                        </p>
                        <p className="text-[10px] text-slate-400">Serviceable</p>
                      </>
                    )}
                  </div>
                </div>

                {/* Live Branch Metrics */}
                <div className="mt-4 grid grid-cols-4 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs">
                  {Number(b.is_central_warehouse) === 1 ? (
                    <>
                      <div>
                        <p className="font-mono text-sm font-extrabold text-indigo-800">{b.spare_part_types || 0}</p>
                        <p className="text-[10px] text-slate-500">Jenis Part</p>
                      </div>
                      <div>
                        <p className="font-mono text-sm font-extrabold text-slate-900">{b.spare_part_units || 0}</p>
                        <p className="text-[10px] text-slate-500">Total Unit</p>
                      </div>
                      <div>
                        <p className={`font-mono text-sm font-extrabold ${(b.low_stock_count || 0) > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {b.low_stock_count || 0}
                        </p>
                        <p className="text-[10px] text-slate-500">Stok Menipis</p>
                      </div>
                      <div>
                        <p className="font-mono text-sm font-extrabold text-sky-700">{b.equipment_total || 0}</p>
                        <p className="text-[10px] text-slate-500">Alat Workshop</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <p className="font-mono text-sm font-extrabold text-slate-900">{b.equipment_total || 0}</p>
                        <p className="text-[10px] text-slate-500">Alat Aktif</p>
                      </div>
                      <div>
                        <p className={`font-mono text-sm font-extrabold ${(b.equipment_fault || 0) > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {b.equipment_fault || 0}
                        </p>
                        <p className="text-[10px] text-slate-500">Gangguan</p>
                      </div>
                      <div>
                        <p className={`font-mono text-sm font-extrabold ${(b.pm_overdue || 0) > 0 ? 'text-amber-600' : 'text-slate-700'}`}>
                          {b.pm_overdue || 0}
                        </p>
                        <p className="text-[10px] text-slate-500">PM Telat</p>
                      </div>
                      <div>
                        <p className="font-mono text-sm font-extrabold text-sky-700">{b.user_count || 0}</p>
                        <p className="text-[10px] text-slate-500">Akun Aktif</p>
                      </div>
                    </>
                  )}
                </div>

                {(b.equipment_fault || 0) > 0 && (
                  <div className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Terdapat {b.equipment_fault} alat dalam status GANGGUAN (U/S) di cabang ini.
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Users className="h-3.5 w-3.5" /> {b.phone || b.email || 'Kontak belum diisi'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {isHq && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveBranchId(String(b.id));
                          navigate('/');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100"
                      >
                        <Eye className="h-3.5 w-3.5" /> Pantau Cabang
                      </button>
                    )}
                    {(isHqAdmin || isBranchAdmin) && (
                      <button
                        type="button"
                        onClick={() => openEdit(b)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Edit2 className="h-3.5 w-3.5" /> Edit
                      </button>
                    )}
                    {isHqAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDelete(b)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Hapus Cabang"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Branch Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Cabang: ${editing.code}` : 'Tambah Cabang / Lokasi Baru'}
        subtitle="Daftarkan cabang, cabang pembantu, atau unit pelayanan navigasi penerbangan AirNav."
      >
        <form onSubmit={handleSave} className="space-y-4">
          {err && (
            <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
              {err}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kode ICAO / Lokasi *</label>
              <input
                required
                disabled={Boolean(editing && !isHqAdmin)}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="WIMM / WARR / WADD / WAAA"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs uppercase disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Regional / Wilayah</label>
              <input
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value })}
                placeholder="Regional Barat / Tengah / Timur"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Cabang / Unit *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Cabang Medan (Kualanamu)"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Pimpinan Cabang / GM</label>
              <input
                value={form.manager_name}
                onChange={(e) => setForm({ ...form, manager_name: e.target.value })}
                placeholder="Nama General Manager / Kepala Cabang"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Telepon</label>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Email Cabang</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Alamat Lokasi</label>
              <textarea
                rows={2}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            {isHqAdmin && (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs font-semibold text-indigo-900 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={Number(form.is_central_warehouse) === 1}
                  onChange={(e) => setForm({ ...form, is_central_warehouse: e.target.checked ? 1 : 0 })}
                />
                Tandai sebagai Gudang / Workshop Pusat (Stok Buffer Nasional)
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">
              <Building2 className="h-3.5 w-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan Cabang'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Download,
  QrCode,
  Eye,
  Edit2,
  Trash2,
  Wrench,
  Cpu,
} from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Equipment } from '../types';
import { CategoryBadge, StatusBadge } from '../components/Badges';
import { calcAgeString, formatDate } from '../lib/constants';
import { EquipmentFormModal } from '../components/EquipmentFormModal';

export function EquipmentListPage() {
  const { canEdit, isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<Equipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(searchParams.get('category') || 'ALL');
  const [status, setStatus] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Equipment | null>(null);

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (search.trim()) qs.set('search', search.trim());
    if (category !== 'ALL') qs.set('category', category);
    if (status !== 'ALL') qs.set('status', status);
    api
      .get<Equipment[]>(`/equipment?${qs.toString()}`)
      .then(setItems)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [category, status]);

  const handleCategoryChange = (val: string) => {
    setCategory(val);
    if (val === 'ALL') searchParams.delete('category');
    else searchParams.set('category', val);
    setSearchParams(searchParams);
  };

  const handleDelete = async (eq: Equipment) => {
    if (!confirm(`Hapus peralatan "${eq.code} — ${eq.name}" beserta seluruh riwayatnya?`)) return;
    await api.delete(`/equipment/${eq.id}`);
    load();
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Master Peralatan CNS-ATM
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Inventaris lengkap alat beserta tanggal pembelian, pemasangan, status kesiapan, dan kartu riwayat.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadExcel('/reports/export/equipment.xlsx', { category, status })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-emerald-600" />
            Export Excel
          </button>
          <Link
            to="/qr-labels"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <QrCode className="h-4 w-4 text-sky-600" />
            Cetak Label QR
          </Link>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#134074]"
            >
              <Plus className="h-4 w-4" />
              Tambah Peralatan
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Pills + Search */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'COM', label: 'COM (Komunikasi)' },
              { id: 'NAV', label: 'NAV (Navigasi)' },
              { id: 'SUR', label: 'SUR (Surveillance)' },
              { id: 'ATM', label: 'ATM (Otomasi)' },
              { id: 'SUP', label: 'SUP (Penunjang)' },
            ].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => handleCategoryChange(c.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  category === c.id
                    ? 'bg-[#0B2545] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
            >
              <option value="ALL">Semua Status</option>
              <option value="NORMAL">Normal / Serviceable</option>
              <option value="DEGRADED">Degraded</option>
              <option value="MAINTENANCE">Pemeliharaan</option>
              <option value="FAULT">Gangguan / U/S</option>
              <option value="DECOMMISSIONED">Tidak Aktif</option>
            </select>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                load();
              }}
              className="flex items-center gap-1.5"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari kode, nama, S/N, lokasi..."
                  className="w-56 rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-900"
              >
                Cari
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Equipment Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Kode &amp; Nama Alat</th>
                <th className="px-4 py-3">Merk / S/N</th>
                <th className="px-4 py-3">Lokasi</th>
                <th className="px-4 py-3">Tgl Beli / Pasang</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-center">Riwayat</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Memuat data peralatan...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Tidak ada peralatan sesuai filter yang dipilih.
                  </td>
                </tr>
              ) : (
                items.map((eq) => (
                  <tr key={eq.id} className="transition hover:bg-sky-50/30">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <CategoryBadge category={eq.category} />
                        <Link
                          to={`/equipment/${eq.id}`}
                          className="font-mono text-xs font-bold text-[#0B2545] hover:text-sky-600 hover:underline"
                        >
                          {eq.code}
                        </Link>
                      </div>
                      <Link
                        to={`/equipment/${eq.id}`}
                        className="mt-1 block font-semibold text-slate-800 hover:text-sky-700"
                      >
                        {eq.name}
                      </Link>
                      {eq.frequency && (
                        <p className="mt-0.5 font-mono text-[10px] text-slate-500">{eq.frequency}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-800">{eq.brand || '—'}</p>
                      <p className="text-[11px] text-slate-500">{eq.model || '—'}</p>
                      {eq.serial_number && (
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">S/N: {eq.serial_number}</p>
                      )}
                    </td>
                    <td className="max-w-[200px] px-4 py-3.5">
                      <p className="font-medium text-slate-700">{eq.location}</p>
                      <p className="text-[11px] text-slate-400">{eq.unit_branch}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <p className="text-[11px] text-slate-600">
                        <span className="text-slate-400">Beli:</span> {formatDate(eq.purchase_date)}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        <span className="text-slate-400">Pasang:</span> {formatDate(eq.install_date)}
                      </p>
                      <p className="mt-0.5 text-[10px] font-medium text-sky-700">
                        Umur: {calcAgeString(eq.install_date || eq.purchase_date)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={eq.status} />
                      {eq.next_pm_date && (
                        <p className="mt-1 font-mono text-[10px] text-slate-500">
                          PM: {formatDate(eq.next_pm_date)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <div className="inline-flex items-center gap-2">
                        <span
                          title="Total Pemeliharaan"
                          className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700"
                        >
                          <Wrench className="h-3 w-3 text-sky-600" />
                          {eq.maintenance_count || 0}
                        </span>
                        <span
                          title="Total Pergantian Part"
                          className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700"
                        >
                          <Cpu className="h-3 w-3 text-indigo-600" />
                          {eq.replacement_count || 0}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          to={`/equipment/${eq.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Riwayat
                        </Link>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(eq);
                              setModalOpen(true);
                            }}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            title="Edit Alat"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDelete(eq)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Hapus Alat"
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

      <EquipmentFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editing={editing}
        onSaved={() => load()}
      />
    </div>
  );
}

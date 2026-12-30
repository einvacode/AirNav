import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Search, Download, Upload, QrCode, Eye, Edit2, Trash2, Wrench, Cpu } from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Equipment, PaginatedResponse } from '../types';
import { CategoryBadge, StatusBadge } from '../components/Badges';
import { calcAgeString, formatDate } from '../lib/constants';
import { EquipmentFormModal } from '../components/EquipmentFormModal';
import { ImportExcelModal } from '../components/ImportExcelModal';
import { Pagination } from '../components/Pagination';

export function EquipmentListPage() {
  const { canEdit, isAdmin, isHq, activeBranchId } = useAuth();
  const showBranchCol = isHq && activeBranchId === 'ALL';
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<Equipment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState(searchParams.get('category') || 'ALL');
  const [status, setStatus] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<Equipment | null>(null);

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
    if (category !== 'ALL') qs.set('category', category);
    if (status !== 'ALL') qs.set('status', status);

    api
      .get<PaginatedResponse<Equipment>>(`/equipment?${qs.toString()}`)
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.total_pages);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [page, limit, debouncedSearch, category, status]);

  const handleCategoryChange = (val: string) => {
    setCategory(val);
    setPage(1);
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
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Master Peralatan CNS-ATM</h1>
            <span className="rounded-full bg-sky-100 px-2.5 py-0.5 font-mono text-xs font-bold text-sky-800">
              {total.toLocaleString('id-ID')} Alat
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Mode tabel ringkas ber-halaman — siap menampung ribuan peralatan tetap ringan &amp; cepat.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadExcel('/reports/export/equipment.xlsx', { category, status })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-emerald-600" /> Excel
          </button>
          <Link
            to="/qr-labels"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <QrCode className="h-3.5 w-3.5 text-sky-600" /> Label QR
          </Link>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
              >
                <Upload className="h-3.5 w-3.5 text-sky-700" /> Import Excel
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#134074]"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah Alat
              </button>
            </>
          )}
        </div>
      </div>

      {/* Compact Filter Bar */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap gap-1">
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'COM', label: 'COM' },
              { id: 'NAV', label: 'NAV' },
              { id: 'SUR', label: 'SUR' },
              { id: 'ATM', label: 'ATM' },
              { id: 'SUP', label: 'SUP' },
            ].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => handleCategoryChange(c.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  category === c.id ? 'bg-[#0B2545] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
            >
              <option value="ALL">Semua Status</option>
              <option value="NORMAL">Normal / Serviceable</option>
              <option value="DEGRADED">Degraded</option>
              <option value="MAINTENANCE">Pemeliharaan</option>
              <option value="FAULT">Gangguan / U/S</option>
              <option value="DECOMMISSIONED">Tidak Aktif</option>
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari cepat kode, nama, S/N, lokasi..."
                className="w-60 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* High-Density Compact Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-3 py-2.5">Kode &amp; Nama Alat</th>
                <th className="px-3 py-2.5">Merk / Model / S/N</th>
                <th className="px-3 py-2.5">Lokasi</th>
                <th className="px-3 py-2.5">Beli / Pasang</th>
                <th className="px-3 py-2.5">Status &amp; PM</th>
                <th className="px-3 py-2.5 text-center">Log</th>
                <th className="px-3 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                    Memuat data peralatan...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                    Tidak ada peralatan sesuai filter yang dipilih.
                  </td>
                </tr>
              ) : (
                items.map((eq) => (
                  <tr key={eq.id} className="transition hover:bg-sky-50/40">
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {showBranchCol && eq.branch_code && (
                          <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                            {eq.branch_code}
                          </span>
                        )}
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
                        className="mt-0.5 block max-w-[260px] truncate text-xs font-semibold text-slate-800 hover:text-sky-700"
                        title={eq.name}
                      >
                        {eq.name}
                      </Link>
                    </td>
                    <td className="max-w-[200px] px-3 py-2">
                      <p className="truncate font-medium text-slate-800">
                        {eq.brand || '—'} {eq.model ? `• ${eq.model}` : ''}
                      </p>
                      <p className="truncate font-mono text-[10px] text-slate-400">
                        S/N: {eq.serial_number || '—'}
                      </p>
                    </td>
                    <td className="max-w-[180px] px-3 py-2">
                      <p className="truncate font-medium text-slate-700" title={eq.location}>
                        {eq.location}
                      </p>
                      <p className="truncate text-[10px] text-slate-400">{eq.unit_branch}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px] text-slate-600">
                      <p>B: {formatDate(eq.purchase_date)}</p>
                      <p>
                        P: {formatDate(eq.install_date)}{' '}
                        <span className="font-sans text-sky-700">({calcAgeString(eq.install_date || eq.purchase_date)})</span>
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <StatusBadge status={eq.status} />
                      {eq.next_pm_date && (
                        <p className="mt-0.5 font-mono text-[10px] text-slate-500">PM: {formatDate(eq.next_pm_date)}</p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-center">
                      <div className="inline-flex items-center gap-1">
                        <span
                          title="Pemeliharaan"
                          className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
                        >
                          <Wrench className="h-2.5 w-2.5 text-sky-600" />
                          {eq.maintenance_count || 0}
                        </span>
                        <span
                          title="Ganti Part"
                          className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
                        >
                          <Cpu className="h-2.5 w-2.5 text-indigo-600" />
                          {eq.replacement_count || 0}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-0.5">
                        <Link
                          to={`/equipment/${eq.id}`}
                          className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-700 hover:bg-sky-100"
                        >
                          <Eye className="h-3 w-3" /> Kartu
                        </Link>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(eq);
                              setModalOpen(true);
                            }}
                            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            title="Edit Alat"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDelete(eq)}
                            className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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
          label="peralatan"
        />
      </div>

      <EquipmentFormModal open={modalOpen} onClose={() => setModalOpen(false)} editing={editing} onSaved={() => load()} />
      <ImportExcelModal open={importOpen} entity="equipment" onClose={() => setImportOpen(false)} onImported={() => load()} />
    </div>
  );
}

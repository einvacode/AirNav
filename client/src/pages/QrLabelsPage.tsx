import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { Printer, QrCode, Search, CheckSquare, Square } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Equipment, PaginatedResponse } from '../types';
import { formatDate } from '../lib/constants';
import { CategoryBadge } from '../components/Badges';
import { Pagination } from '../components/Pagination';

export function QrLabelsPage() {
  const navigate = useNavigate();
  const { settings } = useAuth();
  const [items, setItems] = useState<Equipment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(18);
  const [totalPages, setTotalPages] = useState(1);
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [selected, setSelected] = useState<number[]>([]);
  const [qrMap, setQrMap] = useState<Record<number, string>>({});
  const [scanInput, setScanInput] = useState('');
  const [scanError, setScanError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (category !== 'ALL') qs.set('category', category);
    if (debouncedSearch) qs.set('search', debouncedSearch);

    api
      .get<PaginatedResponse<Equipment>>(`/equipment?${qs.toString()}`)
      .then(async (res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.total_pages);
        setSelected(res.items.map((e) => e.id));

        // Generate QR images ONLY for the current page (max 18 items -> instant even with 10,000 equipment!)
        const nextMap: Record<number, string> = {};
        await Promise.all(
          res.items.map(async (eq) => {
            const url = `${window.location.origin}/equipment/${eq.id}`;
            nextMap[eq.id] = await QRCode.toDataURL(url, {
              width: 180,
              margin: 1,
              color: { dark: '#0B2545', light: '#FFFFFF' },
            });
          })
        );
        if (!cancelled) setQrMap(nextMap);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [page, limit, category, debouncedSearch]);

  const toggle = (id: number) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleScanLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setScanError('');
    if (!scanInput.trim()) return;
    try {
      const eq = await api.get<Equipment>(`/equipment/lookup?q=${encodeURIComponent(scanInput.trim())}`);
      navigate(`/equipment/${eq.id}`);
    } catch (err: any) {
      setScanError(err.message || 'Peralatan tidak ditemukan.');
    }
  };

  const selectedItems = items.filter((e) => selected.includes(e.id));

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">QR Code Aset &amp; Cetak Label Stiker</h1>
          <p className="text-xs text-slate-500">
            Menampilkan 18 label per halaman agar ringan walau peralatan mencapai ribuan unit.
          </p>
        </div>
        <button
          type="button"
          disabled={selectedItems.length === 0}
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074] disabled:opacity-50"
        >
          <Printer className="h-4 w-4" />
          Cetak {selectedItems.length} Label di Halaman Ini
        </button>
      </div>

      {/* Scanner Box */}
      <div className="no-print rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <QrCode className="h-4 w-4 text-sky-600" />
          Scan QR / Barcode Scanner / Cari Cepat Kode Alat
        </div>
        <form onSubmit={handleScanLookup} className="mt-2.5 flex flex-wrap gap-2">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Scan QR / Ketik Kode Alat / S/N / No. BMN..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 font-mono text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
          <button type="submit" className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700">
            Buka Kartu Alat
          </button>
        </form>
        {scanError && <p className="mt-1.5 text-xs font-semibold text-rose-600">{scanError}</p>}
      </div>

      {/* Filter & Selection Bar */}
      <div className="no-print space-y-3 rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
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
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter daftar label (kode, nama, lokasi)..."
              className="w-64 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button type="button" onClick={() => setSelected(items.map((e) => e.id))} className="font-semibold text-sky-600 hover:underline">
              Pilih Halaman Ini
            </button>
            <span className="text-slate-300">|</span>
            <button type="button" onClick={() => setSelected([])} className="font-semibold text-slate-500 hover:underline">
              Kosongkan
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {items.map((eq) => {
            const active = selected.includes(eq.id);
            return (
              <button
                key={eq.id}
                type="button"
                onClick={() => toggle(eq.id)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                  active ? 'border-sky-500 bg-sky-50 text-sky-900' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {active ? <CheckSquare className="h-3 w-3 text-sky-600" /> : <Square className="h-3 w-3 text-slate-400" />}
                <span className="font-mono font-bold">{eq.code}</span>
              </button>
            );
          })}
        </div>

        <div className="-mx-3.5 -mb-3.5 overflow-hidden rounded-b-xl">
          <Pagination page={page} limit={limit} total={total} totalPages={totalPages} onPageChange={setPage} label="alat" />
        </div>
      </div>

      {/* Printable Label Grid */}
      {loading ? (
        <div className="rounded-xl bg-white p-8 text-center text-xs text-slate-500">Menyiapkan QR Code...</div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {selectedItems.map((eq) => (
            <div key={eq.id} className="qr-label-card flex items-center gap-3.5 rounded-xl border-2 border-[#0B2545] bg-white p-3.5 shadow-xs">
              {qrMap[eq.id] && <img src={qrMap[eq.id]} alt={`QR ${eq.code}`} className="h-24 w-24 shrink-0" />}
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {settings.company_logo && (
                      <img src={`/uploads/${settings.company_logo}`} alt="Logo" className="h-4 w-4 shrink-0 object-contain" />
                    )}
                    <span className="truncate text-[9px] font-extrabold uppercase tracking-wider text-sky-700">
                      {settings.org_name || 'AIRNAV INDONESIA'}
                    </span>
                  </div>
                  <CategoryBadge category={eq.category} />
                </div>
                <p className="font-mono text-sm font-extrabold text-[#0B2545]">{eq.code}</p>
                <p className="line-clamp-2 text-[11px] font-bold leading-snug text-slate-900">{eq.name}</p>
                <p className="truncate font-mono text-[10px] text-slate-600">S/N: {eq.serial_number || '-'}</p>
                <p className="truncate text-[10px] text-slate-500">{eq.location}</p>
                <p className="font-mono text-[9px] text-slate-400">Pasang: {formatDate(eq.install_date)}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

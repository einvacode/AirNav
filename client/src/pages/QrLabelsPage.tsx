import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { Printer, QrCode, Search, CheckSquare, Square } from 'lucide-react';
import { api } from '../lib/api';
import type { Equipment } from '../types';
import { formatDate } from '../lib/constants';
import { CategoryBadge } from '../components/Badges';

export function QrLabelsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Equipment[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [qrMap, setQrMap] = useState<Record<number, string>>({});
  const [scanInput, setScanInput] = useState('');
  const [scanError, setScanError] = useState('');

  useEffect(() => {
    api.get<Equipment[]>('/equipment').then(async (list) => {
      setItems(list);
      setSelected(list.map((e) => e.id));
      const map: Record<number, string> = {};
      for (const eq of list) {
        const url = `${window.location.origin}/equipment/${eq.id}`;
        map[eq.id] = await QRCode.toDataURL(url, {
          width: 220,
          margin: 1,
          color: { dark: '#0B2545', light: '#FFFFFF' },
        });
      }
      setQrMap(map);
    });
  }, []);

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
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            QR Code Aset &amp; Cetak Label Stiker
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Cetak label QR Code untuk ditempel di peralatan/rak atau scan kode untuk langsung membuka kartu riwayat.
          </p>
        </div>
        <button
          type="button"
          disabled={selectedItems.length === 0}
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0B2545] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#134074] disabled:opacity-50"
        >
          <Printer className="h-4 w-4" />
          Cetak {selectedItems.length} Label QR
        </button>
      </div>

      {/* Scanner / USB Barcode Reader Box */}
      <div className="no-print rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <QrCode className="h-4 w-4 text-sky-600" />
          Scan QR / Barcode Scanner / Cari Cepat Kode Alat
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Arahkan kursor ke kolom di bawah lalu scan dengan barcode/QR scanner, atau ketik Kode Alat / Serial Number / No. BMN.
        </p>
        <form onSubmit={handleScanLookup} className="mt-3 flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Contoh: COM-VHF-001, RS-4200-883412, atau paste URL hasil scan QR..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 font-mono text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-sky-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-sky-700"
          >
            Buka Kartu Riwayat
          </button>
        </form>
        {scanError && <p className="mt-2 text-xs font-semibold text-rose-600">{scanError}</p>}
      </div>

      {/* Selection Bar */}
      <div className="no-print rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-xs font-bold text-slate-700">Pilih Peralatan yang Akan Dicetak ({selected.length}/{items.length})</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setSelected(items.map((e) => e.id))}
              className="text-xs font-semibold text-sky-600 hover:underline"
            >
              Pilih Semua
            </button>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              onClick={() => setSelected([])}
              className="text-xs font-semibold text-slate-500 hover:underline"
            >
              Kosongkan
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {items.map((eq) => {
            const active = selected.includes(eq.id);
            return (
              <button
                key={eq.id}
                type="button"
                onClick={() => toggle(eq.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-sky-500 bg-sky-50 text-sky-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {active ? <CheckSquare className="h-3.5 w-3.5 text-sky-600" /> : <Square className="h-3.5 w-3.5 text-slate-400" />}
                <span className="font-mono font-bold">{eq.code}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Printable Label Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {selectedItems.map((eq) => (
          <div
            key={eq.id}
            className="qr-label-card flex items-center gap-4 rounded-xl border-2 border-[#0B2545] bg-white p-4 shadow-xs"
          >
            {qrMap[eq.id] && (
              <img src={qrMap[eq.id]} alt={`QR ${eq.code}`} className="h-28 w-28 shrink-0" />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] font-extrabold uppercase tracking-wider text-sky-700">
                  AIRNAV INDONESIA
                </span>
                <CategoryBadge category={eq.category} />
              </div>
              <p className="font-mono text-base font-extrabold text-[#0B2545]">{eq.code}</p>
              <p className="line-clamp-2 text-xs font-bold leading-snug text-slate-900">{eq.name}</p>
              <p className="truncate font-mono text-[10px] text-slate-600">S/N: {eq.serial_number || '-'}</p>
              <p className="truncate text-[10px] text-slate-500">{eq.location}</p>
              <p className="font-mono text-[9px] text-slate-400">Pasang: {formatDate(eq.install_date)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { api } from '../lib/api';
import type { EquipmentOption } from '../types';
import { CategoryBadge } from './Badges';

interface Props {
  value: string;
  onChange: (equipmentId: string, option?: EquipmentOption) => void;
  placeholder?: string;
  required?: boolean;
}

export function EquipmentPicker({
  value,
  onChange,
  placeholder = 'Ketik kode alat, nama, S/N, atau lokasi untuk mencari...',
  required = false,
}: Props) {
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<EquipmentOption[]>([]);
  const [selected, setSelected] = useState<EquipmentOption | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .get<EquipmentOption[]>(`/equipment/options?search=${encodeURIComponent(query.trim())}&limit=30`)
        .then((rows) => {
          setOptions(rows);
          if (value && !selected) {
            const match = rows.find((r) => String(r.id) === String(value));
            if (match) setSelected(match);
          }
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!value) setSelected(null);
  }, [value]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div ref={wrapRef} className="relative">
      {/* Hidden required validator */}
      {required && (
        <input
          tabIndex={-1}
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute inset-0 h-0 w-0 opacity-0"
        />
      )}

      {selected ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-300 bg-sky-50/70 px-3 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <CategoryBadge category={selected.category} />
            <span className="font-mono font-bold text-[#0B2545]">{selected.code}</span>
            <span className="truncate font-semibold text-slate-800">{selected.name}</span>
            <span className="hidden truncate text-[11px] text-slate-500 sm:inline">• {selected.location}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelected(null);
              setQuery('');
              onChange('');
              setOpen(true);
            }}
            className="rounded p-0.5 text-slate-500 hover:bg-white hover:text-slate-800"
            title="Ganti pilihan alat"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder={placeholder}
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs focus:border-sky-500 focus:outline-none"
          />
        </div>
      )}

      {open && !selected && (
        <div className="absolute z-40 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
          {loading ? (
            <div className="px-3 py-3 text-center text-xs text-slate-400">Mencari peralatan...</div>
          ) : options.length === 0 ? (
            <div className="px-3 py-3 text-center text-xs text-slate-400">Tidak ada peralatan yang cocok.</div>
          ) : (
            options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setSelected(opt);
                  setOpen(false);
                  onChange(String(opt.id), opt);
                }}
                className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs last:border-0 hover:bg-sky-50"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {opt.branch_code && (
                      <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[9px] font-bold text-sky-300">
                        {opt.branch_code}
                      </span>
                    )}
                    <CategoryBadge category={opt.category} />
                    <span className="font-mono font-bold text-[#0B2545]">{opt.code}</span>
                    <span className="truncate font-semibold text-slate-800">{opt.name}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[10px] text-slate-500">{opt.location}</p>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

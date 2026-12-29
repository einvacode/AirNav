import { Cpu, Plus, Trash2 } from 'lucide-react';
import type { PartDisposition, PartReason, SparePart } from '../types';
import { DURABILITY_PRESETS } from '../lib/constants';

export interface InlinePartDraft {
  uid: string;
  spare_part_id: string;
  part_name: string;
  part_brand: string;
  part_number: string;
  quantity: string;
  unit: string;
  old_serial_number: string;
  new_serial_number: string;
  reason: PartReason;
  old_part_disposition: PartDisposition;
  expected_life_days: string;
  reminder_before_days: string;
  durability_notes: string;
  notes: string;
}

export function createEmptyPartDraft(defaultReason: PartReason = 'RUSAK'): InlinePartDraft {
  return {
    uid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    spare_part_id: '',
    part_name: '',
    part_brand: '',
    part_number: '',
    quantity: '1',
    unit: 'Unit',
    old_serial_number: '',
    new_serial_number: '',
    reason: defaultReason,
    old_part_disposition: 'DISIMPAN',
    expected_life_days: '365',
    reminder_before_days: '30',
    durability_notes: '',
    notes: '',
  };
}

export function serializePartDrafts(items: InlinePartDraft[]) {
  return items
    .filter((p) => p.part_name.trim() || p.spare_part_id)
    .map((p) => ({
      spare_part_id: p.spare_part_id ? Number(p.spare_part_id) : null,
      part_name: p.part_name.trim(),
      part_brand: p.part_brand.trim(),
      part_number: p.part_number.trim(),
      quantity: Math.max(1, Number(p.quantity) || 1),
      unit: p.unit || 'Unit',
      old_serial_number: p.old_serial_number.trim(),
      new_serial_number: p.new_serial_number.trim(),
      reason: p.reason,
      old_part_disposition: p.old_part_disposition,
      expected_life_days: Number(p.expected_life_days) || 0,
      reminder_before_days: Number(p.reminder_before_days) || 30,
      durability_notes: p.durability_notes.trim(),
      notes: p.notes.trim(),
    }));
}

interface Props {
  items: InlinePartDraft[];
  onChange: (next: InlinePartDraft[]) => void;
  spareParts: SparePart[];
  defaultReason?: PartReason;
}

export function MultiPartReplacementInput({
  items,
  onChange,
  spareParts,
  defaultReason = 'RUSAK',
}: Props) {
  const addRow = () => {
    onChange([...items, createEmptyPartDraft(defaultReason)]);
  };

  const removeRow = (uid: string) => {
    onChange(items.filter((i) => i.uid !== uid));
  };

  const updateRow = (uid: string, patch: Partial<InlinePartDraft>) => {
    onChange(items.map((i) => (i.uid === uid ? { ...i, ...patch } : i)));
  };

  const handleSelectSpare = (uid: string, spareId: string) => {
    const sp = spareParts.find((x) => String(x.id) === spareId);
    if (!sp) {
      updateRow(uid, { spare_part_id: '' });
      return;
    }
    updateRow(uid, {
      spare_part_id: spareId,
      part_name: sp.name,
      part_brand: sp.brand || '',
      part_number: sp.part_number,
      unit: sp.unit || 'Unit',
      expected_life_days: sp.expected_life_days ? String(sp.expected_life_days) : '0',
      reminder_before_days: sp.reminder_before_days ? String(sp.reminder_before_days) : '30',
      durability_notes: sp.durability_notes || '',
    });
  };

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-indigo-700" />
          <div>
            <p className="text-xs font-bold text-indigo-950">
              Pergantian Part / Modul pada Pekerjaan Ini ({items.length} Part)
            </p>
            <p className="text-[11px] text-indigo-800/80">
              Anda bisa menambahkan lebih dari satu part sekaligus. Stok gudang otomatis terpotong jika memilih dari stok.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
        >
          <Plus className="h-3.5 w-3.5" /> Tambah Part
        </button>
      </div>

      {items.length > 0 && (
        <div className="mt-3.5 space-y-3">
          {items.map((item, idx) => (
            <div key={item.uid} className="rounded-xl border border-indigo-200/80 bg-white p-3.5 shadow-2xs">
              <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-800">
                  Part #{idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => removeRow(item.uid)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Hapus Part
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6">
                <div className="sm:col-span-6">
                  <select
                    value={item.spare_part_id}
                    onChange={(e) => handleSelectSpare(item.uid, e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                  >
                    <option value="">— Pilih dari Stok Gudang (otomatis potong stok) atau isi manual di bawah —</option>
                    {spareParts.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        [{sp.part_code}] {sp.name} ({sp.brand || '-'}) — Stok: {sp.stock_qty} {sp.unit}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">Nama Part / Modul *</label>
                  <input
                    required
                    value={item.part_name}
                    onChange={(e) => updateRow(item.uid, { part_name: e.target.value })}
                    placeholder="Contoh: Cooling Fan, Baterai VRLA, Filter Oli"
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">Merek Part</label>
                  <input
                    value={item.part_brand}
                    onChange={(e) => updateRow(item.uid, { part_brand: e.target.value })}
                    placeholder="Merek"
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">Qty</label>
                  <input
                    type="number"
                    min="1"
                    value={item.quantity}
                    onChange={(e) => updateRow(item.uid, { quantity: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">Part Number (P/N)</label>
                  <input
                    value={item.part_number}
                    onChange={(e) => updateRow(item.uid, { part_number: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">S/N Part Lama</label>
                  <input
                    value={item.old_serial_number}
                    onChange={(e) => updateRow(item.uid, { old_serial_number: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">S/N Part Baru</label>
                  <input
                    value={item.new_serial_number}
                    onChange={(e) => updateRow(item.uid, { new_serial_number: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">Alasan</label>
                  <select
                    value={item.reason}
                    onChange={(e) => updateRow(item.uid, { reason: e.target.value as PartReason })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="RUSAK">Rusak / Fault</option>
                    <option value="UMUR_PAKAI">Umur Pakai Habis</option>
                    <option value="PREVENTIVE">Preventive</option>
                    <option value="UPGRADE">Upgrade</option>
                    <option value="LAINNYA">Lainnya</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">Disposisi Part Lama</label>
                  <select
                    value={item.old_part_disposition}
                    onChange={(e) => updateRow(item.uid, { old_part_disposition: e.target.value as PartDisposition })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="DISIMPAN">Disimpan di Gudang</option>
                    <option value="KIRIM_REPAIR">Kirim Repair Vendor</option>
                    <option value="KALIBRASI">Kirim Kalibrasi</option>
                    <option value="SCRAP">Scrap / Afkir</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                    Usia Pakai (Hari) / Reminder
                  </label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min="0"
                      value={item.expected_life_days}
                      onChange={(e) => updateRow(item.uid, { expected_life_days: e.target.value })}
                      title="Rata-rata usia pakai dalam hari (365 = 1 tahun, 0 = tidak dipantau)"
                      className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs"
                    />
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value !== '') updateRow(item.uid, { expected_life_days: e.target.value });
                      }}
                      className="rounded-lg border border-slate-200 bg-amber-50 px-1.5 py-1.5 text-[10px] font-bold text-amber-900"
                    >
                      <option value="">Preset</option>
                      {DURABILITY_PRESETS.map((p) => (
                        <option key={p.days} value={p.days}>
                          {p.label.split(' (')[0]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="sm:col-span-6">
                  <input
                    value={item.durability_notes}
                    onChange={(e) => updateRow(item.uid, { durability_notes: e.target.value })}
                    placeholder="Catatan durability / keterangan part ini (opsional, misal: rata-rata usia pakai 1 thn, ganti sebelum rusak)"
                    className="w-full rounded-lg border border-slate-200 bg-amber-50/40 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={addRow}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-indigo-300 bg-white/80 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
          >
            <Plus className="h-3.5 w-3.5" /> + Tambah Part Lainnya
          </button>
        </div>
      )}
    </div>
  );
}

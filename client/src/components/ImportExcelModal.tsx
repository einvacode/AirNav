import React, { useEffect, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Modal } from './Modal';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export type ImportEntityType = 'equipment' | 'spare_parts' | 'test_equipment' | 'pm_schedules';

interface PreviewRow {
  rowNumber: number;
  action: 'INSERT' | 'UPDATE' | 'SKIP' | 'ERROR';
  error: string;
  summary: {
    col1: string;
    col2: string;
    col3: string;
    col4: string;
    col5: string;
  };
}

interface PreviewResponse {
  entity: ImportEntityType;
  label: string;
  filename: string;
  duplicate_mode: 'skip' | 'update';
  total_rows: number;
  insert_count: number;
  update_count: number;
  skip_count: number;
  error_count: number;
  preview_rows: PreviewRow[];
  errors: Array<{ rowNumber: number; key: string; message: string }>;
}

interface CommitResponse {
  ok: boolean;
  entity: ImportEntityType;
  label: string;
  filename: string;
  inserted: number;
  updated: number;
  skipped: number;
  error_count: number;
}

const ENTITY_META: Record<
  ImportEntityType,
  {
    title: string;
    subtitle: string;
    headers: [string, string, string, string, string];
    supportsBranchSelect: boolean;
  }
> = {
  equipment: {
    title: 'Import Massal Peralatan CNS-ATM',
    subtitle: 'Unggah file Excel (.xlsx) atau CSV untuk menambahkan/memperbarui puluhan hingga ribuan alat sekaligus.',
    headers: ['Kode Alat', 'Nama Peralatan', 'Kategori', 'Lokasi', 'Cabang'],
    supportsBranchSelect: true,
  },
  spare_parts: {
    title: 'Import Massal Spare Part & Stok Gudang AMO',
    subtitle: 'Unggah daftar spare part beserta stok awal, batas minimum, durability, Batch/Lot, dan status Tag AMO.',
    headers: ['Kode Part', 'Nama Spare Part', 'Stok', 'Tag AMO', 'Cabang'],
    supportsBranchSelect: true,
  },
  test_equipment: {
    title: 'Import Massal Alat Ukur & Kalibrasi',
    subtitle: 'Unggah daftar alat ukur lab/lapangan beserta nomor sertifikat dan tanggal jatuh tempo kalibrasi.',
    headers: ['Kode Alat Ukur', 'Nama Alat Ukur', 'Kategori', 'Kalibrasi s/d', 'Cabang'],
    supportsBranchSelect: true,
  },
  pm_schedules: {
    title: 'Import Massal Jadwal PM Berkala',
    subtitle: 'Unggah jadwal Preventive Maintenance berkala berdasarkan Kode Alat yang sudah terdaftar.',
    headers: ['Kode Alat', 'Judul Jadwal PM', 'Frekuensi', 'Jatuh Tempo', 'Cabang'],
    supportsBranchSelect: false,
  },
};

export function ImportExcelModal({
  open,
  entity,
  onClose,
  onImported,
}: {
  open: boolean;
  entity: ImportEntityType;
  onClose: () => void;
  onImported: () => void;
}) {
  const { isHq, branches, activeBranchId } = useAuth();
  const meta = ENTITY_META[entity];
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('skip');
  const pickDefaultBranchId = () => {
    if (activeBranchId && activeBranchId !== 'ALL') return activeBranchId;
    if (entity === 'spare_parts') {
      const central = branches.find((b) => Number(b.is_central_warehouse) === 1 || b.code === 'HQ');
      if (central) return String(central.id);
    }
    const operational = branches.find((b) => Number(b.is_central_warehouse) !== 1);
    return operational ? String(operational.id) : branches[0] ? String(branches[0].id) : '';
  };

  const [targetBranchId, setTargetBranchId] = useState<string>(pickDefaultBranchId);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [result, setResult] = useState<CommitResponse | null>(null);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    if (open) {
      setFile(null);
      setPreview(null);
      setResult(null);
      setError('');
      setDuplicateMode('skip');
      setTargetBranchId(pickDefaultBranchId());
    }
  }, [open, entity, activeBranchId, branches]);

  const runPreview = async (selectedFile: File, dupMode: 'skip' | 'update', branchIdVal: string) => {
    setPreviewing(true);
    setError('');
    setResult(null);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('duplicate_mode', dupMode);
      if (isHq && meta.supportsBranchSelect && branchIdVal) {
        fd.append('branch_id', branchIdVal);
      }
      const data = await api.post<PreviewResponse>(`/imports/preview/${entity}`, fd);
      setPreview(data);
    } catch (err: any) {
      setPreview(null);
      setError(err.message || 'Gagal memvalidasi file.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleFileSelected = (f: File | null) => {
    if (!f) return;
    const lower = f.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) {
      setError('Format file harus Excel (.xlsx) atau CSV (.csv).');
      return;
    }
    setFile(f);
    runPreview(f, duplicateMode, targetBranchId);
  };

  const handleDuplicateChange = (mode: 'skip' | 'update') => {
    setDuplicateMode(mode);
    if (file) runPreview(file, mode, targetBranchId);
  };

  const handleBranchChange = (bId: string) => {
    setTargetBranchId(bId);
    if (file) runPreview(file, duplicateMode, bId);
  };

  const handleCommit = async () => {
    if (!file) return;
    setCommitting(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('duplicate_mode', duplicateMode);
      if (isHq && meta.supportsBranchSelect && targetBranchId) {
        fd.append('branch_id', targetBranchId);
      }
      const res = await api.post<CommitResponse>(`/imports/commit/${entity}`, fd);
      setResult(res);
      onImported();
    } catch (err: any) {
      setError(err.message || 'Gagal menyimpan data import.');
    } finally {
      setCommitting(false);
    }
  };

  const executableCount = preview ? preview.insert_count + preview.update_count : 0;

  return (
    <Modal open={open} onClose={onClose} title={meta.title} subtitle={meta.subtitle} size="xl">
      <div className="space-y-4">

        {/* Step 1: Download Template */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B2545] text-sky-300">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#0B2545]">1. Unduh Template Excel Resmi (Disarankan)</p>
              <p className="text-[11px] text-slate-600">
                Sudah dilengkapi 2 baris contoh &amp; sheet <b>Panduan Pengisian</b>. Mendukung file <b>.xlsx</b> dan <b>.csv</b> (maks. 5.000 baris).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => downloadExcel(`/imports/template/${entity}.xlsx`)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
          >
            <Download className="h-3.5 w-3.5" /> Unduh Template (.xlsx)
          </button>
        </div>

        {/* Step 2: Options & File Dropzone */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <label className="mb-1.5 block text-[11px] font-bold text-slate-700">
              Jika Kode Data Sudah Terdaftar (Duplikat):
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleDuplicateChange('skip')}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  duplicateMode === 'skip'
                    ? 'bg-[#0B2545] text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >
                Lewati (Aman)
              </button>
              <button
                type="button"
                onClick={() => handleDuplicateChange('update')}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  duplicateMode === 'update'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >
                Perbarui Data
              </button>
            </div>
          </div>

          {isHq && meta.supportsBranchSelect ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <label className="mb-1.5 block text-[11px] font-bold text-slate-700">
                Cabang Default (jika kolom Kode Cabang kosong):
              </label>
              <select
                value={targetBranchId}
                onChange={(e) => handleBranchChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-sky-500 focus:outline-none"
              >
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {Number(b.is_central_warehouse) === 1 ? `🏢 [${b.code}] ${b.name} (Gudang Pusat)` : `[${b.code}] ${b.name}`}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-[11px] text-slate-600">
              <span>
                {meta.supportsBranchSelect
                  ? 'Semua data yang diimpor otomatis masuk ke lokasi cabang Anda sesuai hak akses Multi-Tenant.'
                  : 'Cabang jadwal PM otomatis mengikuti lokasi cabang dari masing-masing Kode Alat.'}
              </span>
            </div>
          )}
        </div>

        {/* File Picker / Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) handleFileSelected(dropped);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
            dragOver
              ? 'border-sky-500 bg-sky-50'
              : file
                ? 'border-emerald-300 bg-emerald-50/40'
                : 'border-slate-300 bg-white hover:border-sky-400 hover:bg-slate-50'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0] || null;
              e.target.value = '';
              handleFileSelected(picked);
            }}
          />
          {previewing ? (
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-700">
              <Loader2 className="h-5 w-5 animate-spin" />
              Memeriksa &amp; memvalidasi isi file...
            </div>
          ) : (
            <>
              <Upload className={`mb-1.5 h-6 w-6 ${file ? 'text-emerald-600' : 'text-slate-400'}`} />
              <p className="text-xs font-bold text-slate-800">
                {file ? `File terpilih: ${file.name} (${(file.size / 1024).toFixed(1)} KB)` : '2. Klik atau Tarik File Excel (.xlsx) / CSV ke Sini'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {file ? 'Klik lagi untuk mengganti file' : 'Sistem akan memvalidasi setiap baris terlebih dahulu sebelum menyimpan ke database.'}
              </p>
            </>
          )}
        </div>

        {/* Error Message */}
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Commit Result Banner */}
        {result && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div className="text-xs text-emerald-900">
                <p className="font-extrabold">Import Berhasil Disimpan &amp; Tercatat di Audit Trail!</p>
                <p className="mt-1">
                  File <b>{result.filename}</b>: <b>{result.inserted}</b> data baru ditambahkan,{' '}
                  <b>{result.updated}</b> data diperbarui, <b>{result.skipped}</b> dilewati
                  {result.error_count > 0 ? `, dan ${result.error_count} baris gagal validasi diabaikan.` : '.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Preview & Validation Summary */}
        {preview && !result && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-center">
                <p className="text-[10px] font-bold tracking-wide text-emerald-700 uppercase">Tambah Baru</p>
                <p className="font-mono text-lg font-extrabold text-emerald-800">{preview.insert_count}</p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-2.5 text-center">
                <p className="text-[10px] font-bold tracking-wide text-sky-700 uppercase">Perbarui</p>
                <p className="font-mono text-lg font-extrabold text-sky-800">{preview.update_count}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-center">
                <p className="text-[10px] font-bold tracking-wide text-slate-600 uppercase">Dilewati</p>
                <p className="font-mono text-lg font-extrabold text-slate-700">{preview.skip_count}</p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 text-center">
                <p className="text-[10px] font-bold tracking-wide text-rose-700 uppercase">Bermasalah</p>
                <p className="font-mono text-lg font-extrabold text-rose-800">{preview.error_count}</p>
              </div>
            </div>

            {preview.error_count > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Terdapat <b>{preview.error_count}</b> baris bermasalah (ditandai merah). Baris valid tetap bisa diimpor, atau perbaiki file Anda lalu unggah ulang.
                </span>
              </div>
            )}

            <div className="max-h-64 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[10.5px] font-bold text-slate-600 uppercase">
                  <tr>
                    <th className="px-2.5 py-2">Baris</th>
                    <th className="px-2.5 py-2">Aksi</th>
                    <th className="px-2.5 py-2">{meta.headers[0]}</th>
                    <th className="px-2.5 py-2">{meta.headers[1]}</th>
                    <th className="px-2.5 py-2">{meta.headers[2]}</th>
                    <th className="px-2.5 py-2">{meta.headers[3]}</th>
                    <th className="px-2.5 py-2">{meta.headers[4]}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.preview_rows.map((r) => (
                    <tr
                      key={r.rowNumber}
                      className={r.action === 'ERROR' ? 'bg-rose-50/70' : r.action === 'SKIP' ? 'bg-slate-50/70 text-slate-400' : 'bg-white'}
                    >
                      <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-500">#{r.rowNumber}</td>
                      <td className="px-2.5 py-1.5">
                        <span
                          className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                            r.action === 'INSERT'
                              ? 'bg-emerald-100 text-emerald-800'
                              : r.action === 'UPDATE'
                                ? 'bg-sky-100 text-sky-800'
                                : r.action === 'SKIP'
                                  ? 'bg-slate-200 text-slate-600'
                                  : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {r.action === 'INSERT'
                            ? 'BARU'
                            : r.action === 'UPDATE'
                              ? 'UPDATE'
                              : r.action === 'SKIP'
                                ? 'LEWATI'
                                : 'ERROR'}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-800">{r.summary.col1 || '-'}</td>
                      <td className="max-w-[200px] truncate px-2.5 py-1.5">
                        <div className="truncate font-medium text-slate-800">{r.summary.col2 || '-'}</div>
                        {r.error && <div className="mt-0.5 text-[10.5px] font-semibold text-rose-700">{r.error}</div>}
                      </td>
                      <td className="px-2.5 py-1.5">{r.summary.col3}</td>
                      <td className="max-w-[140px] truncate px-2.5 py-1.5">{r.summary.col4}</td>
                      <td className="px-2.5 py-1.5 font-mono text-[11px]">{r.summary.col5}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.total_rows > 100 && (
              <p className="text-[11px] text-slate-500">
                Menampilkan 100 baris pertama dari total <b>{preview.total_rows.toLocaleString('id-ID')}</b> baris di file.
              </p>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
          {file && !result && (
            <button
              type="button"
              onClick={() => runPreview(file, duplicateMode, targetBranchId)}
              disabled={previewing || committing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${previewing ? 'animate-spin' : ''}`} /> Validasi Ulang
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {result ? 'Tutup' : 'Batal'}
          </button>
          {!result && (
            <button
              type="button"
              disabled={!file || previewing || committing || executableCount === 0}
              onClick={handleCommit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#134074] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {committing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Mengimpor Data...
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5" /> Impor {executableCount.toLocaleString('id-ID')} Data Sekarang
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

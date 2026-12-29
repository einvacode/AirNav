import React, { useEffect, useState } from 'react';
import {
  CloudDownload,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Power,
  Terminal,
} from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatBytes, formatDateTime } from '../lib/constants';

interface BackupStatus {
  hostname: string;
  db_size: number;
  counts: {
    users: number;
    equipment: number;
    maintenance_logs: number;
    part_replacements: number;
    spare_parts: number;
    pm_schedules: number;
    attachments: number;
  };
  local_backups: { filename: string; size: number; created_at: string }[];
  github: {
    repo: string;
    default_repo?: string;
    branch: string;
    last_code_pull_at: string | null;
    last_code_commit?: string | null;
  };
}

interface UpdateJobStatus {
  status: 'idle' | 'running' | 'restarting' | 'done' | 'error';
  job_id: string | null;
  step: string;
  step_label: string;
  progress: number;
  started_at: string | null;
  finished_at: string | null;
  files_updated: number;
  npm_server_ran: boolean;
  npm_client_ran: boolean;
  built: boolean;
  will_restart: boolean;
  safety_backup: string | null;
  message: string;
  error: string | null;
  logs: string[];
  boot_id: string;
  platform: string;
}

interface UpdateCheckInfo {
  repo: string;
  branch: string;
  short_sha: string;
  message: string;
  date: string | null;
  author: string;
  html_url: string;
  current_sha: string | null;
  has_update: boolean;
}

export function BackupSyncPage() {
  const { isHqAdmin } = useAuth();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [loading, setLoading] = useState(true);

  // 1-Click Public Update state
  const [updateJob, setUpdateJob] = useState<UpdateJobStatus | null>(null);
  const [waitingReconnect, setWaitingReconnect] = useState(false);
  const [prevBootId, setPrevBootId] = useState<string>('');
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckInfo | null>(null);

  // Local restore upload
  const [restoreFile, setRestoreFile] = useState<File | null>(null);

  // Feedback
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const flash = (text: string, isError = false) => {
    if (isError) {
      setErr(text);
      setMsg('');
    } else {
      setMsg(text);
      setErr('');
    }
  };

  const loadStatus = async () => {
    setLoading(true);
    try {
      const data = await api.get<BackupStatus>('/backup/status');
      setStatus(data);
    } catch (e: any) {
      flash(e.message || 'Gagal memuat status backup.', true);
    } finally {
      setLoading(false);
    }
  };

  const loadUpdateJob = async () => {
    try {
      const job = await api.get<UpdateJobStatus>('/backup/github/update-status');
      setUpdateJob(job);
      if (job.boot_id && !prevBootId) setPrevBootId(job.boot_id);
      return job;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (isHqAdmin) {
      loadStatus();
      loadUpdateJob();
    } else {
      setLoading(false);
    }
  }, [isHqAdmin]);

  // Poll live progress while background app update is running
  useEffect(() => {
    if (!isHqAdmin) return;
    if (!updateJob || (updateJob.status !== 'running' && updateJob.status !== 'restarting')) return;
    if (waitingReconnect) return;

    const timer = window.setInterval(async () => {
      try {
        const job = await api.get<UpdateJobStatus>('/backup/github/update-status');
        setUpdateJob(job);
        if (job.status === 'restarting') {
          setPrevBootId(job.boot_id || prevBootId);
          setWaitingReconnect(true);
          setBusy('server-restarting');
        } else if (job.status === 'done') {
          setBusy('');
          flash(job.message || 'Update aplikasi selesai.');
          loadStatus();
        } else if (job.status === 'error') {
          setBusy('');
          flash(job.error || 'Update aplikasi gagal.', true);
        }
      } catch {
        setWaitingReconnect(true);
        setBusy('server-restarting');
      }
    }, 1500);

    return () => window.clearInterval(timer);
  }, [isHqAdmin, updateJob?.status, waitingReconnect, prevBootId]);

  // Poll /api/health until the newly restarted Node.js process (new boot_id) comes online, then reload page
  useEffect(() => {
    if (!waitingReconnect) return;
    let cancelled = false;
    let attempts = 0;

    const timer = window.setInterval(async () => {
      if (cancelled) return;
      attempts += 1;
      try {
        const res = await fetch(`/api/health?_t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data?.status === 'ok' && (!prevBootId || data.boot_id !== prevBootId || attempts >= 15)) {
            window.clearInterval(timer);
            setWaitingReconnect(false);
            setBusy('');
            flash('Server berhasil direstart dengan versi terbaru! Memuat ulang halaman...');
            setTimeout(() => window.location.reload(), 900);
          }
        }
      } catch {
        // Still restarting
      }
      if (attempts > 60) {
        window.clearInterval(timer);
        setWaitingReconnect(false);
        setBusy('');
        flash('Server belum merespons dalam 90 detik. Cek "systemctl status sipal-airnav" di console server.', true);
      }
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [waitingReconnect, prevBootId]);

  if (!isHqAdmin) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" />
        <h2 className="mt-2 text-base font-bold text-slate-900">Akses Khusus Super Admin Pusat</h2>
        <p className="mt-1 text-xs text-slate-600">
          Menu Backup, Restore &amp; Update Aplikasi hanya dapat diakses oleh akun Super Admin Kantor Pusat.
        </p>
      </div>
    );
  }

  if (loading || !status) {
    return <div className="flex h-64 items-center justify-center text-sm text-slate-500">Memuat panel backup &amp; update...</div>;
  }

  const handleCheckUpdate = async () => {
    setBusy('gh-check-update');
    setErr('');
    try {
      const res = await api.get<UpdateCheckInfo>('/backup/github/check-update');
      setUpdateCheck(res);
      flash(
        res.has_update
          ? `Versi terbaru ditemukan (${res.short_sha}): "${res.message}". Siap 1-klik update!`
          : `Aplikasi sudah berada di versi terbaru (${res.short_sha} — "${res.message}").`
      );
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  const handleUpdateApp = async () => {
    if (
      !confirm(
        `Update aplikasi SIPAL AirNav sekarang?\n\n` +
          `• Database lokal (data/), lampiran (uploads/), dan .env TIDAK akan tertimpa.\n` +
          `• Safety backup lokal dibuat otomatis sebelum update.\n` +
          `• Layanan server akan otomatis restart & browser reload setelah selesai.`
      )
    ) {
      return;
    }
    setBusy('gh-pull-code');
    setMsg('');
    setErr('');
    try {
      const res = await api.post<{ started: boolean; message: string; job: UpdateJobStatus }>('/backup/github/pull-code', {
        run_build: true,
        auto_restart: true,
        force_npm_install: false,
      });
      if (res.job) {
        setUpdateJob(res.job);
        if (res.job.boot_id) setPrevBootId(res.job.boot_id);
      }
    } catch (e: any) {
      setBusy('');
      flash(e.message, true);
    }
  };

  const handleManualRestart = async () => {
    if (
      !confirm(
        'Restart layanan SIPAL AirNav sekarang?\n\nDatabase SQLite akan di-checkpoint aman terlebih dahulu, lalu server otomatis menyala kembali dalam beberapa detik.'
      )
    ) {
      return;
    }
    setBusy('server-restarting');
    setErr('');
    try {
      const res = await api.post<{ restarting: boolean; boot_id: string; message: string }>('/backup/server/restart');
      setPrevBootId(res.boot_id || prevBootId);
      setWaitingReconnect(true);
      flash(res.message);
    } catch (e: any) {
      setBusy('');
      flash(e.message, true);
    }
  };

  const handleCreateLocalSnap = async () => {
    setBusy('local-create');
    try {
      const res = await api.post<any>('/backup/local/create', { note: 'Snapshot manual dari menu Backup' });
      flash(`Snapshot lokal "${res.filename}" berhasil dibuat.`);
      await loadStatus();
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  const handleRestoreUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreFile) return;
    if (!confirm(`Restore seluruh database dari file "${restoreFile.name}"?\nBackup pengaman lokal akan dibuat otomatis terlebih dahulu.`)) {
      return;
    }
    setBusy('local-upload');
    try {
      const fd = new FormData();
      fd.append('file', restoreFile);
      const res = await api.post<any>('/backup/local/restore-upload', fd);
      setRestoreFile(null);
      flash(`${res.message} (Safety backup: ${res.safety_backup})`);
      await loadStatus();
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  const handleRestoreSaved = async (filename: string) => {
    if (!confirm(`Restore database ke snapshot lokal "${filename}"?`)) return;
    setBusy(`restore-${filename}`);
    try {
      const res = await api.post<any>(`/backup/local/restore-file/${encodeURIComponent(filename)}`);
      flash(res.message);
      await loadStatus();
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Backup, Restore &amp; Update Aplikasi
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Cadangkan &amp; pulihkan database secara lokal serta perbarui aplikasi SIPAL AirNav dalam 1 klik.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-600 shadow-xs">
          Server: <strong className="font-mono text-slate-900">{status.hostname}</strong> • DB:{' '}
          <strong className="font-mono text-sky-700">{formatBytes(status.db_size)}</strong>
        </div>
      </div>

      {/* Flash Alerts */}
      {msg && (
        <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 ring-1 ring-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{err}</span>
        </div>
      )}

      {/* 1-Click App Update Card */}
      <div className="rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50 via-white to-sky-50 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-teal-600 p-2.5 text-white shadow-xs">
              <CloudDownload className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold text-slate-900">Update Aplikasi 1-Klik</h2>
                {status.github.last_code_pull_at && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                    Update terakhir: {formatDateTime(status.github.last_code_pull_at)}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                Otomatis backup database lokal, unduh versi terbaru, perbarui dependensi bila perlu, build ulang tampilan, dan restart server otomatis.
              </p>
              {updateCheck && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    className={`rounded-md px-2 py-0.5 font-bold ${
                      updateCheck.has_update ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {updateCheck.has_update ? 'Update Tersedia' : 'Sudah Versi Terbaru'}
                  </span>
                  <a
                    href={updateCheck.html_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono font-bold text-sky-700 hover:underline"
                  >
                    {updateCheck.short_sha} <ExternalLink className="h-3 w-3" />
                  </a>
                  <span className="text-slate-700">{updateCheck.message}</span>
                  {updateCheck.date && <span className="text-slate-400">({formatDateTime(updateCheck.date)})</span>}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(busy) || waitingReconnect || updateJob?.status === 'running'}
              onClick={handleCheckUpdate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy === 'gh-check-update' ? 'animate-spin' : ''}`} />
              Cek Update
            </button>
            <button
              type="button"
              disabled={Boolean(busy) || waitingReconnect || updateJob?.status === 'running'}
              onClick={handleManualRestart}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              title="Restart layanan server secara aman"
            >
              <Power className="h-3.5 w-3.5 text-amber-600" />
              Restart Server
            </button>
            <button
              type="button"
              disabled={Boolean(busy) || waitingReconnect || updateJob?.status === 'running'}
              onClick={handleUpdateApp}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-teal-700 disabled:opacity-50"
            >
              <CloudDownload
                className={`h-4 w-4 ${busy === 'gh-pull-code' || updateJob?.status === 'running' || waitingReconnect ? 'animate-bounce' : ''}`}
              />
              {waitingReconnect
                ? 'Restarting Server...'
                : updateJob?.status === 'running'
                  ? `Memperbarui (${updateJob.progress}%)...`
                  : 'Update Aplikasi Sekarang'}
            </button>
          </div>
        </div>

        {/* Live Progress & Terminal Log */}
        {(waitingReconnect || (updateJob && updateJob.status !== 'idle')) && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-950 p-3.5 text-slate-100">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-bold">
                <Terminal className="h-3.5 w-3.5 text-sky-400" />
                <span>
                  {waitingReconnect
                    ? 'Menunggu server selesai restart & aktif kembali...'
                    : updateJob?.step_label || updateJob?.message || 'Status Update'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-sky-300">
                {waitingReconnect ? '99%' : `${updateJob?.progress ?? 0}%`}
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-500 ${
                  updateJob?.status === 'error'
                    ? 'bg-rose-500'
                    : updateJob?.status === 'done'
                      ? 'bg-emerald-500'
                      : 'bg-sky-400'
                }`}
                style={{ width: `${waitingReconnect ? 99 : (updateJob?.progress ?? 0)}%` }}
              />
            </div>
            {updateJob && updateJob.logs.length > 0 && (
              <pre className="mt-2.5 max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-slate-300">
                {updateJob.logs.slice(-25).join('\n')}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* Database Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {[
          { label: 'Peralatan', val: status.counts.equipment },
          { label: 'Log Pemeliharaan', val: status.counts.maintenance_logs },
          { label: 'Ganti Part', val: status.counts.part_replacements },
          { label: 'Stok Gudang', val: status.counts.spare_parts },
          { label: 'Jadwal PM', val: status.counts.pm_schedules },
          { label: 'Lampiran', val: status.counts.attachments },
          { label: 'Pengguna', val: status.counts.users },
        ].map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200/80 bg-white p-3.5 text-center shadow-xs">
            <p className="font-mono text-xl font-extrabold text-[#0B2545]">{c.val}</p>
            <p className="mt-0.5 text-[11px] font-medium text-slate-500">{c.label}</p>
          </div>
        ))}
      </div>

      {/* Local Backup & Restore Section */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Download / Create Local Backup */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-sky-700" />
            <h3 className="text-base font-bold text-slate-900">Cadangkan Data Lokal (Offline)</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Unduh file backup <code>.json</code> (lengkap dengan foto/dokumen) atau file mentah SQLite <code>.db</code>, atau simpan snapshot di folder <code>data/backups/</code>.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => downloadExcel('/backup/local/download')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
            >
              <Download className="h-4 w-4" /> Unduh Backup (.json)
            </button>
            <button
              type="button"
              onClick={() => downloadExcel('/backup/local/download-db')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Database className="h-4 w-4 text-emerald-600" /> Unduh SQLite (.db)
            </button>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={handleCreateLocalSnap}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-4 py-2 text-xs font-bold text-sky-700 hover:bg-sky-100"
            >
              <HardDrive className="h-4 w-4" /> Simpan Snapshot Lokal
            </button>
          </div>
        </div>

        {/* Restore from Local File Upload */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2.5">
            <Upload className="h-5 w-5 text-amber-600" />
            <h3 className="text-base font-bold text-slate-900">Restore dari File Backup Lokal (.json)</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Unggah file <code>.json</code> hasil backup SIPAL AirNav untuk memulihkan seluruh data &amp; lampiran. Backup pengaman dibuat otomatis sebelum restore.
          </p>
          <form onSubmit={handleRestoreUpload} className="mt-4 flex flex-wrap items-center gap-2">
            <input
              required
              type="file"
              accept=".json,application/json"
              onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={!restoreFile || Boolean(busy)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              {busy === 'local-upload' ? 'Memulihkan...' : 'Restore File Ini'}
            </button>
          </form>
        </div>
      </div>

      {/* Local Snapshots Table */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
        <h3 className="mb-3 text-sm font-bold text-slate-900">
          Daftar Snapshot &amp; Auto-Backup Lokal (<code>data/backups/</code>)
        </h3>
        {status.local_backups.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">Belum ada snapshot tersimpan di server lokal.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {status.local_backups.map((b) => (
              <div key={b.filename} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                <div>
                  <p className="font-mono font-bold text-slate-800">{b.filename}</p>
                  <p className="text-[11px] text-slate-500">
                    {formatDateTime(b.created_at)} • {formatBytes(b.size)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => downloadExcel(`/backup/local/file/${encodeURIComponent(b.filename)}`)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Unduh
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => handleRestoreSaved(b.filename)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                  >
                    <RotateCcw className="h-3 w-3" /> Restore
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!confirm(`Hapus file backup "${b.filename}"?`)) return;
                      await api.delete(`/backup/local/file/${encodeURIComponent(b.filename)}`);
                      loadStatus();
                    }}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

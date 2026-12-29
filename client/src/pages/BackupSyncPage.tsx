import React, { useEffect, useState } from 'react';
import {
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  GitBranch,
  HardDrive,
  History,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Code2,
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
    data_path: string;
    has_token: boolean;
    token_preview: string;
    last_push_at: string | null;
    last_pull_at: string | null;
    last_code_push_at: string | null;
    last_code_pull_at: string | null;
    last_code_commit?: string | null;
  };
}

interface GhCommit {
  sha: string;
  short_sha: string;
  message: string;
  date: string;
  author: string;
  html_url: string;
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

export function BackupSyncPage() {
  const { isHqAdmin } = useAuth();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'github' | 'local' | 'code'>('github');

  // GitHub Config form
  const [ghRepo, setGhRepo] = useState('');
  const [ghBranch, setGhBranch] = useState('main');
  const [ghPath, setGhPath] = useState('backups/sipal-airnav-latest.json');
  const [ghToken, setGhToken] = useState('');

  // GitHub Data sync options
  const [pushNote, setPushNote] = useState('');
  const [includeFiles, setIncludeFiles] = useState(true);
  const [saveHistory, setSaveHistory] = useState(true);
  const [ghCommits, setGhCommits] = useState<GhCommit[]>([]);

  // App Code sync options
  const [codeMessage, setCodeMessage] = useState('');
  const [autoBuild, setAutoBuild] = useState(true);
  const [autoRestart, setAutoRestart] = useState(true);
  const [forceNpmInstall, setForceNpmInstall] = useState(false);
  const [updateJob, setUpdateJob] = useState<UpdateJobStatus | null>(null);
  const [waitingReconnect, setWaitingReconnect] = useState(false);
  const [prevBootId, setPrevBootId] = useState<string>('');
  const [updateCheck, setUpdateCheck] = useState<{
    repo: string;
    branch: string;
    short_sha: string;
    message: string;
    date: string | null;
    author: string;
    html_url: string;
    current_sha: string | null;
    has_update: boolean;
  } | null>(null);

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
      setGhRepo(data.github.repo || '');
      setGhBranch(data.github.branch || 'main');
      setGhPath(data.github.data_path || 'backups/sipal-airnav-latest.json');
    } catch (e: any) {
      flash(e.message || 'Gagal memuat status backup.', true);
    } finally {
      setLoading(false);
    }
  };

  const loadGhHistory = async () => {
    try {
      const res = await api.get<{ commits: GhCommit[]; configured: boolean }>('/backup/github/history');
      setGhCommits(res.commits || []);
    } catch {
      setGhCommits([]);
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
      loadGhHistory();
      loadUpdateJob();
    } else {
      setLoading(false);
    }
  }, [isHqAdmin]);

  // Poll live progress while background code update is running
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
        // Server likely already restarting — switch to reconnect polling!
        setWaitingReconnect(true);
        setBusy('server-restarting');
      }
    }, 1500);

    return () => window.clearInterval(timer);
  }, [isHqAdmin, updateJob?.status, waitingReconnect, prevBootId]);

  // Poll /api/health until the newly restarted Node.js process (new boot_id) comes online, then reload page!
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
        // Still restarting, keep polling safely
      }
      if (attempts > 60) {
        window.clearInterval(timer);
        setWaitingReconnect(false);
        setBusy('');
        flash('Server belum merespons dalam 90 detik. Cek "systemctl status sipal-airnav" di console LXC.', true);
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
          Menu Backup, Restore &amp; Sinkronisasi GitHub hanya dapat diakses oleh akun Super Admin Kantor Pusat.
        </p>
      </div>
    );
  }

  if (loading || !status) {
    return <div className="flex h-64 items-center justify-center text-sm text-slate-500">Memuat panel backup &amp; GitHub sync...</div>;
  }

  const handleSaveGhConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('gh-save');
    try {
      const res = await api.put<any>('/backup/github/config', {
        repo: ghRepo,
        branch: ghBranch,
        data_path: ghPath,
        token: ghToken || undefined,
      });
      setGhToken('');
      flash(res.message);
      await loadStatus();
      await loadGhHistory();
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  const handleTestGh = async () => {
    setBusy('gh-test');
    try {
      const res = await api.post<any>('/backup/github/test', {
        repo: ghRepo,
        branch: ghBranch,
        token: ghToken || undefined,
      });
      flash(
        `${res.message} ${res.branch_exists ? `(Branch "${res.branch_checked}" siap)` : `(Branch "${res.branch_checked}" akan dibuat saat upload pertama)`}`
      );
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  const handlePushDataGh = async () => {
    setBusy('gh-push-data');
    try {
      const res = await api.post<any>('/backup/github/push-data', {
        note: pushNote,
        include_files: includeFiles,
        save_history: saveHistory,
      });
      setPushNote('');
      flash(`${res.message} Commit: ${res.commit_sha}`);
      await loadStatus();
      await loadGhHistory();
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  const handlePullDataGh = async (ref?: string) => {
    const label = ref ? `commit ${ref.slice(0, 7)}` : `versi terbaru di branch ${status.github.branch}`;
    if (
      !confirm(
        `Tarik & restore data dari GitHub (${label})?\n\nData lokal saat ini akan otomatis dicadangkan dulu (auto-pre-restore) sebelum diperbarui.`
      )
    ) {
      return;
    }
    setBusy(ref ? `gh-pull-${ref}` : 'gh-pull-data');
    try {
      const res = await api.post<any>('/backup/github/pull-data', { ref });
      flash(`${res.message} (Safety backup lokal: ${res.safety_backup})`);
      await loadStatus();
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  const handlePushCodeGh = async () => {
    if (
      !confirm(
        `Upload seluruh perubahan kode aplikasi lokal (server & client) ke GitHub (${status.github.repo} @ ${status.github.branch})?\n\nFolder data/ & uploads/ tidak ikut dikirim agar tetap aman.`
      )
    ) {
      return;
    }
    setBusy('gh-push-code');
    try {
      const res = await api.post<any>('/backup/github/push-code', { message: codeMessage });
      setCodeMessage('');
      flash(`${res.message} (Commit: ${res.commit_sha})`);
      await loadStatus();
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  const handleCheckUpdateGh = async () => {
    setBusy('gh-check-update');
    setErr('');
    try {
      const activeRepo = ghRepo.trim() || status.github.repo || 'einvacode/AirNav';
      const activeBranch = ghBranch.trim() || status.github.branch || 'main';
      const res = await api.get<any>(
        `/backup/github/check-update?repo=${encodeURIComponent(activeRepo)}&branch=${encodeURIComponent(activeBranch)}`
      );
      setUpdateCheck(res);
      flash(
        res.has_update
          ? `Versi terbaru ditemukan di ${res.repo} (${res.short_sha}): "${res.message}". Siap 1-klik update!`
          : `Aplikasi sudah berada di versi terbaru (${res.short_sha} — "${res.message}").`
      );
    } catch (e: any) {
      flash(e.message, true);
    } finally {
      setBusy('');
    }
  };

  const handlePullCodeGh = async () => {
    const activeRepo = ghRepo.trim() || status.github.repo || 'einvacode/AirNav';
    const activeBranch = ghBranch.trim() || status.github.branch || 'main';
    if (
      !confirm(
        `Update aplikasi SIPAL AirNav langsung dari GitHub (${activeRepo} @ ${activeBranch})?\n\n` +
          `• Tidak perlu token untuk repository Public.\n` +
          `• Database lokal (data/), uploads/, dan .env TIDAK akan tertimpa.\n` +
          `• npm install hanya dijalankan otomatis jika package.json berubah (timeout aman anti-stuck).\n` +
          (autoRestart ? `• Layanan server akan otomatis restart & browser reload setelah selesai.` : '')
      )
    ) {
      return;
    }
    setBusy('gh-pull-code');
    setMsg('');
    setErr('');
    try {
      const res = await api.post<{ started: boolean; message: string; job: UpdateJobStatus }>('/backup/github/pull-code', {
        repo: activeRepo,
        branch: activeBranch,
        run_build: autoBuild,
        auto_restart: autoRestart,
        force_npm_install: forceNpmInstall,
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
        'Restart layanan SIPAL AirNav sekarang?\n\nDatabase SQLite akan di-checkpoint aman terlebih dahulu, lalu systemd / START-SIPAL.bat otomatis menyalakan server kembali dalam ~3 detik.'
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
            Backup, Restore &amp; Update GitHub
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Sinkronkan data &amp; pembaruan aplikasi ke repository GitHub Anda agar bisa di-update di komputer mana pun tanpa perlu install Git.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-600 shadow-xs">
          Komputer ini: <strong className="font-mono text-slate-900">{status.hostname}</strong> • DB:{' '}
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

      {/* Quick 1-Click Public GitHub App Update Banner (Tanpa Perlu Token / Private Repo) */}
      <div className="rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50 via-white to-sky-50 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-teal-600 p-2.5 text-white shadow-xs">
              <CloudDownload className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold text-slate-900">Update Aplikasi 1-Klik (Langsung dari GitHub)</h2>
                <span className="rounded-full bg-teal-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-teal-800">
                  {ghRepo || status.github.repo || 'einvacode/AirNav'} @ {ghBranch || status.github.branch || 'main'}
                </span>
                {!status.github.has_token && (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Public • Tanpa Token
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                Tinggal klik <strong>Update Aplikasi Sekarang</strong> — otomatis backup DB, unduh kode terbaru, cek <code>npm</code>, build, dan restart server otomatis tanpa ribet.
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
              onClick={handleCheckUpdateGh}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy === 'gh-check-update' ? 'animate-spin' : ''}`} />
              Cek Update
            </button>
            <button
              type="button"
              disabled={Boolean(busy) || waitingReconnect || updateJob?.status === 'running'}
              onClick={handlePullCodeGh}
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

        {/* Live Progress & Terminal Log right inside the top 1-Click Card when active */}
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

      {/* GitHub Configuration Card (Always Accessible) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-[#0B2545] p-2 text-sky-300">
              <GitBranch className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Pengaturan Repository GitHub (Opsional untuk Push / Private)</h2>
              <p className="text-xs text-slate-500">
                Untuk <strong>Update Aplikasi dari repo Public</strong> (seperti <code>einvacode/AirNav</code>), <strong>tidak perlu mengisi Token</strong>. Token hanya diperlukan jika ingin Push data/kode ke GitHub atau memakai repo Private.
              </p>
            </div>
          </div>
          {status.github.repo && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              {status.github.has_token ? `Terhubung + Token (${status.github.repo})` : `Public Siap Update (${status.github.repo})`}
            </span>
          )}
        </div>

        <form onSubmit={handleSaveGhConfig} className="grid grid-cols-1 gap-3.5 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Repository (owner/repo) *</label>
            <input
              value={ghRepo}
              onChange={(e) => setGhRepo(e.target.value)}
              placeholder="username/airnav-sipal"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Branch</label>
            <input
              value={ghBranch}
              onChange={(e) => setGhBranch(e.target.value)}
              placeholder="main"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Path File Backup Data</label>
            <input
              value={ghPath}
              onChange={(e) => setGhPath(e.target.value)}
              placeholder="backups/sipal-airnav-latest.json"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              GitHub Token <span className="font-normal text-slate-400">(Opsional)</span>{' '}
              {status.github.has_token && (
                <span className="font-mono text-[10px] font-normal text-emerald-700">
                  ({status.github.token_preview})
                </span>
              )}
            </label>
            <input
              type="password"
              value={ghToken}
              onChange={(e) => setGhToken(e.target.value)}
              placeholder={status.github.has_token ? 'Kosongkan jika tidak ganti token' : 'Kosongkan untuk repo Public'}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 md:col-span-4">
            <p className="text-[11px] text-slate-500">
              Cara buat token: GitHub → Settings → Developer Settings → Personal Access Tokens → pilih izin <strong>repo / Contents: Read &amp; Write</strong>.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={handleTestGh}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy === 'gh-test' ? 'animate-spin' : ''}`} />
                Tes Koneksi
              </button>
              <button
                type="submit"
                disabled={Boolean(busy)}
                className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white hover:bg-[#134074] disabled:opacity-50"
              >
                {busy === 'gh-save' ? 'Menyimpan...' : 'Simpan Konfigurasi GitHub'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs">
        <button
          type="button"
          onClick={() => setTab('github')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'github' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Cloud className="h-4 w-4" /> Sync Data ke / dari GitHub
        </button>
        <button
          type="button"
          onClick={() => setTab('code')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'code' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Code2 className="h-4 w-4" /> Update Kode Aplikasi (Push &amp; Pull GitHub)
        </button>
        <button
          type="button"
          onClick={() => setTab('local')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'local' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <HardDrive className="h-4 w-4" /> Backup &amp; Restore Lokal ({status.local_backups.length})
        </button>
      </div>

      {/* TAB 1: GITHUB DATA BACKUP & RESTORE */}
      {tab === 'github' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Push Data */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-sky-50 p-3 text-sky-700">
                  <CloudUpload className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">1. Upload / Backup Data ke GitHub</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Kirim seluruh perubahan data lokal (alat, pemeliharaan, ganti part, jadwal PM, pengguna, lampiran) langsung ke repository GitHub Anda.
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan Backup / Commit (Opsional)</label>
                  <input
                    value={pushNote}
                    onChange={(e) => setPushNote(e.target.value)}
                    placeholder="Contoh: Update PM bulanan & pergantian baterai UPS"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={includeFiles} onChange={(e) => setIncludeFiles(e.target.checked)} />
                  Sertakan file lampiran foto &amp; dokumen (≤ 5MB/file)
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={saveHistory} onChange={(e) => setSaveHistory(e.target.checked)} />
                  Simpan juga salinan arsip bertanggal di folder <code className="rounded bg-slate-100 px-1">backups/history/</code>
                </label>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                <span className="text-[11px] text-slate-500">
                  Upload terakhir: <strong>{formatDateTime(status.github.last_push_at)}</strong>
                </span>
                <button
                  type="button"
                  disabled={Boolean(busy) || !status.github.repo || !status.github.has_token}
                  onClick={handlePushDataGh}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  <CloudUpload className="h-4 w-4" />
                  {busy === 'gh-push-data' ? 'Mengunggah ke GitHub...' : 'Backup / Push ke GitHub'}
                </button>
              </div>
            </div>

            {/* Pull Data */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-emerald-50 p-3 text-emerald-700">
                  <CloudDownload className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">2. Tarik / Restore Data dari GitHub</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Ambil data terbaru yang sudah dibackup dari komputer/cabang lain. Sistem otomatis membuat cadangan lokal sebelum menimpa data.
                  </p>
                </div>
              </div>

              <div className="mt-4 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600 ring-1 ring-slate-200">
                <p>
                  Sumber: <strong className="font-mono text-slate-900">{status.github.repo || 'Belum diatur'}</strong>
                </p>
                <p className="mt-1">
                  File: <strong className="font-mono text-slate-900">{status.github.data_path}</strong> (branch{' '}
                  <strong className="font-mono">{status.github.branch}</strong>)
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                <span className="text-[11px] text-slate-500">
                  Restore terakhir: <strong>{formatDateTime(status.github.last_pull_at)}</strong>
                </span>
                <button
                  type="button"
                  disabled={Boolean(busy) || !status.github.repo || !status.github.has_token}
                  onClick={() => handlePullDataGh()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CloudDownload className="h-4 w-4" />
                  {busy === 'gh-pull-data' ? 'Menarik Data...' : 'Tarik & Restore Terbaru'}
                </button>
              </div>
            </div>
          </div>

          {/* GitHub Commit Version History */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-sky-700" />
                <h3 className="text-sm font-bold text-slate-900">Riwayat Versi Backup Data di GitHub</h3>
              </div>
              <button
                type="button"
                onClick={loadGhHistory}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Muat Ulang
              </button>
            </div>
            {ghCommits.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Belum ada riwayat commit backup data di GitHub (atau konfigurasi GitHub belum disimpan).
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {ghCommits.map((c) => (
                  <div key={c.sha} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <a
                          href={c.html_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-700 hover:underline"
                        >
                          {c.short_sha}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <span className="truncate text-xs font-bold text-slate-800">{c.message}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {formatDateTime(c.date)} • oleh {c.author}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => handlePullDataGh(c.sha)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Restore Versi Ini
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: GITHUB APP CODE PUSH & PULL UPDATER */}
      {tab === 'code' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Push Local App Changes to GitHub */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-indigo-50 p-3 text-indigo-700">
                <CloudUpload className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Upload Perubahan Aplikasi Lokal ke GitHub</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Jika Anda mengubah kode/tampilan di aplikasi lokal ini, klik tombol di bawah untuk mengunggah seluruh source code (`server/`, `client/`, `package.json`) ke GitHub — <strong>tanpa perlu install Git!</strong>
                </p>
              </div>
            </div>

            <div className="mt-4">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Pesan Update / Commit</label>
              <input
                value={codeMessage}
                onChange={(e) => setCodeMessage(e.target.value)}
                placeholder="Contoh: Tambah fitur durability part & edit profil pengguna"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="mt-3 rounded-xl bg-indigo-50/60 p-3 text-[11px] text-indigo-900">
              Folder <code>data/</code>, <code>uploads/</code>, dan <code>node_modules/</code> otomatis dikecualikan sehingga data sensitif dan ukuran upload tetap aman &amp; cepat.
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <span className="text-[11px] text-slate-500">
                Push kode terakhir: <strong>{formatDateTime(status.github.last_code_push_at)}</strong>
              </span>
              <button
                type="button"
                disabled={Boolean(busy) || !status.github.repo || !status.github.has_token}
                onClick={handlePushCodeGh}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <CloudUpload className="h-4 w-4" />
                {busy === 'gh-push-code' ? 'Mengunggah Kode...' : 'Push Kode Aplikasi ke GitHub'}
              </button>
            </div>
          </div>

          {/* Pull App Code Update from GitHub Anywhere */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-teal-50 p-3 text-teal-700">
                <CloudDownload className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Update Aplikasi dari GitHub (Di Komputer Mana Pun)</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Unduh pembaruan kode aplikasi terbaru dari GitHub Anda dan langsung build ulang tampilannya secara otomatis. Database &amp; lampiran lokal Anda tetap utuh!
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={autoBuild} onChange={(e) => setAutoBuild(e.target.checked)} />
                Otomatis jalankan <code className="rounded bg-slate-100 px-1">npm run build</code> setelah unduh update
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={autoRestart} onChange={(e) => setAutoRestart(e.target.checked)} />
                Otomatis restart layanan server &amp; reload halaman setelah selesai
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={forceNpmInstall} onChange={(e) => setForceNpmInstall(e.target.checked)} />
                Paksa <code className="rounded bg-slate-100 px-1">npm install</code> ulang (default: otomatis hanya jika <code className="rounded bg-slate-100 px-1">package.json</code> berubah)
              </label>
              <div className="rounded-xl bg-teal-50/80 p-3 text-[11px] text-teal-900">
                <strong>Mode Anti-Stuck Aktif:</strong> Proses berjalan di background (bebas timeout Nginx), tiap langkah <code>npm</code>/<code>build</code> memiliki batas waktu otomatis, <code>data/</code>, <code>uploads/</code>, dan <code>.env</code> dilindungi penuh, serta server otomatis restart setelah build sukses.
              </div>
            </div>

            {/* Live Progress & Terminal Log Box */}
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

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <span className="text-[11px] text-slate-500">
                Update kode terakhir: <strong>{formatDateTime(status.github.last_code_pull_at)}</strong>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy) || waitingReconnect || updateJob?.status === 'running'}
                  onClick={handleManualRestart}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  title="Restart layanan server secara aman"
                >
                  <Power className="h-3.5 w-3.5 text-amber-600" />
                  Restart Server
                </button>
                <button
                  type="button"
                  disabled={
                    Boolean(busy) ||
                    waitingReconnect ||
                    updateJob?.status === 'running'
                  }
                  onClick={handlePullCodeGh}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${busy === 'gh-pull-code' || updateJob?.status === 'running' || waitingReconnect ? 'animate-spin' : ''}`}
                  />
                  {waitingReconnect
                    ? 'Menyambung Ulang Server...'
                    : updateJob?.status === 'running'
                      ? 'Sedang Memperbarui...'
                      : 'Tarik Update Aplikasi Sekarang'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LOCAL BACKUP & RESTORE */}
      {tab === 'local' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Download / Create Local Backup */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="flex items-center gap-2.5">
                <Database className="h-5 w-5 text-sky-700" />
                <h3 className="text-base font-bold text-slate-900">Cadangkan Data ke Komputer (Offline)</h3>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Unduh file backup `.json` (lengkap dengan foto/dokumen) atau file mentah SQLite `.db`, atau simpan snapshot di folder <code>data/backups/</code>.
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
                <h3 className="text-base font-bold text-slate-900">Restore dari File Backup (.json)</h3>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Unggah file `.json` hasil backup SIPAL AirNav untuk memulihkan seluruh data &amp; lampiran.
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
      )}
    </div>
  );
}

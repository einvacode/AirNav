import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Search,
  Lock,
  AlertTriangle,
  Award,
  ChevronDown,
  ChevronRight,
  Clock,
  CheckCircle2,
  XCircle,
  Users,
  FileSearch,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { AtsepPersonnelItem, AuditLog } from '../types';
import { formatDate, formatDateTime, ROLE_LABELS } from '../lib/constants';
import { Pagination } from '../components/Pagination';

interface AuditResponse {
  items: AuditLog[];
  total: number;
  page: number;
  limit: number;
  total_pages: number;
  kpis: {
    total_audit: number;
    released: number;
    pending_inspection: number;
    rejected: number;
    open_wo: number;
    atsep_expired: number;
    atsep_expiring_soon: number;
  };
}

interface AtsepResponse {
  items: AtsepPersonnelItem[];
  summary: {
    total_personnel: number;
    certifying_inspectors: number;
    valid: number;
    expiring_soon: number;
    expired: number;
    no_license: number;
  };
}

const ACTION_BADGE: Record<string, string> = {
  RTS_RELEASE: 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300',
  RTS_REJECT: 'bg-rose-100 text-rose-800 ring-1 ring-rose-300',
  CREATE: 'bg-sky-100 text-sky-800 ring-1 ring-sky-200',
  UPDATE: 'bg-amber-100 text-amber-800 ring-1 ring-amber-200',
  DELETE: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
  LOGIN: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200',
  SYSTEM_INIT: 'bg-indigo-100 text-indigo-800 ring-1 ring-indigo-200',
};

export function AuditAmoPage() {
  const { user, isHq, isBranchAdmin } = useAuth();
  const canViewAudit = isHq || isBranchAdmin || user?.role === 'branch_lead';

  const [tab, setTab] = useState<'audit' | 'atsep'>('audit');
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [kpis, setKpis] = useState<AuditResponse['kpis']>({
    total_audit: 0,
    released: 0,
    pending_inspection: 0,
    rejected: 0,
    open_wo: 0,
    atsep_expired: 0,
    atsep_expiring_soon: 0,
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(30);
  const [totalPages, setTotalPages] = useState(1);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // ATSEP Compliance tab
  const [atsepData, setAtsepData] = useState<AtsepResponse | null>(null);
  const [atsepFilter, setAtsepFilter] = useState<'ALL' | 'ALERTS' | 'INSPECTOR'>('ALL');

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!canViewAudit) return;
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (debouncedSearch) qs.set('search', debouncedSearch);
    if (actionFilter !== 'ALL') qs.set('action', actionFilter);
    if (entityFilter !== 'ALL') qs.set('entity_type', entityFilter);
    if (dateFrom) qs.set('date_from', dateFrom);
    if (dateTo) qs.set('date_to', dateTo);

    api
      .get<AuditResponse>(`/audit?${qs.toString()}`)
      .then((res) => {
        setLogs(res.items);
        setTotal(res.total);
        setTotalPages(res.total_pages);
        if (res.kpis) setKpis(res.kpis);
      })
      .finally(() => setLoading(false));
  }, [canViewAudit, page, limit, debouncedSearch, actionFilter, entityFilter, dateFrom, dateTo]);

  useEffect(() => {
    if (!canViewAudit) return;
    api.get<AtsepResponse>('/audit/atsep-compliance').then(setAtsepData).catch(() => {});
  }, [canViewAudit]);

  if (!canViewAudit) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" />
        <h2 className="mt-2 text-base font-bold text-slate-900">Akses Khusus QA, Pimpinan &amp; Admin</h2>
        <p className="mt-1 text-xs text-slate-600">
          Modul Audit Trail Permanen &amp; Kepatuhan Lisensi ATSEP hanya dapat diakses oleh Pimpinan, QA/Inspector, dan Admin.
        </p>
      </div>
    );
  }

  const filteredAtsep = (atsepData?.items || []).filter((p) => {
    if (atsepFilter === 'ALERTS') return p.atsep_status === 'EXPIRED' || p.atsep_status === 'EXPIRING_SOON' || p.atsep_status === 'NO_LICENSE';
    if (atsepFilter === 'INSPECTOR') return Number(p.inspector_auth) === 1 || ['hq_admin', 'branch_admin', 'branch_lead'].includes(p.role);
    return true;
  });

  const formatJsonPretty = (raw: string) => {
    if (!raw) return '—';
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              Audit Trail &amp; Kepatuhan AMO
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              <Lock className="h-3 w-3" /> CASR 145 / 171 / 69
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Rekam jejak aktivitas permanen (immutable), status sertifikasi Return to Service (RTS), dan pemantauan masa berlaku lisensi ATSEP.
          </p>
        </div>
        <Link
          to="/maintenance"
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
        >
          <ShieldCheck className="h-4 w-4 text-sky-300" />
          Buka Antrean Verifikasi RTS ({kpis.pending_inspection})
        </Link>
      </div>

      {/* AMO KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-emerald-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-slate-500">RTS Released 🔒</span>
            <Award className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-700">{kpis.released}</p>
          <p className="text-[11px] text-slate-500">Work Order tersertifikasi &amp; terkunci</p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-slate-500">Menunggu Verifikasi</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1 font-mono text-2xl font-extrabold text-amber-700">{kpis.pending_inspection}</p>
          <p className="text-[11px] text-slate-500">
            Perlu sign-off Inspector {kpis.rejected > 0 ? `• ${kpis.rejected} revisi` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-rose-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-slate-500">Alert Lisensi ATSEP</span>
            <AlertTriangle className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-1 font-mono text-2xl font-extrabold text-rose-700">
            {kpis.atsep_expired + kpis.atsep_expiring_soon}
          </p>
          <p className="text-[11px] text-slate-500">
            {kpis.atsep_expired} expired • {kpis.atsep_expiring_soon} habis ≤ 60 hari
          </p>
        </div>

        <div className="rounded-xl border border-sky-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-slate-500">Total Audit Log</span>
            <FileSearch className="h-4 w-4 text-sky-700" />
          </div>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#0B2545]">{kpis.total_audit.toLocaleString('id-ID')}</p>
          <p className="text-[11px] text-slate-500">Catatan permanen siap audit DJPU/QA</p>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs">
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'audit' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Lock className="h-3.5 w-3.5" /> Audit Trail Permanen ({total.toLocaleString('id-ID')})
        </button>
        <button
          type="button"
          onClick={() => setTab('atsep')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'atsep' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Users className="h-3.5 w-3.5" /> Kepatuhan Lisensi ATSEP — CASR Part 69 ({atsepData?.summary.total_personnel || 0})
        </button>
      </div>

      {/* TAB 1: IMMUTABLE AUDIT TRAIL */}
      {tab === 'audit' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200/80 bg-white p-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari No. RTS / WO, kode alat, nama pengguna, atau ringkasan..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={actionFilter}
                onChange={(e) => {
                  setActionFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="ALL">Semua Aksi</option>
                <option value="RTS_RELEASE">RTS_RELEASE</option>
                <option value="RTS_REJECT">RTS_REJECT</option>
                <option value="CREATE">CREATE</option>
                <option value="UPDATE">UPDATE</option>
                <option value="DELETE">DELETE</option>
                <option value="LOGIN">LOGIN</option>
              </select>

              <select
                value={entityFilter}
                onChange={(e) => {
                  setEntityFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="ALL">Semua Modul</option>
                <option value="maintenance">Pemeliharaan / RTS</option>
                <option value="equipment">Peralatan</option>
                <option value="user">Pengguna / ATSEP</option>
              </select>

              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
              />
              <span className="text-[11px] text-slate-400">s/d</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="w-7 px-2 py-2.5"></th>
                    <th className="px-3 py-2.5">Waktu</th>
                    <th className="px-3 py-2.5">Cabang</th>
                    <th className="px-3 py-2.5">Pengguna</th>
                    <th className="px-3 py-2.5">Aksi</th>
                    <th className="px-3 py-2.5">Kode / Modul</th>
                    <th className="px-3 py-2.5">Ringkasan Aktivitas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                        Memuat log audit permanen...
                      </td>
                    </tr>
                  ) : logs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                        Belum ada catatan audit sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    logs.map((a) => {
                      const open = expandedId === a.id;
                      const hasDiff = Boolean(a.before_json || a.after_json);
                      return (
                        <React.Fragment key={a.id}>
                          <tr
                            onClick={() => hasDiff && setExpandedId(open ? null : a.id)}
                            className={`${hasDiff ? 'cursor-pointer' : ''} transition ${open ? 'bg-sky-50/60' : 'hover:bg-slate-50/80'}`}
                          >
                            <td className="px-2 py-2 text-slate-400">
                              {hasDiff ? (
                                open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />
                              ) : null}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-700">
                              {formatDateTime(a.created_at)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                                {a.branch_code || 'HQ'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <p className="font-bold text-slate-800">{a.user_full_name || a.username || 'System'}</p>
                              <p className="font-mono text-[9px] text-slate-400">
                                {a.username} {a.ip_address ? `• ${a.ip_address}` : ''}
                              </p>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span
                                className={`inline-block rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                                  ACTION_BADGE[a.action] || 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {a.action}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono">
                              <p className="font-bold text-[#0B2545]">{a.entity_code || `#${a.entity_id || '-'}`}</p>
                              <p className="text-[9px] uppercase text-slate-400">{a.entity_type}</p>
                            </td>
                            <td className="max-w-[380px] px-3 py-2 text-slate-700">{a.summary}</td>
                          </tr>
                          {open && hasDiff && (
                            <tr className="bg-slate-50/80">
                              <td colSpan={7} className="px-6 py-3">
                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                  <div>
                                    <p className="mb-1 text-[10px] font-bold uppercase text-slate-500">Data Sebelum (Before)</p>
                                    <pre className="max-h-40 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[10px] text-amber-200">
                                      {formatJsonPretty(a.before_json)}
                                    </pre>
                                  </div>
                                  <div>
                                    <p className="mb-1 text-[10px] font-bold uppercase text-slate-500">Data Sesudah (After)</p>
                                    <pre className="max-h-40 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[10px] text-emerald-300">
                                      {formatJsonPretty(a.after_json)}
                                    </pre>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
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
              label="catatan audit"
            />
          </div>
        </div>
      )}

      {/* TAB 2: ATSEP LICENSING COMPLIANCE MATRIX */}
      {tab === 'atsep' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {[
                { key: 'ALL', label: `Semua Personel (${atsepData?.items.length || 0})` },
                {
                  key: 'ALERTS',
                  label: `Perlu Perhatian / H-60 (${(atsepData?.summary.expired || 0) + (atsepData?.summary.expiring_soon || 0) + (atsepData?.summary.no_license || 0)})`,
                },
                { key: 'INSPECTOR', label: `Certifying Inspector RTS (${atsepData?.summary.certifying_inspectors || 0})` },
              ].map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setAtsepFilter(f.key as any)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    atsepFilter === f.key
                      ? 'bg-[#0B2545] text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <Link
              to="/settings"
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-[#0B2545] hover:bg-slate-50"
            >
              Kelola Lisensi di Pengguna &amp; Profil →
            </Link>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-2.5">Personel &amp; NIP</th>
                    <th className="px-4 py-2.5">Cabang / Role</th>
                    <th className="px-4 py-2.5">No. Lisensi ATSEP</th>
                    <th className="px-4 py-2.5">Rating Peralatan</th>
                    <th className="px-4 py-2.5">Kewenangan</th>
                    <th className="px-4 py-2.5">Masa Berlaku &amp; Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAtsep.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{p.full_name}</p>
                        <p className="font-mono text-[10px] text-slate-500">
                          {p.nip || '—'} • @{p.username}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-800">{p.branch_code ? `[${p.branch_code}] ${p.branch_name}` : 'Kantor Pusat'}</p>
                        <p className="text-[10px] text-slate-500">{ROLE_LABELS[p.role] || p.role}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#0B2545]">
                        {p.atsep_license_no || <span className="font-sans font-normal text-slate-400">Belum diisi</span>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {p.ratings_list.length > 0 ? (
                            p.ratings_list.map((r) => (
                              <span key={r} className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-700">
                                {r}
                              </span>
                            ))
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {Number(p.inspector_auth) === 1 || ['hq_admin', 'branch_admin', 'branch_lead'].includes(p.role) ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700 ring-1 ring-emerald-200">
                            <ShieldCheck className="h-3 w-3" /> Certifying Inspector
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">Teknisi Pelaksana</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {p.atsep_status === 'VALID' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                            <CheckCircle2 className="h-3 w-3" /> Valid s/d {formatDate(p.atsep_valid_until)}
                            {p.days_remaining !== null ? ` (${p.days_remaining} hr)` : ''}
                          </span>
                        )}
                        {p.atsep_status === 'EXPIRING_SOON' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-300">
                            <AlertTriangle className="h-3 w-3" /> H-{p.days_remaining} ({formatDate(p.atsep_valid_until)})
                          </span>
                        )}
                        {p.atsep_status === 'EXPIRED' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-300">
                            <XCircle className="h-3 w-3" /> EXPIRED ({formatDate(p.atsep_valid_until)})
                          </span>
                        )}
                        {p.atsep_status === 'NO_LICENSE' && (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-500">
                            Belum Ada Lisensi
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

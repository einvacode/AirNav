import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Gauge,
  Globe,
  Radio,
  Wrench,
  ArrowRight,
  Cpu,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { CATEGORY_META, formatDate, formatLifeDays, REASON_LABELS } from '../lib/constants';
import { CategoryBadge, MaintTypeBadge, StatusBadge } from '../components/Badges';

interface BranchSummaryRow {
  id: number;
  code: string;
  name: string;
  region: string;
  manager_name: string;
  total_equipment: number;
  normal_count: number;
  fault_count: number;
  degraded_count: number;
  maintenance_count: number;
  availability_pct: number;
  pm_overdue: number;
  pm_due_soon: number;
  durability_alerts: number;
  low_stock_count: number;
  total_logs: number;
  last_activity: string | null;
  active_users: number;
}

interface DashboardData {
  scope: {
    is_hq_national: boolean;
    branch_id: number | null;
    branch: { id: number; code: string; name: string; region: string; manager_name: string } | null;
    total_branches: number;
  };
  kpis: {
    total_equipment: number;
    normal_count: number;
    degraded_count: number;
    maintenance_count: number;
    fault_count: number;
    availability_pct: number;
    pm_overdue: number;
    pm_due_soon: number;
    low_stock_count: number;
    durability_alert_count: number;
    total_maintenance: number;
    total_replacements: number;
  };
  branch_summary: BranchSummaryRow[];
  by_category: { category: string; total: number; normal: number; issue: number }[];
  monthly_trend: { month: string; preventive: number; corrective: number; other: number }[];
  urgent_schedules: any[];
  low_stock_parts: any[];
  durability_alerts: any[];
  recent_maintenance: any[];
  recent_replacements: any[];
}

export function DashboardPage() {
  const { isHq, setActiveBranchId } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<DashboardData>('/dashboard')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="flex h-72 items-center justify-center text-sm text-slate-500">
        Memuat ringkasan pemantauan peralatan AirNav...
      </div>
    );
  }

  const { kpis, scope, branch_summary } = data;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {scope.is_hq_national ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#0B2545] px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
                <Globe className="h-3 w-3" /> COMMAND CENTER PUSAT • {scope.total_branches} LOKASI
              </span>
            ) : scope.branch ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-sky-800">
                <Building2 className="h-3 w-3" /> {scope.branch.code} — {scope.branch.name}
              </span>
            ) : null}
          </div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
            {scope.is_hq_national
              ? 'Monitoring Nasional Peralatan & Pekerjaan CNS-ATM'
              : `Dashboard Pemeliharaan ${scope.branch?.name || 'CNS-ATM'}`}
          </h1>
          <p className="text-xs text-slate-500">
            {scope.is_hq_national
              ? 'Pantau kesiapan operasional, gangguan aktif, jadwal PM, durability part, dan aktivitas teknisi di seluruh cabang AirNav.'
              : `Pimpinan Cabang: ${scope.branch?.manager_name || '—'} • ${scope.branch?.region || 'AirNav Indonesia'}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isHq && !scope.is_hq_national && (
            <button
              type="button"
              onClick={() => setActiveBranchId('ALL')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100"
            >
              <Globe className="h-3.5 w-3.5" /> Kembali ke Nasional
            </button>
          )}
          <Link
            to="/equipment"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#134074]"
          >
            <Radio className="h-3.5 w-3.5" /> Daftar Peralatan
          </Link>
          <Link
            to="/maintenance"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Wrench className="h-3.5 w-3.5" /> Log Pekerjaan
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Peralatan</span>
            <div className="rounded-lg bg-sky-50 p-1.5 text-sky-600"><Radio className="h-4 w-4" /></div>
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-slate-900">{kpis.total_equipment.toLocaleString('id-ID')}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            <span className="font-semibold text-emerald-600">{kpis.normal_count} Normal</span> •{' '}
            <span className={kpis.fault_count > 0 ? 'font-bold text-rose-600' : ''}>{kpis.fault_count} Fault</span> •{' '}
            {kpis.degraded_count + kpis.maintenance_count} Degr/Maint
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Kesiapan (Serviceable)</span>
            <div className="rounded-lg bg-emerald-50 p-1.5 text-emerald-600"><CheckCircle2 className="h-4 w-4" /></div>
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-emerald-600">{kpis.availability_pct}%</p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, kpis.availability_pct)}%` }} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Jadwal PM Mendesak</span>
            <div className="rounded-lg bg-amber-50 p-1.5 text-amber-600"><CalendarClock className="h-4 w-4" /></div>
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-slate-900">{kpis.pm_overdue + kpis.pm_due_soon}</p>
          <p className="mt-1 text-[11px]">
            <span className="font-semibold text-rose-600">{kpis.pm_overdue} Terlambat</span> •{' '}
            <span className="text-amber-600">{kpis.pm_due_soon} ≤ 7 hari</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Reminder Usia Part</span>
            <div className="rounded-lg bg-amber-50 p-1.5 text-amber-600"><Gauge className="h-4 w-4" /></div>
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-amber-600">{kpis.durability_alert_count || 0}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Part mendekati batas • <span className="font-semibold text-rose-600">{kpis.low_stock_count} Stok Kritis</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Catatan Pekerjaan</span>
            <div className="rounded-lg bg-indigo-50 p-1.5 text-indigo-600"><Activity className="h-4 w-4" /></div>
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-slate-900">{kpis.total_maintenance}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Log Pemeliharaan • <span className="font-semibold text-indigo-600">{kpis.total_replacements} Ganti Part</span>
          </p>
        </div>
      </div>

      {/* HQ NATIONAL COMMAND CENTER: BRANCH MONITORING TABLE */}
      {scope.is_hq_national && branch_summary.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-sky-200/90 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-gradient-to-r from-[#0B2545] to-[#134074] px-5 py-3.5 text-white">
            <div className="flex items-center gap-2.5">
              <Building2 className="h-5 w-5 text-sky-300" />
              <div>
                <h2 className="text-sm font-extrabold tracking-tight">
                  Monitoring Kesiapan &amp; Pekerjaan Seluruh Cabang / Lokasi ({branch_summary.length} Cabang)
                </h2>
                <p className="text-[11px] text-sky-200/85">
                  Diurutkan berdasarkan prioritas gangguan aktif &amp; PM terlambat — klik &quot;Pantau Cabang&quot; untuk masuk ke tampilan lokasi tersebut.
                </p>
              </div>
            </div>
            <Link
              to="/branches"
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold text-sky-200 ring-1 ring-white/20 hover:bg-white/20"
            >
              Kelola Cabang →
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-2.5">Cabang / Lokasi</th>
                  <th className="px-3 py-2.5">Pimpinan Cabang</th>
                  <th className="px-3 py-2.5 text-center">Total Alat</th>
                  <th className="px-3 py-2.5">Kesiapan</th>
                  <th className="px-3 py-2.5 text-center">Gangguan / Perhatian</th>
                  <th className="px-3 py-2.5 text-center">PM Telat</th>
                  <th className="px-3 py-2.5 text-center">Usia Part / Stok</th>
                  <th className="px-3 py-2.5">Pekerjaan Terakhir</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {branch_summary.map((br) => (
                  <tr key={br.id} className={br.fault_count > 0 ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-sky-50/40'}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-[#0B2545] px-2 py-0.5 font-mono text-[11px] font-extrabold text-sky-300">
                          {br.code}
                        </span>
                        <span className="font-bold text-slate-900">{br.name}</span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {br.region || 'AirNav'} • {br.active_users} user aktif
                      </p>
                    </td>
                    <td className="px-3 py-3 text-[11px] font-medium text-slate-700">{br.manager_name || '—'}</td>
                    <td className="px-3 py-3 text-center font-mono text-xs font-extrabold text-slate-900">
                      {br.total_equipment}
                    </td>
                    <td className="w-36 px-3 py-3">
                      <div className="mb-1 flex items-center justify-between font-mono text-[11px] font-bold">
                        <span className={br.availability_pct >= 90 ? 'text-emerald-700' : br.availability_pct >= 75 ? 'text-amber-700' : 'text-rose-700'}>
                          {br.availability_pct}%
                        </span>
                        <span className="text-[10px] font-normal text-slate-400">
                          {br.normal_count}/{br.total_equipment}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full ${br.availability_pct >= 90 ? 'bg-emerald-500' : br.availability_pct >= 75 ? 'bg-amber-500' : 'bg-rose-500'}`}
                          style={{ width: `${Math.min(100, br.availability_pct)}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <div className="inline-flex items-center gap-1">
                        {br.fault_count > 0 && (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-700">
                            {br.fault_count} FAULT
                          </span>
                        )}
                        {br.degraded_count + br.maintenance_count > 0 && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-800">
                            {br.degraded_count + br.maintenance_count} Degr/PM
                          </span>
                        )}
                        {br.fault_count === 0 && br.degraded_count + br.maintenance_count === 0 && (
                          <span className="text-[11px] font-semibold text-emerald-600">Aman</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${br.pm_overdue > 0 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>
                        {br.pm_overdue}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center font-mono text-[11px]">
                      <span className={br.durability_alerts > 0 ? 'font-bold text-amber-700' : 'text-slate-500'}>
                        {br.durability_alerts} Part
                      </span>
                      {' / '}
                      <span className={br.low_stock_count > 0 ? 'font-bold text-rose-600' : 'text-slate-500'}>
                        {br.low_stock_count} Stok
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[11px] text-slate-600">
                      <p className="font-mono font-semibold">{formatDate(br.last_activity)}</p>
                      <p className="text-[10px] text-slate-400">{br.total_logs} total log</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setActiveBranchId(String(br.id))}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0B2545] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#134074]"
                      >
                        Pantau <ArrowRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-900">Kesiapan per Kategori CNS-ATM</h2>
            <p className="text-xs text-slate-500">Perbandingan peralatan Normal vs Perlu Perhatian</p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.by_category} barSize={26}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="category" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="normal" name="Normal / Serviceable" fill="#10b981" radius={[6, 6, 0, 0]} />
                <Bar dataKey="issue" name="Degraded / Maintenance / Fault" fill="#f59e0b" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-900">Tren Pemeliharaan Bulanan</h2>
            <p className="text-xs text-slate-500">Preventive vs Corrective &amp; Kalibrasi/Inspeksi</p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthly_trend} barSize={22}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="preventive" name="Preventive" fill="#0284c7" radius={[6, 6, 0, 0]} />
                <Bar dataKey="corrective" name="Corrective" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                <Bar dataKey="other" name="Kalibrasi / Inspeksi" fill="#6366f1" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Part Durability Proactive Reminder Panel */}
      <div className="rounded-2xl border border-amber-200/90 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-amber-50 p-1.5 text-amber-600"><Gauge className="h-4 w-4" /></div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Reminder Usia Pakai Part (Pemeliharaan Preventif Sebelum Rusak)</h2>
              <p className="text-xs text-slate-500">Part terpasang yang mendekati rata-rata usia pakainya berdasarkan catatan durability per merek.</p>
            </div>
          </div>
          <Link to="/parts" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline">
            Buka Tracker Durability <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {!data.durability_alerts || data.durability_alerts.length === 0 ? (
          <p className="rounded-xl bg-emerald-50 p-3.5 text-xs font-medium text-emerald-700">
            Seluruh part yang dipantau usia pakainya masih berada dalam batas aman.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {data.durability_alerts.map((pa) => {
              const isExpired = pa.durability_status === 'EXPIRED';
              return (
                <div key={pa.id} className={`rounded-xl border p-3.5 ${isExpired ? 'border-rose-200 bg-rose-50/40' : 'border-amber-200 bg-amber-50/40'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {scope.is_hq_national && pa.branch_code && (
                          <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">{pa.branch_code}</span>
                        )}
                        <CategoryBadge category={pa.equipment_category} />
                        <Link to={`/equipment/${pa.equipment_id}`} className="font-mono text-xs font-bold text-[#0B2545] hover:underline">
                          {pa.equipment_code}
                        </Link>
                        {pa.part_brand && (
                          <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-sky-800 ring-1 ring-slate-200">
                            {pa.part_brand}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs font-bold text-slate-900">{pa.part_name}</p>
                      <p className="text-[11px] text-slate-500">
                        Rata-rata: {formatLifeDays(pa.expected_life_days)} • Target: {formatDate(pa.next_service_due)}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-lg px-2 py-0.5 font-mono text-[11px] font-bold ${isExpired ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>
                      {isExpired ? `Lewat ${Math.abs(pa.days_remaining)}h` : `Sisa ${pa.days_remaining}h`}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div className={`h-full rounded-full ${isExpired ? 'bg-rose-500' : 'bg-amber-500'}`} style={{ width: `${Math.min(100, pa.usage_pct || 0)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Alerts Row: Urgent PM + Low Stock */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold text-slate-900">Jadwal PM Terlambat &amp; Segera</h2>
            </div>
            <Link to="/schedules" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline">
              Kelola <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.urgent_schedules.length === 0 ? (
            <p className="rounded-xl bg-emerald-50 p-3.5 text-xs font-medium text-emerald-700">Semua jadwal PM aman.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.urgent_schedules.map((s) => {
                const isOverdue = s.next_due_date < today;
                return (
                  <div key={s.id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {scope.is_hq_national && s.branch_code && (
                          <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">{s.branch_code}</span>
                        )}
                        <CategoryBadge category={s.category} />
                        <Link to={`/equipment/${s.equipment_id}`} className="truncate text-xs font-bold text-slate-800 hover:text-sky-600">
                          {s.equipment_code} — {s.title}
                        </Link>
                      </div>
                      <p className="mt-0.5 truncate text-[10px] text-slate-500">{s.location} • PIC: {s.assigned_to || '-'}</p>
                    </div>
                    <span className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${isOverdue ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'}`}>
                      {formatDate(s.next_due_date)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-rose-500" />
              <h2 className="text-sm font-bold text-slate-900">Stok Suku Cadang Menipis / Habis</h2>
            </div>
            <Link to="/parts" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline">
              Gudang <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.low_stock_parts.length === 0 ? (
            <p className="rounded-xl bg-emerald-50 p-3.5 text-xs font-medium text-emerald-700">Seluruh stok suku cadang aman.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.low_stock_parts.map((sp) => (
                <div key={sp.id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {scope.is_hq_national && sp.branch_code && (
                        <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">{sp.branch_code}</span>
                      )}
                      <p className="truncate text-xs font-bold text-slate-800">{sp.name}</p>
                    </div>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-500">{sp.part_code} • {sp.storage_location || 'Gudang'}</p>
                  </div>
                  <span className="shrink-0 rounded-md bg-rose-50 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-700 ring-1 ring-rose-200">
                    Sisa {sp.stock_qty} {sp.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Logs Row */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs xl:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Aktivitas Pekerjaan Teknisi Terbaru</h2>
            <Link to="/maintenance" className="text-xs font-semibold text-sky-600 hover:underline">Semua Log →</Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] font-semibold uppercase text-slate-500">
                  <th className="pb-2 pr-2">Tanggal</th>
                  {scope.is_hq_national && <th className="pb-2 pr-2">Cabang</th>}
                  <th className="pb-2 pr-2">Peralatan</th>
                  <th className="pb-2 pr-2">Pekerjaan</th>
                  <th className="pb-2 pr-2">Jenis</th>
                  <th className="pb-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recent_maintenance.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap py-2 pr-2 font-mono text-slate-600">{formatDate(m.start_date)}</td>
                    {scope.is_hq_national && (
                      <td className="whitespace-nowrap py-2 pr-2">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0B2545]">
                          {m.branch_code || '—'}
                        </span>
                      </td>
                    )}
                    <td className="py-2 pr-2">
                      <Link to={`/equipment/${m.equipment_id}`} className="font-mono font-bold text-slate-800 hover:text-sky-600">
                        {m.equipment_code}
                      </Link>
                    </td>
                    <td className="max-w-[220px] py-2 pr-2">
                      <p className="truncate font-medium text-slate-800">{m.title}</p>
                      <p className="text-[10px] text-slate-500">{m.technician_name}</p>
                    </td>
                    <td className="py-2 pr-2"><MaintTypeBadge type={m.type} /></td>
                    <td className="py-2"><StatusBadge status={m.condition_after} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Pergantian Part Terbaru</h2>
            <Link to="/parts" className="text-xs font-semibold text-sky-600 hover:underline">Semua →</Link>
          </div>
          <div className="space-y-2.5">
            {data.recent_replacements.map((r) => (
              <div key={r.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {scope.is_hq_national && r.branch_code && (
                      <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[9px] font-bold text-sky-300">{r.branch_code}</span>
                    )}
                    <Link to={`/equipment/${r.equipment_id}`} className="font-mono text-xs font-bold text-sky-700 hover:underline">
                      {r.equipment_code}
                    </Link>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">{formatDate(r.replacement_date)}</span>
                </div>
                <p className="mt-1 text-xs font-bold text-slate-800">
                  {r.part_name} ({r.quantity} {r.unit})
                </p>
                <span className="mt-1 inline-block rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                  {REASON_LABELS[r.reason as keyof typeof REASON_LABELS] || r.reason}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Category Quick Filter */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {(Object.keys(CATEGORY_META) as Array<keyof typeof CATEGORY_META>).map((key) => {
          const meta = CATEGORY_META[key];
          return (
            <Link key={key} to={`/equipment?category=${key}`} className="rounded-xl border border-slate-200/80 bg-white p-3 transition hover:border-sky-300">
              <CategoryBadge category={key} />
              <p className="mt-1 text-xs font-bold text-slate-800">{meta.label}</p>
              <p className="text-[10px] text-slate-500">{meta.desc}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

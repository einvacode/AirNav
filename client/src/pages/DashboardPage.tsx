import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Gauge,
  PackageOpen,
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
import { CATEGORY_META, formatDate, formatLifeDays, REASON_LABELS } from '../lib/constants';
import { CategoryBadge, MaintTypeBadge, StatusBadge } from '../components/Badges';

interface DashboardData {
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
  by_category: { category: string; total: number; normal: number; issue: number }[];
  monthly_trend: { month: string; preventive: number; corrective: number; other: number }[];
  urgent_schedules: any[];
  low_stock_parts: any[];
  durability_alerts: any[];
  recent_maintenance: any[];
  recent_replacements: any[];
}

export function DashboardPage() {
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

  const { kpis } = data;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Dashboard Pemantauan CNS-ATM
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Ringkasan kesiapan operasional peralatan, jadwal pemeliharaan berkala, dan stok suku cadang.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/equipment"
            className="inline-flex items-center gap-2 rounded-xl bg-[#0B2545] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#134074]"
          >
            <Radio className="h-4 w-4" />
            Daftar Peralatan
          </Link>
          <Link
            to="/maintenance"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Wrench className="h-4 w-4" />
            Log Pemeliharaan
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Peralatan</span>
            <div className="rounded-lg bg-sky-50 p-2 text-sky-600">
              <Radio className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-mono text-3xl font-extrabold text-slate-900">{kpis.total_equipment}</p>
          <p className="mt-1 text-xs text-slate-500">
            <span className="font-semibold text-emerald-600">{kpis.normal_count} Normal</span> •{' '}
            {kpis.degraded_count + kpis.maintenance_count + kpis.fault_count} Perlu Perhatian
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Kesiapan (Serviceable)</span>
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-mono text-3xl font-extrabold text-emerald-600">{kpis.availability_pct}%</p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${Math.min(100, kpis.availability_pct)}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Jadwal PM Mendesak</span>
            <div className="rounded-lg bg-amber-50 p-2 text-amber-600">
              <CalendarClock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-mono text-3xl font-extrabold text-slate-900">
            {kpis.pm_overdue + kpis.pm_due_soon}
          </p>
          <p className="mt-1 text-xs">
            <span className="font-semibold text-rose-600">{kpis.pm_overdue} Terlambat</span> •{' '}
            <span className="text-amber-600">{kpis.pm_due_soon} ≤ 7 hari</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Reminder Usia Part</span>
            <div className="rounded-lg bg-amber-50 p-2 text-amber-600">
              <Gauge className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-mono text-3xl font-extrabold text-amber-600">{kpis.durability_alert_count || 0}</p>
          <p className="mt-1 text-xs text-slate-500">
            Part mendekati batas usia • <span className="font-semibold text-rose-600">{kpis.low_stock_count} Stok Menipis</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Catatan Riwayat</span>
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
              <Activity className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-mono text-3xl font-extrabold text-slate-900">{kpis.total_maintenance}</p>
          <p className="mt-1 text-xs text-slate-500">
            Log Pemeliharaan • <span className="font-semibold text-indigo-600">{kpis.total_replacements} Ganti Part</span>
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Kesiapan per Kategori CNS-ATM</h2>
              <p className="text-xs text-slate-500">Perbandingan peralatan Normal vs Perlu Perhatian</p>
            </div>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.by_category} barSize={28}>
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
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Tren Pemeliharaan Bulanan</h2>
              <p className="text-xs text-slate-500">Preventive vs Corrective &amp; Kalibrasi/Inspeksi</p>
            </div>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthly_trend} barSize={24}>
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
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-amber-50 p-1.5 text-amber-600">
              <Gauge className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Reminder Usia Pakai Part (Pemeliharaan Preventif Sebelum Rusak)
              </h2>
              <p className="text-xs text-slate-500">
                Part terpasang yang mendekati rata-rata usia pakainya berdasarkan catatan durability per merek.
              </p>
            </div>
          </div>
          <Link to="/parts" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline">
            Buka Tracker Durability <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {!data.durability_alerts || data.durability_alerts.length === 0 ? (
          <p className="rounded-xl bg-emerald-50 p-4 text-xs font-medium text-emerald-700">
            Seluruh part yang dipantau usia pakainya masih berada dalam batas aman.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {data.durability_alerts.map((pa) => {
              const isExpired = pa.durability_status === 'EXPIRED';
              return (
                <div
                  key={pa.id}
                  className={`rounded-xl border p-4 ${
                    isExpired ? 'border-rose-200 bg-rose-50/40' : 'border-amber-200 bg-amber-50/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <CategoryBadge category={pa.equipment_category} />
                        <Link
                          to={`/equipment/${pa.equipment_id}`}
                          className="font-mono text-xs font-bold text-[#0B2545] hover:text-sky-600 hover:underline"
                        >
                          {pa.equipment_code}
                        </Link>
                        {pa.part_brand && (
                          <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-sky-800 ring-1 ring-slate-200">
                            Merek: {pa.part_brand}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs font-bold text-slate-900">{pa.part_name}</p>
                      <p className="text-[11px] text-slate-500">
                        Rata-rata usia: {formatLifeDays(pa.expected_life_days)} • Target rawat: {formatDate(pa.next_service_due)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold ${
                        isExpired ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {isExpired ? `Lewat ${Math.abs(pa.days_remaining)} hari` : `Sisa ${pa.days_remaining} hari`}
                    </span>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${isExpired ? 'bg-rose-500' : 'bg-amber-500'}`}
                      style={{ width: `${Math.min(100, pa.usage_pct || 0)}%` }}
                    />
                  </div>
                  {pa.durability_notes && (
                    <p className="mt-2 line-clamp-2 text-[11px] text-slate-700">{pa.durability_notes}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Alerts Row: Urgent PM + Low Stock */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Urgent PM */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold text-slate-900">Pengingat Jadwal PM Terlambat &amp; Segera</h2>
            </div>
            <Link to="/schedules" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline">
              Kelola Jadwal <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.urgent_schedules.length === 0 ? (
            <p className="rounded-xl bg-emerald-50 p-4 text-xs font-medium text-emerald-700">
              Semua jadwal pemeliharaan berkala dalam kondisi aman.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.urgent_schedules.map((s) => {
                const isOverdue = s.next_due_date < today;
                return (
                  <div key={s.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <CategoryBadge category={s.category} />
                        <Link
                          to={`/equipment/${s.equipment_id}`}
                          className="truncate text-xs font-bold text-slate-800 hover:text-sky-600"
                        >
                          {s.equipment_code} — {s.title}
                        </Link>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        {s.equipment_location} • PIC: {s.assigned_to || '-'}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold ${
                        isOverdue ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                      }`}
                    >
                      {isOverdue ? 'TERLAMBAT ' : ''}
                      {formatDate(s.next_due_date)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Low Stock */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-rose-500" />
              <h2 className="text-sm font-bold text-slate-900">Peringatan Stok Suku Cadang Menipis</h2>
            </div>
            <Link to="/parts" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline">
              Lihat Gudang <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.low_stock_parts.length === 0 ? (
            <p className="rounded-xl bg-emerald-50 p-4 text-xs font-medium text-emerald-700">
              Seluruh stok suku cadang di atas batas minimum.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.low_stock_parts.map((sp) => (
                <div key={sp.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-800">{sp.name}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {sp.part_code} • P/N: {sp.part_number} • {sp.storage_location || 'Gudang'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="inline-flex rounded-lg bg-rose-50 px-2.5 py-1 font-mono text-xs font-bold text-rose-700 ring-1 ring-rose-200">
                      Sisa {sp.stock_qty} {sp.unit}
                    </span>
                    <p className="mt-0.5 text-[10px] text-slate-400">Min: {sp.min_stock}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Logs Row */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Aktivitas Pemeliharaan Terbaru</h2>
            <Link to="/maintenance" className="text-xs font-semibold text-sky-600 hover:underline">
              Semua Log →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase text-slate-500">
                  <th className="pb-2.5 pr-3">Tanggal</th>
                  <th className="pb-2.5 pr-3">Peralatan</th>
                  <th className="pb-2.5 pr-3">Pekerjaan</th>
                  <th className="pb-2.5 pr-3">Jenis</th>
                  <th className="pb-2.5">Status Akhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recent_maintenance.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-slate-600">{formatDate(m.start_date)}</td>
                    <td className="py-2.5 pr-3">
                      <Link to={`/equipment/${m.equipment_id}`} className="font-bold text-slate-800 hover:text-sky-600">
                        {m.equipment_code}
                      </Link>
                      <p className="max-w-[180px] truncate text-[11px] text-slate-500">{m.equipment_name}</p>
                    </td>
                    <td className="max-w-[240px] py-2.5 pr-3">
                      <p className="truncate font-medium text-slate-800">{m.title}</p>
                      <p className="text-[11px] text-slate-500">Teknisi: {m.technician_name}</p>
                    </td>
                    <td className="py-2.5 pr-3">
                      <MaintTypeBadge type={m.type} />
                    </td>
                    <td className="py-2.5">
                      <StatusBadge status={m.condition_after} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Pergantian Part Terbaru</h2>
            <Link to="/parts" className="text-xs font-semibold text-sky-600 hover:underline">
              Semua →
            </Link>
          </div>
          <div className="space-y-3">
            {data.recent_replacements.map((r) => (
              <div key={r.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/equipment/${r.equipment_id}`} className="font-mono text-xs font-bold text-sky-700 hover:underline">
                    {r.equipment_code}
                  </Link>
                  <span className="font-mono text-[11px] text-slate-500">{formatDate(r.replacement_date)}</span>
                </div>
                <p className="mt-1 text-xs font-bold text-slate-800">
                  {r.part_name} ({r.quantity} {r.unit})
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                  {r.old_serial_number ? `Lama: ${r.old_serial_number}` : ''}
                  {r.new_serial_number ? ` → Baru: ${r.new_serial_number}` : ''}
                </p>
                <span className="mt-1.5 inline-block rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                  {REASON_LABELS[r.reason as keyof typeof REASON_LABELS] || r.reason}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Category Legend Footer */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(Object.keys(CATEGORY_META) as Array<keyof typeof CATEGORY_META>).map((key) => {
          const meta = CATEGORY_META[key];
          return (
            <Link
              key={key}
              to={`/equipment?category=${key}`}
              className="rounded-xl border border-slate-200/80 bg-white p-3 transition hover:border-sky-300 hover:shadow-xs"
            >
              <CategoryBadge category={key} />
              <p className="mt-1.5 text-xs font-bold text-slate-800">{meta.label}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">{meta.desc}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

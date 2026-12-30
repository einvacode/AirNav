import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Radio,
  Wrench,
  Package,
  CalendarClock,
  QrCode,
  FileBarChart2,
  HardDrive,
  Building2,
  Users,
  LogOut,
  Search,
  Menu,
  X,
  Radar,
  Globe,
  MapPin,
  Smartphone,
  ShieldCheck,
  Gauge,
  Activity,
  ClipboardCheck,
  Truck,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../lib/constants';
import { api } from '../lib/api';
import { flushOfflineQueue, getOfflineQueue, subscribeOfflineQueue } from '../lib/offlineQueue';
import type { Equipment } from '../types';

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, settings, branches, activeBranchId, setActiveBranchId, isHq, isHqAdmin, isBranchAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [quickCode, setQuickCode] = useState('');
  const [quickErr, setQuickErr] = useState('');
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineCount, setOfflineCount] = useState<number>(() => getOfflineQueue().length);
  const [syncingOffline, setSyncingOffline] = useState(false);

  const handleSyncOffline = async () => {
    setSyncingOffline(true);
    try {
      await flushOfflineQueue();
      setOfflineCount(getOfflineQueue().length);
    } finally {
      setSyncingOffline(false);
    }
  };

  useEffect(() => {
    const unsub = subscribeOfflineQueue(setOfflineCount);
    const onOnline = () => {
      setIsOnline(true);
      if (getOfflineQueue().length > 0) handleSyncOffline();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try {
      await installPrompt.userChoice;
    } catch {
      // ignore
    }
    setInstallPrompt(null);
  };

  const navItems = [
    { to: '/', label: isHq && activeBranchId === 'ALL' ? 'Command Center Pusat' : 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/equipment', label: 'Daftar Peralatan', icon: Radio },
    { to: '/operations', label: 'Shift & Tiket ATC', icon: ClipboardCheck },
    { to: '/maintenance', label: 'Riwayat Pemeliharaan', icon: Wrench },
    { to: '/parts', label: 'Ganti Part & Stok', icon: Package },
    { to: '/logistics', label: 'RMA, Mutasi & Hour Meter', icon: Truck },
    { to: '/schedules', label: 'Jadwal PM Berkala', icon: CalendarClock },
    { to: '/tools', label: 'Alat Ukur & Kalibrasi', icon: Gauge },
    { to: '/qa-amo', label: 'QA & Keandalan ICAO', icon: Activity },
    { to: '/qr-labels', label: 'QR Code & Scan', icon: QrCode },
    { to: '/reports', label: 'Laporan PDF / Excel', icon: FileBarChart2 },
    ...(isHq || isBranchAdmin ? [{ to: '/branches', label: 'Cabang / Lokasi', icon: Building2 }] : []),
    ...(isHq || isBranchAdmin || user?.role === 'branch_lead' ? [{ to: '/audit', label: 'Audit & AMO', icon: ShieldCheck }] : []),
    ...(isHqAdmin ? [{ to: '/backup', label: 'Backup & Update', icon: HardDrive }] : []),
    { to: '/settings', label: 'Pengguna & Profil', icon: Users },
  ];

  const handleQuickLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCode.trim()) return;
    setQuickErr('');
    try {
      const eq = await api.get<Equipment>(`/equipment/lookup?q=${encodeURIComponent(quickCode.trim())}`);
      setQuickCode('');
      navigate(`/equipment/${eq.id}`);
    } catch (err: any) {
      setQuickErr(err.message || 'Alat tidak ditemukan');
      setTimeout(() => setQuickErr(''), 3500);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#f4f7fb]">
      {sidebarOpen && (
        <div className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-[#0B2545] text-slate-200 transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            {settings.company_logo ? (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-lg shadow-sky-900/40">
                <img src={`/uploads/${settings.company_logo}`} alt="Logo" className="h-full w-full object-contain" />
              </div>
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-lg shadow-sky-900/40">
                <Radar className="h-6 w-6" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-base font-extrabold tracking-tight text-white">SIPAL</span>
                <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                  AirNav
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-400">
                {isHq ? 'Multi-Tenant Pusat' : user?.branch_code || 'CNS-ATM'}
              </p>
            </div>
          </div>
          <button className="rounded-lg p-1 text-slate-400 hover:text-white lg:hidden" onClick={() => setSidebarOpen(false)}>
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-sky-500/20 text-sky-300 shadow-xs ring-1 ring-sky-400/30'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`
                }
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="border-t border-white/10 p-4">
          <div className="mb-3 rounded-xl bg-white/5 p-3">
            <p className="truncate text-sm font-semibold text-white">{user?.full_name}</p>
            <p className="truncate text-[11px] text-sky-300">{user ? ROLE_LABELS[user.role] : ''}</p>
            <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
              {isHq ? 'Kantor Pusat (Semua Lokasi)' : `${user?.branch_code || ''} — ${user?.branch_name || ''}`}
            </p>
          </div>
          {installPrompt && (
            <button
              type="button"
              onClick={handleInstallPwa}
              className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500/20 px-3 py-2 text-xs font-bold text-sky-200 ring-1 ring-sky-400/40 transition hover:bg-sky-500/30 hover:text-white"
            >
              <Smartphone className="h-4 w-4" />
              Install Aplikasi (PWA)
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-200"
          >
            <LogOut className="h-4 w-4" />
            Keluar Aplikasi
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar with Multi-Tenant Scope Switcher */}
        <header className="no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/90 bg-white/95 px-4 py-2.5 backdrop-blur-md lg:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            {isHq ? (
              <div className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-1.5">
                <Globe className="h-4 w-4 shrink-0 text-sky-700" />
                <span className="hidden text-[11px] font-bold text-sky-900 sm:inline">Pantau Lokasi:</span>
                <select
                  value={activeBranchId}
                  onChange={(e) => setActiveBranchId(e.target.value)}
                  className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-xs font-bold text-[#0B2545] focus:border-sky-500 focus:outline-none"
                >
                  <option value="ALL">🌐 Semua Cabang / Nasional ({branches.length} Lokasi)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      [{b.code}] {b.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
                <MapPin className="h-4 w-4 shrink-0 text-sky-700" />
                <div>
                  <p className="text-xs font-extrabold text-[#0B2545]">
                    {user?.branch_code} — {user?.branch_name}
                  </p>
                  <p className="text-[10px] text-slate-500">{settings.org_name || 'AirNav Indonesia'}</p>
                </div>
              </div>
            )}
          </div>

          {/* Offline Field Sync Indicator + Quick QR / Asset Code Lookup */}
          <div className="flex flex-wrap items-center gap-2">
            {(!isOnline || offlineCount > 0) && (
              <div
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold ${
                  !isOnline
                    ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
                    : 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
                }`}
              >
                <WifiOff className="h-3.5 w-3.5" />
                <span>
                  {!isOnline
                    ? `Mode Offline${offlineCount > 0 ? ` (${offlineCount} antrean)` : ''}`
                    : `${offlineCount} Data Offline Siap Sync`}
                </span>
                {isOnline && offlineCount > 0 && (
                  <button
                    type="button"
                    disabled={syncingOffline}
                    onClick={handleSyncOffline}
                    className="ml-1 inline-flex items-center gap-1 rounded-lg bg-[#0B2545] px-2 py-0.5 text-[10px] font-bold text-white"
                  >
                    <RefreshCw className={`h-3 w-3 ${syncingOffline ? 'animate-spin' : ''}`} />
                    Sync
                  </button>
                )}
              </div>
            )}
          <form onSubmit={handleQuickLookup} className="relative flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={quickCode}
                onChange={(e) => setQuickCode(e.target.value)}
                placeholder="Scan QR / Cari Kode Alat / S/N..."
                className="w-52 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-800 transition focus:border-sky-500 focus:bg-white focus:outline-none sm:w-64"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-[#0B2545] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#134074]"
            >
              Buka Alat
            </button>
            {quickErr && (
              <div className="absolute top-full right-0 mt-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
                {quickErr}
              </div>
            )}
          </form>
          </div>
        </header>

        {/* Keyed by activeBranchId so HQ switching branch instantaneously reloads scoped views */}
        <main key={activeBranchId} className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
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
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../lib/constants';
import { api } from '../lib/api';
import { flushOfflineQueue, getOfflineQueue, subscribeOfflineQueue } from '../lib/offlineQueue';
import type { Equipment } from '../types';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badge?: string;
}

interface NavGroup {
  id: string;
  title: string;
  items: NavItem[];
}

const SIDEBAR_COLLAPSED_KEY = 'sipal_sidebar_collapsed';
const SIDEBAR_GROUPS_KEY = 'sipal_sidebar_closed_groups';

function getInitials(name?: string) {
  if (!name) return 'AN';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, settings, branches, activeBranchId, setActiveBranchId, isHq, isHqAdmin, isBranchAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(SIDEBAR_GROUPS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [quickCode, setQuickCode] = useState('');
  const [quickErr, setQuickErr] = useState('');
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineCount, setOfflineCount] = useState<number>(() => getOfflineQueue().length);
  const [syncingOffline, setSyncingOffline] = useState(false);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleGroup = (id: string) => {
    setClosedGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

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

  const navGroups: NavGroup[] = useMemo(() => {
    const groups: NavGroup[] = [
      {
        id: 'overview',
        title: 'Operasional Utama',
        items: [
          {
            to: '/',
            label: isHq && activeBranchId === 'ALL' ? 'Command Center' : 'Dashboard',
            icon: LayoutDashboard,
            end: true,
          },
          { to: '/operations', label: 'Shift & Tiket ATC', icon: ClipboardCheck, badge: '24/7' },
        ],
      },
      {
        id: 'maintenance',
        title: 'Aset & Pemeliharaan',
        items: [
          { to: '/equipment', label: 'Daftar Peralatan', icon: Radio },
          { to: '/maintenance', label: 'Riwayat Pemeliharaan', icon: Wrench, badge: 'RTS' },
          { to: '/schedules', label: 'Jadwal PM Berkala', icon: CalendarClock },
          { to: '/qr-labels', label: 'QR Code & Scan', icon: QrCode },
        ],
      },
      {
        id: 'logistics',
        title: 'Logistik & Suku Cadang',
        items: [
          { to: '/parts', label: 'Ganti Part & Stok', icon: Package },
          { to: '/logistics', label: 'RMA, Mutasi & Hour Meter', icon: Truck },
        ],
      },
      {
        id: 'qa_amo',
        title: 'Mutu, Kalibrasi & AMO',
        items: [
          { to: '/tools', label: 'Alat Ukur & Kalibrasi', icon: Gauge },
          { to: '/qa-amo', label: 'QA & Keandalan ICAO', icon: Activity },
          ...(isHq || isBranchAdmin || user?.role === 'branch_lead'
            ? [{ to: '/audit', label: 'Audit & AMO', icon: ShieldCheck }]
            : []),
          { to: '/reports', label: 'Laporan PDF / Excel', icon: FileBarChart2 },
        ],
      },
      {
        id: 'admin',
        title: 'Administrasi Sistem',
        items: [
          ...(isHq || isBranchAdmin ? [{ to: '/branches', label: 'Cabang / Lokasi', icon: Building2 }] : []),
          ...(isHqAdmin ? [{ to: '/backup', label: 'Backup & Update', icon: HardDrive }] : []),
          { to: '/settings', label: 'Pengguna & Profil', icon: Users },
        ],
      },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [isHq, activeBranchId, isBranchAdmin, isHqAdmin, user?.role]);

  // Keep the group containing the active route expanded automatically
  useEffect(() => {
    const activeGroup = navGroups.find((g) =>
      g.items.some((item) =>
        item.end ? location.pathname === item.to : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
      )
    );
    if (activeGroup && closedGroups[activeGroup.id]) {
      setClosedGroups((prev) => ({ ...prev, [activeGroup.id]: false }));
    }
  }, [location.pathname, navGroups]);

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
        <div className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-[1px] lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Professional Grouped & Collapsible Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex h-screen flex-col border-r border-white/10 bg-gradient-to-b from-[#091E3A] via-[#0B2545] to-[#071A33] text-slate-200 shadow-xl transition-all duration-200 lg:sticky lg:top-0 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'w-64 lg:w-[76px]' : 'w-64 lg:w-[264px]'}`}
      >
        {/* Brand Header */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-white/10 ${
            collapsed ? 'justify-between px-4 lg:justify-center lg:px-2' : 'justify-between px-4'
          }`}
        >
          <div className={`flex min-w-0 items-center gap-2.5 ${collapsed ? 'lg:gap-0' : ''}`}>
            {settings.company_logo ? (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-md shadow-sky-950/50 ring-1 ring-white/20">
                <img src={`/uploads/${settings.company_logo}`} alt="Logo" className="h-full w-full object-contain" />
              </div>
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-md shadow-sky-950/50 ring-1 ring-sky-300/30">
                <Radar className="h-5 w-5" />
              </div>
            )}
            <div className={`min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[15px] font-extrabold tracking-tight text-white">SIPAL</span>
                <span className="shrink-0 rounded-md bg-sky-400/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300 ring-1 ring-sky-400/25">
                  AirNav
                </span>
              </div>
              <p className="truncate text-[10.5px] font-medium text-slate-400">
                {isHq ? 'CNS-ATM Command Center' : `Unit ${user?.branch_code || 'CNS-ATM'}`}
              </p>
            </div>
          </div>

          {/* Mobile close */}
          <button
            type="button"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label="Tutup menu"
          >
            <X className="h-5 w-5" />
          </button>

          {/* Desktop collapse toggle */}
          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Ciutkan Sidebar"
              className="hidden rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white lg:inline-flex"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Expand toggle strip when collapsed on desktop */}
        {collapsed && (
          <div className="hidden justify-center border-b border-white/10 py-2 lg:flex">
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Perluas Sidebar"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-sky-300"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Categorized Navigation */}
        <nav className="sidebar-scroll flex-1 overflow-y-auto px-2.5 py-3">
          <div className="space-y-3.5">
            {navGroups.map((group, groupIdx) => {
              const isClosed = Boolean(closedGroups[group.id]) && !collapsed;
              return (
                <div
                  key={group.id}
                  className={groupIdx > 0 ? 'border-t border-white/[0.07] pt-3' : ''}
                >
                  {/* Group Header (hidden in desktop mini-rail mode) */}
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    className={`mb-1.5 flex w-full items-center justify-between rounded-md px-2.5 py-0.5 text-left transition hover:text-slate-200 ${
                      collapsed ? 'lg:hidden' : ''
                    }`}
                  >
                    <span className="text-[10px] font-bold tracking-[0.11em] text-slate-400/85 uppercase">
                      {group.title}
                    </span>
                    <ChevronDown
                      className={`h-3 w-3 text-slate-500 transition-transform duration-150 ${
                        isClosed ? '-rotate-90' : ''
                      }`}
                    />
                  </button>

                  {!isClosed && (
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        return (
                          <NavLink
                            key={item.to}
                            to={item.to}
                            end={item.end}
                            title={collapsed ? `${item.label} (${group.title})` : undefined}
                            onClick={() => setSidebarOpen(false)}
                            className={({ isActive }) =>
                              `group relative flex items-center rounded-xl py-2 text-[13px] font-medium transition-all duration-150 ${
                                collapsed
                                  ? 'gap-3 px-3 lg:justify-center lg:gap-0 lg:px-0'
                                  : 'gap-2.5 px-3'
                              } ${
                                isActive
                                  ? 'bg-gradient-to-r from-sky-500/22 via-sky-500/12 to-transparent text-white shadow-xs ring-1 ring-sky-400/30'
                                  : 'text-slate-300/90 hover:bg-white/[0.06] hover:text-white'
                              }`
                            }
                          >
                            {({ isActive }) => (
                              <>
                                {isActive && (
                                  <span
                                    aria-hidden="true"
                                    className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]"
                                  />
                                )}
                                <Icon
                                  className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                                    isActive ? 'text-sky-300' : 'text-slate-400 group-hover:text-sky-300'
                                  }`}
                                />
                                <span className={`min-w-0 flex-1 truncate ${collapsed ? 'lg:hidden' : ''}`}>
                                  {item.label}
                                </span>
                                {item.badge && (
                                  <span
                                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wide ${
                                      collapsed ? 'lg:hidden' : ''
                                    } ${
                                      isActive
                                        ? 'bg-sky-400/25 text-sky-200'
                                        : 'bg-white/[0.07] text-slate-400 group-hover:bg-white/10 group-hover:text-slate-200'
                                    }`}
                                  >
                                    {item.badge}
                                  </span>
                                )}
                              </>
                            )}
                          </NavLink>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        {/* Compact Profile & Actions Footer */}
        <div className="shrink-0 border-t border-white/10 bg-[#07182E]/80 p-3">
          {installPrompt && (
            <button
              type="button"
              onClick={handleInstallPwa}
              title="Install Aplikasi (PWA)"
              className={`mb-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500/20 px-2.5 py-2 text-xs font-bold text-sky-200 ring-1 ring-sky-400/35 transition hover:bg-sky-500/30 hover:text-white ${
                collapsed ? 'lg:px-0' : ''
              }`}
            >
              <Smartphone className="h-4 w-4 shrink-0" />
              <span className={collapsed ? 'lg:hidden' : ''}>Install Aplikasi (PWA)</span>
            </button>
          )}

          <div
            className={`flex items-center gap-2.5 rounded-xl bg-white/[0.05] p-2 ring-1 ring-white/[0.07] ${
              collapsed ? 'lg:flex-col lg:gap-2 lg:bg-transparent lg:p-0 lg:ring-0' : ''
            }`}
          >
            <div className="relative shrink-0" title={`${user?.full_name || ''} — ${user ? ROLE_LABELS[user.role] : ''}`}>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 text-xs font-extrabold text-white shadow-inner">
                {getInitials(user?.full_name)}
              </div>
              <span
                className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#07182E] ${
                  isOnline ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
                title={isOnline ? 'Online' : 'Offline'}
              />
            </div>

            <div className={`min-w-0 flex-1 ${collapsed ? 'lg:hidden' : ''}`}>
              <p className="truncate text-xs font-bold text-white">{user?.full_name}</p>
              <p className="truncate text-[10.5px] font-medium text-sky-300/90">
                {user ? ROLE_LABELS[user.role] : ''}
              </p>
              <p className="truncate font-mono text-[9.5px] text-slate-400">
                {isHq ? 'HQ Nasional' : `${user?.branch_code || ''} · ${user?.branch_name || ''}`}
              </p>
            </div>

            <button
              type="button"
              onClick={logout}
              title="Keluar Aplikasi"
              aria-label="Keluar Aplikasi"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition hover:border-rose-400/30 hover:bg-rose-500/20 hover:text-rose-200"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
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
              aria-label="Buka menu navigasi"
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
                      {Number(b.is_central_warehouse) === 1 ? `🏢 [${b.code}] ${b.name} (Gudang Pusat)` : `[${b.code}] ${b.name}`}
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

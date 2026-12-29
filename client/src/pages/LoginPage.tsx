import React, { useState } from 'react';
import { Radar, ShieldCheck, Lock, User as UserIcon, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login, settings } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(username, password);
    } catch (err: any) {
      setError(err.message || 'Login gagal');
    } finally {
      setSubmitting(false);
    }
  };

  const quickFill = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError('');
  };

  return (
    <div className="flex min-h-screen bg-[#071930]">
      {/* Left Hero Panel */}
      <div className="relative hidden flex-1 flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0B2545] via-[#134074] to-[#0B2545] p-12 text-white lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-15"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, #38bdf8 0%, transparent 45%), radial-gradient(circle at 80% 75%, #0284c7 0%, transparent 45%)',
          }}
        />
        <div className="relative z-10 flex items-center gap-3.5">
          {settings.company_logo ? (
            <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl bg-white p-1.5 shadow-lg">
              <img
                src={`/uploads/${settings.company_logo}`}
                alt="Logo Perusahaan"
                className="h-full w-full object-contain"
              />
            </div>
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/20 ring-1 ring-sky-400/40">
              <Radar className="h-7 w-7 text-sky-300" />
            </div>
          )}
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              {settings.org_name || 'SIPAL AirNav'}
            </h1>
            <p className="text-xs text-sky-200/85">
              {settings.branch_name || 'Perum LPPNPI — Divisi Teknik CNS-ATM'}
              {settings.branch_code ? ` (${settings.branch_code})` : ''}
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-sky-400/15 px-3.5 py-1 text-xs font-semibold text-sky-200 ring-1 ring-sky-400/30">
            <ShieldCheck className="h-4 w-4" />
            Monitoring Siklus Hidup Peralatan Navigasi Penerbangan
          </div>
          <h2 className="text-4xl leading-tight font-extrabold tracking-tight">
            Riwayat Lengkap Peralatan dari Pengadaan hingga Penggantian Part.
          </h2>
          <p className="text-sm leading-relaxed text-slate-300">
            {settings.company_profile ||
              'Pantau seluruh peralatan Komunikasi (COM), Navigasi (NAV), Surveillance (SUR), Otomasi (ATM), dan Fasilitas Penunjang (SUP) secara terpusat: tanggal beli, instalasi & commissioning, pemeliharaan berkala, pergantian suku cadang, QR Code aset, hingga laporan audit PDF & Excel.'}
          </p>
          {settings.company_address && (
            <p className="text-xs text-sky-200/75">
              {settings.company_address}
              {settings.company_phone ? ` • Telp: ${settings.company_phone}` : ''}
            </p>
          )}

          <div className="grid grid-cols-3 gap-3 pt-2">
            {[
              { k: 'Lifecycle Card', v: 'Beli → Pasang → Rawat' },
              { k: 'Part Traceability', v: 'S/N Lama & Baru + Stok' },
              { k: 'Ready LAN & QR', v: 'Multi-User & Label Aset' },
            ].map((item) => (
              <div key={item.k} className="rounded-xl bg-white/5 p-3.5 ring-1 ring-white/10">
                <p className="text-xs font-bold text-sky-300">{item.k}</p>
                <p className="mt-1 text-[11px] text-slate-300">{item.v}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-400">
          Sistem Informasi Pemeliharaan Alat (SIPAL) • SQLite Lokal &amp; Jaringan LAN Kantor
        </p>
      </div>

      {/* Right Login Form */}
      <div className="flex w-full items-center justify-center bg-[#f4f7fb] p-6 lg:w-[480px]">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl shadow-slate-900/5 ring-1 ring-slate-200">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            {settings.company_logo ? (
              <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-1">
                <img src={`/uploads/${settings.company_logo}`} alt="Logo" className="h-full w-full object-contain" />
              </div>
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0B2545] text-sky-300">
                <Radar className="h-6 w-6" />
              </div>
            )}
            <div>
              <h1 className="text-lg font-extrabold text-slate-900">{settings.org_name || 'SIPAL AirNav'}</h1>
              <p className="text-xs text-slate-500">{settings.branch_name || 'Pemeliharaan Peralatan CNS-ATM'}</p>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-slate-900">Masuk ke Aplikasi</h2>
          <p className="mt-1 text-sm text-slate-500">Gunakan akun Admin, Teknisi, atau Viewer yang terdaftar.</p>

          {error && (
            <div className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 ring-1 ring-rose-200">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Username</label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-4 pl-10 text-sm text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
                  placeholder="Masukkan username"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-4 pl-10 text-sm text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
                  placeholder="Masukkan password"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B2545] py-3 text-sm font-bold text-white shadow-md shadow-blue-950/20 transition hover:bg-[#134074] disabled:opacity-60"
            >
              {submitting ? 'Memverifikasi...' : 'Masuk Aplikasi'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {/* Default Multi-Tenant Accounts Helper (automatically hidden when HIDE_DEMO_ACCOUNTS=true) */}
          {!settings.hide_demo_accounts && (
            <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Akun Demo Multi-Tenant (Klik untuk Isi Otomatis)
              </p>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {[
                  { label: 'Admin Pusat', sub: 'Semua Lokasi', u: 'admin', p: 'admin123' },
                  { label: 'Monitor Pusat', sub: 'HQ Viewer', u: 'pusat', p: 'pusat123' },
                  { label: 'Pimpinan SUB', sub: 'Cabang WARR', u: 'pimpinan_sub', p: 'pimpinan123' },
                  { label: 'Admin CGK', sub: 'Cabang WIII', u: 'admin_cgk', p: 'cabang123' },
                  { label: 'Teknisi CGK', sub: 'Cabang WIII', u: 'teknisi', p: 'teknisi123' },
                  { label: 'Teknisi SUB', sub: 'Cabang WARR', u: 'teknisi_sub', p: 'teknisi123' },
                ].map((acc) => (
                  <button
                    key={acc.u}
                    type="button"
                    onClick={() => quickFill(acc.u, acc.p)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left transition hover:border-sky-400 hover:bg-sky-50/50"
                  >
                    <p className="text-[11px] font-bold text-slate-800">{acc.label}</p>
                    <p className="text-[10px] text-sky-700">{acc.sub}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

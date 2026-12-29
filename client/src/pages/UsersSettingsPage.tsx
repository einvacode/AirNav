import React, { useEffect, useState } from 'react';
import { Building2, KeyRound, Plus, Shield, UserCheck, UserX } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Role, User } from '../types';
import { ROLE_LABELS } from '../lib/constants';
import { Modal } from '../components/Modal';

export function UsersSettingsPage() {
  const { user, isAdmin, settings, setSettings } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [userModal, setUserModal] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Own password
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });

  // Branch settings
  const [branchForm, setBranchForm] = useState({
    org_name: settings.org_name || '',
    branch_name: settings.branch_name || '',
    branch_code: settings.branch_code || '',
  });

  // New user form
  const [uForm, setUForm] = useState({
    username: '',
    full_name: '',
    nip: '',
    role: 'technician' as Role,
    unit: 'Teknik CNS-ATM',
    password: '',
  });

  useEffect(() => {
    setBranchForm({
      org_name: settings.org_name || '',
      branch_name: settings.branch_name || '',
      branch_code: settings.branch_code || '',
    });
  }, [settings]);

  const loadUsers = () => {
    if (!isAdmin) return;
    api.get<User[]>('/auth/users').then(setUsers).catch(() => {});
  };

  useEffect(() => {
    loadUsers();
  }, [isAdmin]);

  const flash = (msg: string, isErr = false) => {
    if (isErr) {
      setError(msg);
      setMessage('');
    } else {
      setMessage(msg);
      setError('');
    }
    setTimeout(() => {
      setMessage('');
      setError('');
    }, 4000);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/auth/change-password', pwForm);
      setPwForm({ current_password: '', new_password: '' });
      flash('Password berhasil diperbarui.');
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await api.put<any>('/auth/settings', branchForm);
      setSettings(updated);
      flash('Pengaturan kop cabang AirNav berhasil disimpan.');
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/auth/users', uForm);
      setUserModal(false);
      setUForm({ username: '', full_name: '', nip: '', role: 'technician', unit: 'Teknik CNS-ATM', password: '' });
      loadUsers();
      flash('Akun pengguna baru berhasil dibuat.');
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const toggleUserActive = async (u: User) => {
    try {
      await api.put(`/auth/users/${u.id}`, { is_active: u.is_active ? 0 : 1 });
      loadUsers();
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
          Pengguna, Hak Akses &amp; Pengaturan Cabang
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Kelola akun Admin/Teknisi/Viewer, kop laporan cabang AirNav, dan keamanan kata sandi.
        </p>
      </div>

      {message && (
        <div className="rounded-xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
          {error}
        </div>
      )}

      {/* Admin: Users Management */}
      {isAdmin && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-sky-700" />
              <h2 className="text-base font-bold text-slate-900">Manajemen Pengguna Multi-User</h2>
            </div>
            <button
              type="button"
              onClick={() => setUserModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
            >
              <Plus className="h-4 w-4" /> Tambah Pengguna
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                  <th className="px-4 py-2.5">Username</th>
                  <th className="px-4 py-2.5">Nama Lengkap &amp; NIP</th>
                  <th className="px-4 py-2.5">Unit</th>
                  <th className="px-4 py-2.5">Hak Akses</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-mono font-bold text-slate-800">{u.username}</td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-800">{u.full_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{u.nip || '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{u.unit}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700">
                        {ROLE_LABELS[u.role]}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {u.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {u.id !== user?.id && (
                        <button
                          type="button"
                          onClick={() => toggleUserActive(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {u.is_active ? <UserX className="h-3.5 w-3.5 text-rose-500" /> : <UserCheck className="h-3.5 w-3.5 text-emerald-600" />}
                          {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Branch Kop Settings (Admin) */}
        {isAdmin && (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <div className="mb-4 flex items-center gap-2">
              <Building2 className="h-5 w-5 text-sky-700" />
              <h2 className="text-base font-bold text-slate-900">Identitas Cabang / Kop Laporan PDF</h2>
            </div>
            <form onSubmit={handleSaveBranch} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Instansi</label>
                <input
                  value={branchForm.org_name}
                  onChange={(e) => setBranchForm({ ...branchForm, org_name: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Cabang / Unit</label>
                <input
                  value={branchForm.branch_name}
                  onChange={(e) => setBranchForm({ ...branchForm, branch_name: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Kode Lokasi ICAO / IATA</label>
                <input
                  value={branchForm.branch_code}
                  onChange={(e) => setBranchForm({ ...branchForm, branch_code: e.target.value })}
                  placeholder="WIII / CGK"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white hover:bg-[#134074]"
              >
                Simpan Pengaturan Cabang
              </button>
            </form>
          </div>
        )}

        {/* Change Own Password */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-sky-700" />
            <h2 className="text-base font-bold text-slate-900">Ganti Password Akun Anda ({user?.username})</h2>
          </div>
          <form onSubmit={handleChangePassword} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Password Saat Ini</label>
              <input
                required
                type="password"
                value={pwForm.current_password}
                onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Password Baru (min. 6 karakter)</label>
              <input
                required
                minLength={6}
                type="password"
                value={pwForm.new_password}
                onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-sky-600 px-5 py-2 text-xs font-bold text-white hover:bg-sky-700"
            >
              Perbarui Password
            </button>
          </form>
        </div>
      </div>

      {/* Add User Modal */}
      <Modal open={userModal} onClose={() => setUserModal(false)} title="Tambah Akun Pengguna Baru" size="md">
        <form onSubmit={handleCreateUser} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Username *</label>
            <input
              required
              value={uForm.username}
              onChange={(e) => setUForm({ ...uForm, username: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Lengkap *</label>
            <input
              required
              value={uForm.full_name}
              onChange={(e) => setUForm({ ...uForm, full_name: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">NIP</label>
              <input
                value={uForm.nip}
                onChange={(e) => setUForm({ ...uForm, nip: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Hak Akses (Role) *</label>
              <select
                value={uForm.role}
                onChange={(e) => setUForm({ ...uForm, role: e.target.value as Role })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="technician">Teknisi CNS-ATM (Input &amp; Edit)</option>
                <option value="viewer">Viewer / Supervisor (Lihat &amp; Export)</option>
                <option value="admin">Administrator (Penuh)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Unit Kerja</label>
            <input
              value={uForm.unit}
              onChange={(e) => setUForm({ ...uForm, unit: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Password Awal (min. 6 karakter) *</label>
            <input
              required
              minLength={6}
              type="password"
              value={uForm.password}
              onChange={(e) => setUForm({ ...uForm, password: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUserModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">
              Buat Akun
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

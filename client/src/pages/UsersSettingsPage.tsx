import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Download,
  Edit2,
  FileText,
  Image as ImageIcon,
  KeyRound,
  Plus,
  Shield,
  Trash2,
  Upload,
  UserCheck,
  UserCircle2,
  UserX,
  Bell,
  Send,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Role, User } from '../types';
import { ATSEP_RATING_OPTIONS, formatDate, ROLE_LABELS } from '../lib/constants';
import { Modal } from '../components/Modal';

export function UsersSettingsPage() {
  const { user, isHqAdmin, canManageUsers, branches, activeBranchId, settings, setSettings, refreshMe } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [userModal, setUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Own profile
  const [profileForm, setProfileForm] = useState({
    full_name: user?.full_name || '',
    nip: user?.nip || '',
    unit: user?.unit || '',
  });

  // Own password
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });

  // Branch & Company Profile settings
  const [branchForm, setBranchForm] = useState({
    org_name: settings.org_name || '',
    branch_name: settings.branch_name || '',
    branch_code: settings.branch_code || '',
    company_address: settings.company_address || '',
    company_phone: settings.company_phone || '',
    company_email: settings.company_email || '',
    company_website: settings.company_website || '',
    company_profile: settings.company_profile || '',
  });
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  // Operational Alert Notifications (Telegram / WhatsApp Webhook — Feature #6)
  const [notifyForm, setNotifyForm] = useState({
    notify_enabled: false,
    telegram_bot_token: '',
    telegram_has_token: false,
    telegram_token_preview: '',
    telegram_chat_id: '',
    webhook_url: '',
    notify_on_fault: true,
    notify_on_ticket: true,
    notify_on_rts: false,
    notify_on_notam: true,
  });
  const [testingNotify, setTestingNotify] = useState(false);

  // Create / Edit user form (HQ Admin / Branch Admin)
  const [uForm, setUForm] = useState({
    username: '',
    full_name: '',
    nip: '',
    role: 'technician' as Role,
    branch_id: '',
    unit: 'Teknik CNS-ATM',
    password: '',
    atsep_license_no: '',
    atsep_ratings: '',
    atsep_valid_until: '',
    inspector_auth: 0,
  });

  const toggleRating = (code: string) => {
    const curr = uForm.atsep_ratings
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const next = curr.includes(code) ? curr.filter((c) => c !== code) : [...curr, code];
    setUForm({ ...uForm, atsep_ratings: next.join(',') });
  };

  useEffect(() => {
    if (user) {
      setProfileForm({
        full_name: user.full_name || '',
        nip: user.nip || '',
        unit: user.unit || '',
      });
    }
  }, [user]);

  useEffect(() => {
    setBranchForm({
      org_name: settings.org_name || '',
      branch_name: settings.branch_name || '',
      branch_code: settings.branch_code || '',
      company_address: settings.company_address || '',
      company_phone: settings.company_phone || '',
      company_email: settings.company_email || '',
      company_website: settings.company_website || '',
      company_profile: settings.company_profile || '',
    });
  }, [settings]);

  const loadUsers = () => {
    if (!canManageUsers) return;
    const qs = isHqAdmin && activeBranchId !== 'ALL' ? `?branch_id=${activeBranchId}` : '';
    api.get<User[]>(`/auth/users${qs}`).then(setUsers).catch(() => {});
  };

  useEffect(() => {
    loadUsers();
    if (isHqAdmin) {
      api
        .get<any>('/auth/notifications')
        .then((n) => setNotifyForm((f) => ({ ...f, ...n, telegram_bot_token: '' })))
        .catch(() => {});
    }
  }, [canManageUsers, activeBranchId, isHqAdmin]);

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
    }, 4500);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.put('/auth/profile', profileForm);
      await refreshMe();
      loadUsers();
      flash('Profil nama & unit Anda berhasil diperbarui.');
    } catch (err: any) {
      flash(err.message, true);
    }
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
      flash('Profil perusahaan & kop laporan berhasil disimpan.');
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const fd = new FormData();
      fd.append('logo', file);
      const res = await api.post<{ message: string; settings: any }>('/auth/logo', fd);
      setSettings(res.settings);
      flash(res.message);
    } catch (err: any) {
      flash(err.message, true);
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleDeleteLogo = async () => {
    if (!confirm('Hapus logo perusahaan dan kembali ke ikon bawaan?')) return;
    try {
      const res = await api.delete<{ message: string; settings: any }>('/auth/logo');
      setSettings(res.settings);
      flash(res.message);
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const handleCompanyDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    try {
      const fd = new FormData();
      fd.append('document', file);
      const res = await api.post<{ message: string; settings: any }>('/auth/company-doc', fd);
      setSettings(res.settings);
      flash(res.message);
    } catch (err: any) {
      flash(err.message, true);
    } finally {
      setUploadingDoc(false);
      if (docInputRef.current) docInputRef.current.value = '';
    }
  };

  const handleDeleteCompanyDoc = async () => {
    if (!confirm('Hapus dokumen profil perusahaan ini?')) return;
    try {
      const res = await api.delete<{ message: string; settings: any }>('/auth/company-doc');
      setSettings(res.settings);
      flash(res.message);
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const openCreateModal = () => {
    setEditingUser(null);
    const defaultBranch = isHqAdmin
      ? (activeBranchId !== 'ALL' ? activeBranchId : (branches[0] ? String(branches[0].id) : ''))
      : (user?.branch_id ? String(user.branch_id) : '');
    setUForm({
      username: '',
      full_name: '',
      nip: '',
      role: 'technician',
      branch_id: defaultBranch,
      unit: 'Teknik CNS-ATM',
      password: '',
      atsep_license_no: '',
      atsep_ratings: 'COM,NAV,SUP',
      atsep_valid_until: '',
      inspector_auth: 0,
    });
    setUserModal(true);
  };

  const openEditModal = (u: User) => {
    setEditingUser(u);
    setUForm({
      username: u.username,
      full_name: u.full_name,
      nip: u.nip || '',
      role: u.role,
      branch_id: u.branch_id ? String(u.branch_id) : '',
      unit: u.unit || '',
      password: '',
      atsep_license_no: u.atsep_license_no || '',
      atsep_ratings: u.atsep_ratings || '',
      atsep_valid_until: u.atsep_valid_until || '',
      inspector_auth: Number(u.inspector_auth || 0),
    });
    setUserModal(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const isTargetHq = uForm.role === 'hq_admin' || uForm.role === 'hq_viewer';
      if (editingUser) {
        const payload: any = {
          username: uForm.username,
          full_name: uForm.full_name,
          nip: uForm.nip,
          role: uForm.role,
          branch_id: isTargetHq ? null : (uForm.branch_id ? Number(uForm.branch_id) : null),
          unit: uForm.unit,
          atsep_license_no: uForm.atsep_license_no,
          atsep_ratings: uForm.atsep_ratings,
          atsep_valid_until: uForm.atsep_valid_until,
          inspector_auth: uForm.inspector_auth,
        };
        if (uForm.password.trim()) {
          payload.password = uForm.password;
        }
        await api.put(`/auth/users/${editingUser.id}`, payload);
        if (editingUser.id === user?.id) {
          await refreshMe();
        }
        flash(`Data pengguna "${uForm.full_name}" berhasil diperbarui.`);
      } else {
        await api.post('/auth/users', {
          ...uForm,
          branch_id: isTargetHq ? null : (uForm.branch_id ? Number(uForm.branch_id) : null),
        });
        flash('Akun pengguna baru berhasil dibuat.');
      }
      setUserModal(false);
      setEditingUser(null);
      loadUsers();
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
          Kelola akun Admin/Teknisi/Viewer, ubah nama/username pengguna, kop laporan cabang AirNav, dan kata sandi.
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

      {/* HQ Admin / Branch Admin: Users Management */}
      {canManageUsers && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-sky-700" />
              <h2 className="text-base font-bold text-slate-900">
                Manajemen Pengguna Multi-Tenant ({users.length} Akun)
              </h2>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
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
                  <th className="px-4 py-2.5">Lisensi ATSEP (CASR 69)</th>
                  <th className="px-4 py-2.5">Lokasi / Cabang</th>
                  <th className="px-4 py-2.5">Hak Akses</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-800">{u.username}</td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-800">{u.full_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {u.nip || '—'} • {u.unit}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {u.atsep_license_no ? (
                        <div>
                          <p className="font-mono text-[11px] font-bold text-[#0B2545]">{u.atsep_license_no}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            {(u.atsep_ratings || '')
                              .split(',')
                              .filter(Boolean)
                              .map((r) => (
                                <span key={r} className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[9px] font-bold text-indigo-700">
                                  {r}
                                </span>
                              ))}
                            {Number(u.inspector_auth) === 1 && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-800">
                                RTS INSPECTOR
                              </span>
                            )}
                          </div>
                          {u.atsep_valid_until && (
                            <p className="mt-0.5 text-[10px] text-slate-500">s/d {formatDate(u.atsep_valid_until)}</p>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {u.branch_code ? (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                          <span className="font-mono text-[#0B2545]">{u.branch_code}</span>
                          <span className="font-normal text-slate-500">{u.branch_name}</span>
                        </span>
                      ) : (
                        <span className="rounded bg-[#0B2545] px-2 py-0.5 text-[10px] font-bold text-sky-300">
                          🌐 KANTOR PUSAT
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700">
                        {ROLE_LABELS[u.role] || u.role}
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
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        {u.id !== user?.id && (
                          <button
                            type="button"
                            onClick={() => toggleUserActive(u)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {u.is_active ? (
                              <UserX className="h-3.5 w-3.5 text-rose-500" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                            )}
                            {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Edit Own Profile */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center gap-2">
            <UserCircle2 className="h-5 w-5 text-sky-700" />
            <h2 className="text-base font-bold text-slate-900">Edit Profil Akun Anda ({user?.username})</h2>
          </div>
          <form onSubmit={handleSaveProfile} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Lengkap *</label>
              <input
                required
                value={profileForm.full_name}
                onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">NIP</label>
                <input
                  value={profileForm.nip}
                  onChange={(e) => setProfileForm({ ...profileForm, nip: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Unit Kerja</label>
                <input
                  value={profileForm.unit}
                  onChange={(e) => setProfileForm({ ...profileForm, unit: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <button
              type="submit"
              className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white hover:bg-[#134074]"
            >
              Simpan Profil
            </button>
          </form>
        </div>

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

        {/* Company Profile & Logo Settings (Visible to all, Editable by Admin) */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-2">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-sky-700" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Profil Perusahaan, Logo &amp; Kop Laporan Resmi
                </h2>
                <p className="text-xs text-slate-500">
                  Logo dan profil perusahaan tampil otomatis di halaman Login, Sidebar, Label Stiker QR Code, dan Kop Laporan PDF.
                </p>
              </div>
            </div>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Upload Logo Card */}
            <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-2">
                {settings.company_logo ? (
                  <img
                    src={`/uploads/${settings.company_logo}`}
                    alt="Logo Perusahaan"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <ImageIcon className="h-8 w-8 text-slate-300" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">Logo Perusahaan / Instansi</p>
                  <p className="text-[11px] text-slate-500">Format PNG / JPG / WEBP / SVG (maks. 5 MB)</p>
                </div>
                {isHqAdmin && (
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingLogo}
                      onClick={() => logoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#134074] disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingLogo ? 'Mengunggah...' : settings.company_logo ? 'Ganti Logo' : 'Upload Logo'}
                    </button>
                    {settings.company_logo && (
                      <button
                        type="button"
                        onClick={handleDeleteLogo}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Hapus
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Upload Company Profile Document Card */}
            <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-sky-700">
                <FileText className="h-8 w-8" />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">Dokumen Profil Perusahaan (PDF / DOC)</p>
                  <p className="truncate text-[11px] text-slate-500">
                    {settings.company_profile_doc_name || 'Belum ada dokumen profil perusahaan yang diunggah.'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {settings.company_profile_doc && (
                    <a
                      href={`/uploads/${settings.company_profile_doc}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100"
                    >
                      <Download className="h-3.5 w-3.5" /> Buka Dokumen
                    </a>
                  )}
                  {isHqAdmin && (
                    <>
                      <input
                        ref={docInputRef}
                        type="file"
                        accept=".pdf,.doc,.docx,.ppt,.pptx,image/*"
                        onChange={handleCompanyDocUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingDoc}
                        onClick={() => docInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {uploadingDoc ? 'Mengunggah...' : settings.company_profile_doc ? 'Ganti File' : 'Upload Profil'}
                      </button>
                      {settings.company_profile_doc && (
                        <button
                          type="button"
                          onClick={handleDeleteCompanyDoc}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Company Text Details Form */}
          <form onSubmit={handleSaveBranch} className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Perusahaan / Instansi</label>
              <input
                disabled={!isHqAdmin}
                value={branchForm.org_name}
                onChange={(e) => setBranchForm({ ...branchForm, org_name: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Cabang / Divisi</label>
              <input
                disabled={!isHqAdmin}
                value={branchForm.branch_name}
                onChange={(e) => setBranchForm({ ...branchForm, branch_name: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kode Lokasi ICAO / IATA</label>
              <input
                disabled={!isHqAdmin}
                value={branchForm.branch_code}
                onChange={(e) => setBranchForm({ ...branchForm, branch_code: e.target.value })}
                placeholder="WIII / CGK"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Telepon Kantor</label>
              <input
                disabled={!isHqAdmin}
                value={branchForm.company_phone}
                onChange={(e) => setBranchForm({ ...branchForm, company_phone: e.target.value })}
                placeholder="(021) 5591-5000"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Email Resmi</label>
              <input
                disabled={!isHqAdmin}
                type="email"
                value={branchForm.company_email}
                onChange={(e) => setBranchForm({ ...branchForm, company_email: e.target.value })}
                placeholder="teknik@airnavindonesia.co.id"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Website</label>
              <input
                disabled={!isHqAdmin}
                value={branchForm.company_website}
                onChange={(e) => setBranchForm({ ...branchForm, company_website: e.target.value })}
                placeholder="https://www.airnavindonesia.co.id"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Alamat Kantor / Site</label>
              <input
                disabled={!isHqAdmin}
                value={branchForm.company_address}
                onChange={(e) => setBranchForm({ ...branchForm, company_address: e.target.value })}
                placeholder="Jl. Ir. H. Juanda No. 1, Tangerang, Banten"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Profil / Deskripsi Singkat Perusahaan &amp; Unit</label>
              <textarea
                disabled={!isHqAdmin}
                rows={3}
                value={branchForm.company_profile}
                onChange={(e) => setBranchForm({ ...branchForm, company_profile: e.target.value })}
                placeholder="Deskripsi singkat layanan navigasi penerbangan / unit teknik cabang..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
            {isHqAdmin && (
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white hover:bg-[#134074]"
                >
                  Simpan Profil Perusahaan
                </button>
              </div>
            )}
          </form>
        </div>

        {/* Operational Alert Notifications Card (Telegram Bot & WhatsApp/Webhook Gateway) */}
        {isHqAdmin && (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-sky-700" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Notifikasi Real-Time Otomatis (Telegram Bot &amp; WhatsApp Webhook)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Kirim alert otomatis ke grup Telegram atau WhatsApp Gateway (Fonnte/WAHA/Wablas/n8n) saat alat FAULT, NOTAM terbit, atau Tiket ATC masuk.
                  </p>
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-sky-50 px-3 py-1.5 text-xs font-bold text-[#0B2545] ring-1 ring-sky-200">
                <input
                  type="checkbox"
                  checked={notifyForm.notify_enabled}
                  onChange={(e) => setNotifyForm({ ...notifyForm, notify_enabled: e.target.checked })}
                />
                Aktifkan Alert Otomatis
              </label>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await api.put<any>('/auth/notifications', notifyForm);
                  setNotifyForm((f) => ({ ...f, ...res.settings, telegram_bot_token: '' }));
                  flash(res.message);
                } catch (err: any) {
                  flash(err.message, true);
                }
              }}
              className="grid grid-cols-1 gap-3.5 sm:grid-cols-3"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Telegram Bot Token{' '}
                  {notifyForm.telegram_has_token && (
                    <span className="font-mono text-[10px] font-normal text-emerald-700">({notifyForm.telegram_token_preview})</span>
                  )}
                </label>
                <input
                  type="password"
                  value={notifyForm.telegram_bot_token}
                  onChange={(e) => setNotifyForm({ ...notifyForm, telegram_bot_token: e.target.value })}
                  placeholder={notifyForm.telegram_has_token ? 'Kosongkan jika tidak diganti' : '123456:ABC-DEF...'}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Telegram Chat ID / Group ID</label>
                <input
                  value={notifyForm.telegram_chat_id}
                  onChange={(e) => setNotifyForm({ ...notifyForm, telegram_chat_id: e.target.value })}
                  placeholder="-1001234567890"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">WhatsApp / Webhook URL (Opsional)</label>
                <input
                  value={notifyForm.webhook_url}
                  onChange={(e) => setNotifyForm({ ...notifyForm, webhook_url: e.target.value })}
                  placeholder="https://n8n-anda/webhook/sipal-wa"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs sm:col-span-3">
                <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                  <input type="checkbox" checked={notifyForm.notify_on_fault} onChange={(e) => setNotifyForm({ ...notifyForm, notify_on_fault: e.target.checked })} />
                  Alert Alat FAULT
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                  <input type="checkbox" checked={notifyForm.notify_on_notam} onChange={(e) => setNotifyForm({ ...notifyForm, notify_on_notam: e.target.checked })} />
                  Alert NOTAM Terbit
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                  <input type="checkbox" checked={notifyForm.notify_on_ticket} onChange={(e) => setNotifyForm({ ...notifyForm, notify_on_ticket: e.target.checked })} />
                  Alert Tiket Gangguan ATC
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                  <input type="checkbox" checked={notifyForm.notify_on_rts} onChange={(e) => setNotifyForm({ ...notifyForm, notify_on_rts: e.target.checked })} />
                  Alert Sertifikat RTS Terbit
                </label>
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-3">
                <button type="submit" className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white hover:bg-[#134074]">
                  Simpan Pengaturan Notifikasi
                </button>
                <button
                  type="button"
                  disabled={testingNotify}
                  onClick={async () => {
                    setTestingNotify(true);
                    try {
                      const res = await api.post<any>('/auth/notifications/test');
                      flash(res.message);
                    } catch (err: any) {
                      flash(err.message, true);
                    } finally {
                      setTestingNotify(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Send className="h-3.5 w-3.5 text-sky-600" />
                  {testingNotify ? 'Mengirim Tes...' : 'Kirim Pesan Tes'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Add / Edit User Modal */}
      <Modal
        open={userModal}
        onClose={() => {
          setUserModal(false);
          setEditingUser(null);
        }}
        title={editingUser ? `Edit Pengguna: ${editingUser.full_name}` : 'Tambah Akun Pengguna Baru'}
        subtitle={
          editingUser
            ? 'Ubah nama lengkap, username, NIP, unit kerja, hak akses, atau reset password.'
            : 'Buat akun baru untuk Admin, Teknisi, atau Viewer.'
        }
        size="md"
      >
        <form onSubmit={handleSaveUser} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Username (untuk Login) *</label>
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
                disabled={editingUser?.id === user?.id}
                onChange={(e) => setUForm({ ...uForm, role: e.target.value as Role })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs disabled:bg-slate-100"
              >
                {isHqAdmin && <option value="hq_admin">Super Admin Pusat (Semua Lokasi)</option>}
                {isHqAdmin && <option value="hq_viewer">Monitoring / Pimpinan Pusat (Lihat Semua)</option>}
                {isHqAdmin && <option value="branch_admin">Admin Teknik Cabang</option>}
                <option value="branch_lead">Pimpinan Cabang (Monitor Cabang)</option>
                <option value="technician">Teknisi Cabang (Input &amp; Edit)</option>
                <option value="viewer">Viewer Cabang (Lihat &amp; Export)</option>
              </select>
            </div>
          </div>

          {isHqAdmin && uForm.role !== 'hq_admin' && uForm.role !== 'hq_viewer' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Penempatan Cabang / Lokasi *</label>
              <select
                required
                value={uForm.branch_id}
                onChange={(e) => setUForm({ ...uForm, branch_id: e.target.value })}
                className="w-full rounded-lg border border-sky-200 bg-sky-50/40 px-3 py-2 text-xs font-semibold text-[#0B2545]"
              >
                <option value="">— Pilih Cabang / Lokasi —</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    [{b.code}] {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Unit Kerja</label>
            <input
              value={uForm.unit}
              onChange={(e) => setUForm({ ...uForm, unit: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>

          {/* AMO / CASR Part 69 ATSEP License Section */}
          <div className="space-y-2.5 rounded-xl border border-sky-200 bg-sky-50/40 p-3">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B2545]">
              Lisensi &amp; Rating ATSEP (CASR Part 69 — Standar AMO)
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">No. Lisensi ATSEP</label>
                <input
                  value={uForm.atsep_license_no}
                  onChange={(e) => setUForm({ ...uForm, atsep_license_no: e.target.value })}
                  placeholder="ATSEP-69-WIII-0205"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">Berlaku s/d (Recurrent)</label>
                <input
                  type="date"
                  value={uForm.atsep_valid_until}
                  onChange={(e) => setUForm({ ...uForm, atsep_valid_until: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">Rating Peralatan CNS-ATM</label>
              <div className="flex flex-wrap gap-1.5">
                {ATSEP_RATING_OPTIONS.map((code) => {
                  const selected = uForm.atsep_ratings
                    .split(',')
                    .map((s) => s.trim())
                    .includes(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => toggleRating(code)}
                      className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                        selected
                          ? 'bg-[#0B2545] text-sky-300 shadow-xs'
                          : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      {code}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs font-semibold text-emerald-900">
              <input
                type="checkbox"
                checked={uForm.inspector_auth === 1}
                onChange={(e) => setUForm({ ...uForm, inspector_auth: e.target.checked ? 1 : 0 })}
              />
              Kewenangan Certifying Staff / Inspector (Boleh Terbitkan Return to Service / RTS)
            </label>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {editingUser ? 'Reset Password (kosongkan jika tidak diubah)' : 'Password Awal (min. 6 karakter) *'}
            </label>
            <input
              required={!editingUser}
              minLength={editingUser ? undefined : 6}
              type="password"
              value={uForm.password}
              onChange={(e) => setUForm({ ...uForm, password: e.target.value })}
              placeholder={editingUser ? 'Isi minimal 6 karakter untuk reset password' : 'Minimal 6 karakter'}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setUserModal(false);
                setEditingUser(null);
              }}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
            >
              Batal
            </button>
            <button type="submit" className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">
              {editingUser ? 'Simpan Perubahan' : 'Buat Akun'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

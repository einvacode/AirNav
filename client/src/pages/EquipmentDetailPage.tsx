import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Cpu,
  Download,
  Edit2,
  FileSpreadsheet,
  FileText,
  Gauge,
  Paperclip,
  Play,
  Plus,
  Printer,
  QrCode,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  Upload,
  Wrench,
  Clock,
  MapPin,
} from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type {
  DocType,
  EquipmentDetailResponse,
  FrequencyType,
  PartDisposition,
  PartReason,
  PartReplacement,
  PmSchedule,
  SparePart,
} from '../types';
import { CategoryBadge, MaintTypeBadge, StatusBadge } from '../components/Badges';
import {
  calcAgeString,
  DISPOSITION_LABELS,
  DOC_TYPE_LABELS,
  DURABILITY_PRESETS,
  formatBytes,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatLifeDays,
  FREQ_LABELS,
  REASON_LABELS,
} from '../lib/constants';
import { exportEquipmentCardPdf } from '../lib/pdfExport';
import { EquipmentFormModal } from '../components/EquipmentFormModal';
import { Modal } from '../components/Modal';
import {
  MultiPartReplacementInput,
  serializePartDrafts,
  type InlinePartDraft,
} from '../components/MultiPartReplacementInput';

type TabKey = 'timeline' | 'specs' | 'redundancy' | 'maintenance' | 'parts' | 'schedules' | 'attachments' | 'qr';

export function EquipmentDetailPage() {
  const { id } = useParams();
  const { canEdit, settings, user } = useAuth();
  const [detail, setDetail] = useState<EquipmentDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<TabKey>('timeline');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [editModal, setEditModal] = useState(false);

  // Quick add modals
  const [maintModal, setMaintModal] = useState(false);
  const [partModal, setPartModal] = useState(false);
  const [pmModal, setPmModal] = useState(false);
  const [execPm, setExecPm] = useState<PmSchedule | null>(null);
  const [uploadModal, setUploadModal] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [spareParts, setSpareParts] = useState<SparePart[]>([]);
  const [maintInlineParts, setMaintInlineParts] = useState<InlinePartDraft[]>([]);
  const [pmInlineParts, setPmInlineParts] = useState<InlinePartDraft[]>([]);

  // Redundancy & Config Change state (Feature #4)
  const [redForm, setRedForm] = useState({
    redundancy_mode: 'DUAL_ACTIVE_STANDBY',
    channel_a_status: 'NORMAL',
    channel_b_status: 'STANDBY',
    active_channel: 'A',
    firmware_version: '',
  });
  const [cfgForm, setCfgForm] = useState({
    change_date: new Date().toISOString().slice(0, 10),
    change_type: 'FIRMWARE',
    version_before: '',
    version_after: '',
    change_reason: '',
    rollback_plan: '',
    approved_by: '',
    notes: '',
  });
  const [redMsg, setRedMsg] = useState('');

  // Quick PM Schedule create form
  const [pmForm, setPmForm] = useState({
    title: '',
    frequency_type: 'MONTHLY' as FrequencyType,
    interval_days: '30',
    next_due_date: new Date().toISOString().slice(0, 10),
    assigned_to: '',
    checklistText: '',
    notes: '',
  });

  // Quick PM Execute form
  const [execPmForm, setExecPmForm] = useState({
    done_date: new Date().toISOString().slice(0, 10),
    actions_taken: '',
    measurements: '',
    condition_after: 'NORMAL',
    technician_name: '',
    supervisor_name: '',
    downtime_minutes: '0',
  });

  // Quick Maintenance form state
  const [mForm, setMForm] = useState({
    type: 'PREVENTIVE',
    title: '',
    work_order_no: '',
    start_date: new Date().toISOString().slice(0, 16),
    end_date: '',
    downtime_minutes: '0',
    symptoms: '',
    root_cause: '',
    actions_taken: '',
    measurements: '',
    condition_after: 'NORMAL',
    technician_name: '',
    supervisor_name: '',
    cost: '0',
    notes: '',
  });

  // Quick Part Replacement form state
  const [pForm, setPForm] = useState({
    spare_part_id: '',
    supersedes_replacement_id: '',
    replacement_date: new Date().toISOString().slice(0, 10),
    part_name: '',
    part_brand: '',
    part_number: '',
    quantity: '1',
    unit: 'Unit',
    old_serial_number: '',
    new_serial_number: '',
    reason: 'RUSAK' as PartReason,
    old_part_disposition: 'DISIMPAN' as PartDisposition,
    unit_cost: '0',
    expected_life_days: '365',
    reminder_before_days: '30',
    durability_notes: '',
    technician_name: '',
    notes: '',
    deduct_stock: true,
  });

  // Upload form state
  const [uFile, setUFile] = useState<File | null>(null);
  const [uTitle, setUTitle] = useState('');
  const [uType, setUType] = useState<DocType>('FOTO_ALAT');
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const data = await api.get<EquipmentDetailResponse>(`/equipment/${id}`);
      const eq = data.equipment;
      setRedForm({
        redundancy_mode: eq.redundancy_mode || 'DUAL_ACTIVE_STANDBY',
        channel_a_status: eq.channel_a_status || 'NORMAL',
        channel_b_status: eq.channel_b_status || 'STANDBY',
        active_channel: eq.active_channel || 'A',
        firmware_version: eq.firmware_version || '',
      });
      setCfgForm((f) => ({ ...f, version_before: eq.firmware_version || '' }));
      setDetail(data);
      const url = `${window.location.origin}/equipment/${data.equipment.id}`;
      const qr = await QRCode.toDataURL(url, { width: 280, margin: 1, color: { dark: '#0B2545', light: '#FFFFFF' } });
      setQrDataUrl(qr);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat detail peralatan.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
  }, [id]);

  useEffect(() => {
    if (user?.full_name) {
      setMForm((f) => ({ ...f, technician_name: f.technician_name || user.full_name }));
      setPForm((f) => ({ ...f, technician_name: f.technician_name || user.full_name }));
      setPmForm((f) => ({ ...f, assigned_to: f.assigned_to || user.full_name }));
      setExecPmForm((f) => ({ ...f, technician_name: f.technician_name || user.full_name }));
    }
  }, [user]);

  const handleCreateMaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      await api.post('/maintenance', {
        ...mForm,
        equipment_id: detail.equipment.id,
        downtime_minutes: Number(mForm.downtime_minutes) || 0,
        cost: Number(mForm.cost) || 0,
        condition_before: detail.equipment.status,
        part_replacements: serializePartDrafts(maintInlineParts),
      });
      setMaintModal(false);
      setMaintInlineParts([]);
      setMForm((f) => ({ ...f, title: '', symptoms: '', root_cause: '', actions_taken: '', measurements: '', notes: '' }));
      await load();
      api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const openPreventiveReplace = (oldPart: PartReplacement) => {
    setPForm({
      spare_part_id: oldPart.spare_part_id ? String(oldPart.spare_part_id) : '',
      supersedes_replacement_id: String(oldPart.id),
      replacement_date: new Date().toISOString().slice(0, 10),
      part_name: oldPart.part_name,
      part_brand: oldPart.part_brand || '',
      part_number: oldPart.part_number || '',
      quantity: String(oldPart.quantity || 1),
      unit: oldPart.unit || 'Unit',
      old_serial_number: oldPart.new_serial_number || '',
      new_serial_number: '',
      reason: 'PREVENTIVE',
      old_part_disposition: 'DISIMPAN',
      unit_cost: String(oldPart.unit_cost || 0),
      expected_life_days: String(oldPart.expected_life_days || 365),
      reminder_before_days: String(oldPart.reminder_before_days || 30),
      durability_notes: oldPart.durability_notes || '',
      technician_name: user?.full_name || '',
      notes: 'Penggantian preventif sesuai reminder usia pakai part sebelum rusak.',
      deduct_stock: Boolean(oldPart.spare_part_id),
    });
    setPartModal(true);
  };

  const handleCreatePart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      await api.post('/parts/replacements', {
        ...pForm,
        equipment_id: detail.equipment.id,
        spare_part_id: pForm.spare_part_id ? Number(pForm.spare_part_id) : null,
        supersedes_replacement_id: pForm.supersedes_replacement_id ? Number(pForm.supersedes_replacement_id) : null,
        quantity: Number(pForm.quantity) || 1,
        unit_cost: Number(pForm.unit_cost) || 0,
        expected_life_days: Number(pForm.expected_life_days) || 0,
        reminder_before_days: Number(pForm.reminder_before_days) || 30,
      });
      setPartModal(false);
      setPForm((f) => ({
        ...f,
        spare_part_id: '',
        supersedes_replacement_id: '',
        part_name: '',
        part_brand: '',
        part_number: '',
        old_serial_number: '',
        new_serial_number: '',
        durability_notes: '',
        notes: '',
      }));
      await load();
      api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      await api.post('/schedules', {
        equipment_id: detail.equipment.id,
        title: pmForm.title,
        frequency_type: pmForm.frequency_type,
        interval_days: Number(pmForm.interval_days) || 30,
        next_due_date: pmForm.next_due_date,
        assigned_to: pmForm.assigned_to,
        checklist: pmForm.checklistText.split('\n').map((s) => s.trim()).filter(Boolean),
        notes: pmForm.notes,
      });
      setPmModal(false);
      setPmForm((f) => ({ ...f, title: '', checklistText: '', notes: '' }));
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  const openExecPm = (s: PmSchedule) => {
    setExecPm(s);
    setExecPmForm({
      done_date: new Date().toISOString().slice(0, 10),
      actions_taken: s.checklist.length > 0 ? `Checklist dilaksanakan:\n- ${s.checklist.join('\n- ')}` : 'Pemeliharaan berkala dilaksanakan sesuai SOP.',
      measurements: '',
      condition_after: 'NORMAL',
      technician_name: user?.full_name || s.assigned_to || '',
      supervisor_name: '',
      downtime_minutes: '0',
    });
  };

  const handleCompletePm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!execPm) return;
    setSubmitting(true);
    try {
      await api.post(`/schedules/${execPm.id}/complete`, {
        ...execPmForm,
        downtime_minutes: Number(execPmForm.downtime_minutes) || 0,
        part_replacements: serializePartDrafts(pmInlineParts),
      });
      setExecPm(null);
      setPmInlineParts([]);
      await load();
      api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !uFile) return;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('file', uFile);
      fd.append('equipment_id', String(detail.equipment.id));
      fd.append('doc_type', uType);
      fd.append('title', uTitle || uFile.name);
      await api.post('/attachments', fd);
      setUploadModal(false);
      setUFile(null);
      setUTitle('');
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteAttachment = async (attId: number) => {
    if (!confirm('Hapus file lampiran ini?')) return;
    await api.delete(`/attachments/${attId}`);
    load();
  };

  if (loading) {
    return <div className="flex h-64 items-center justify-center text-sm text-slate-500">Memuat kartu riwayat peralatan...</div>;
  }
  if (error || !detail) {
    return (
      <div className="rounded-2xl bg-white p-8 text-center shadow-xs">
        <p className="text-sm font-semibold text-rose-600">{error || 'Data tidak ditemukan.'}</p>
        <Link to="/equipment" className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline">
          <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Peralatan
        </Link>
      </div>
    );
  }

  const { equipment: eq, maintenance, replacements, schedules, attachments, timeline, summary } = detail;

  return (
    <div className="space-y-5">
      {/* Top Breadcrumb & Actions */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/equipment"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-sky-700"
        >
          <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Peralatan
        </Link>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => exportEquipmentCardPdf(detail, settings)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-4 w-4 text-rose-600" />
            Kartu Riwayat (PDF)
          </button>
          <button
            type="button"
            onClick={() => downloadExcel(`/reports/export/equipment-card/${eq.id}.xlsx`)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            Export Excel
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => setMaintModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700"
              >
                <Wrench className="h-4 w-4" />
                + Catat Pemeliharaan
              </button>
              <button
                type="button"
                onClick={() => setPartModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Cpu className="h-4 w-4" />
                + Ganti Part
              </button>
              <button
                type="button"
                onClick={() => setEditModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#134074]"
              >
                <Edit2 className="h-3.5 w-3.5" />
                Edit Alat
              </button>
            </>
          )}
        </div>
      </div>

      {/* Equipment Hero Card */}
      <div className="no-print overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
        <div className="bg-gradient-to-r from-[#0B2545] to-[#134074] p-6 text-white">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-sky-400/20 px-2.5 py-0.5 font-mono text-xs font-bold text-sky-200 ring-1 ring-sky-400/30">
                  {eq.code}
                </span>
                <CategoryBadge category={eq.category} />
                <StatusBadge status={eq.status} />
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight">{eq.name}</h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
                <span>{eq.brand} {eq.model}</span>
                {eq.serial_number && <span className="font-mono">S/N: {eq.serial_number}</span>}
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-sky-300" /> {eq.location}
                </span>
              </div>
            </div>

            {qrDataUrl && (
              <button
                type="button"
                onClick={() => setTab('qr')}
                className="flex items-center gap-3 rounded-xl bg-white/10 p-2.5 text-left ring-1 ring-white/15 transition hover:bg-white/15"
              >
                <img src={qrDataUrl} alt="QR Alat" className="h-14 w-14 rounded-lg bg-white p-1" />
                <div className="pr-1">
                  <p className="text-[11px] font-bold text-sky-200">QR Code Aset</p>
                  <p className="text-[10px] text-slate-300">Klik untuk cetak label</p>
                </div>
              </button>
            )}
          </div>
        </div>

        {/* Lifecycle Milestone Strip */}
        <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 bg-slate-50/70 sm:grid-cols-5 sm:divide-y-0">
          <div className="p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Tanggal Beli</p>
            <p className="mt-1 font-mono text-sm font-bold text-slate-800">{formatDate(eq.purchase_date)}</p>
            <p className="mt-0.5 text-[11px] text-slate-500">{eq.vendor || 'Vendor belum diisi'}</p>
          </div>
          <div className="p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Tanggal Terpasang</p>
            <p className="mt-1 font-mono text-sm font-bold text-slate-800">{formatDate(eq.install_date)}</p>
            <p className="mt-0.5 text-[11px] text-slate-500">Umur: {calcAgeString(eq.install_date || eq.purchase_date)}</p>
          </div>
          <div className="p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Commissioning</p>
            <p className="mt-1 font-mono text-sm font-bold text-slate-800">{formatDate(eq.commissioning_date)}</p>
            <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500">{eq.ba_install_number || '—'}</p>
          </div>
          <div className="p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Pemeliharaan</p>
            <p className="mt-1 font-mono text-sm font-bold text-sky-700">{summary.maintenance_count} Kegiatan</p>
            <p className="mt-0.5 text-[11px] text-slate-500">Downtime: {summary.total_downtime_minutes} menit</p>
          </div>
          <div className="p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pergantian Part</p>
            <p className="mt-1 font-mono text-sm font-bold text-indigo-700">{summary.replacement_count} Kali</p>
            <p className="mt-0.5 text-[11px] text-slate-500">Biaya: {formatCurrency(summary.total_maintenance_cost)}</p>
          </div>
        </div>
      </div>

      {/* Proactive Part Durability & PM Alert Banner */}
      {(() => {
        const partAlerts = replacements.filter(
          (r) => r.is_active_installed && (r.durability_status === 'EXPIRED' || r.durability_status === 'REMINDER')
        );
        const pmAlerts = schedules.filter((s) => s.due_status === 'OVERDUE' || s.due_status === 'DUE_SOON');
        if (partAlerts.length === 0 && pmAlerts.length === 0) return null;
        return (
          <div className="no-print space-y-2">
            {partAlerts.map((pa) => (
              <div
                key={pa.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  pa.durability_status === 'EXPIRED'
                    ? 'border-rose-300 bg-rose-50 text-rose-900'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <Gauge className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-bold">
                      Reminder Usia Pakai Part: {pa.part_name}
                      {pa.part_brand ? ` (Merek ${pa.part_brand})` : ''} —{' '}
                      {pa.durability_status === 'EXPIRED'
                        ? `Lewat ${Math.abs(pa.days_remaining || 0)} hari dari batas ${formatLifeDays(pa.expected_life_days)}`
                        : `Tersisa ${pa.days_remaining} hari sebelum mencapai ${formatLifeDays(pa.expected_life_days)}`}
                    </p>
                    {pa.durability_notes && <p className="mt-0.5 opacity-90">{pa.durability_notes}</p>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('parts')}
                  className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-[11px] font-bold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50"
                >
                  Lihat Detail Part →
                </button>
              </div>
            ))}
            {pmAlerts.map((pm) => (
              <div
                key={pm.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  pm.due_status === 'OVERDUE'
                    ? 'border-rose-300 bg-rose-50 text-rose-900'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <p className="font-bold">
                    Jadwal PM {pm.due_status === 'OVERDUE' ? 'Terlambat' : 'Segera Jatuh Tempo'}: {pm.title} ({formatDate(pm.next_due_date)})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('schedules')}
                  className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-[11px] font-bold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50"
                >
                  Buka Jadwal PM →
                </button>
              </div>
            ))}
          </div>
        );
      })()}

      {/* Tabs Navigation */}
      <div className="no-print flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs">
        {[
          { key: 'timeline', label: `Timeline Siklus Hidup (${timeline.length})`, icon: Clock },
          { key: 'specs', label: 'Identitas & Pengadaan', icon: FileText },
          { key: 'redundancy', label: `Redundansi & Konfigurasi (${detail.config_changes?.length || 0})`, icon: ShieldCheck },
          { key: 'maintenance', label: `Pemeliharaan (${maintenance.length})`, icon: Wrench },
          { key: 'parts', label: `Ganti Part (${replacements.length})`, icon: Cpu },
          { key: 'schedules', label: `Jadwal PM (${schedules.length})`, icon: Calendar },
          { key: 'attachments', label: `Dokumen & Foto (${attachments.length})`, icon: Paperclip },
          { key: 'qr', label: 'Label QR Code', icon: QrCode },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key as TabKey)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === t.key ? 'bg-[#0B2545] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB: REDUNDANCY (MAIN/STANDBY CH A/B) & FIRMWARE/CONFIG CHANGE MANAGEMENT */}
      {tab === 'redundancy' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <h2 className="text-base font-bold text-slate-900">Status Redundansi (Main / Standby Channel A &amp; B)</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pantau kesehatan Channel A dan Channel B secara terpisah untuk membedakan <em>Loss of Redundancy</em> vs <em>Total Outage</em>.
            </p>
            {redMsg && (
              <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
                {redMsg}
              </div>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className={`rounded-xl border p-3.5 ${eq.channel_a_status === 'FAULT' ? 'border-rose-300 bg-rose-50' : eq.channel_a_status === 'DEGRADED' ? 'border-amber-300 bg-amber-50' : 'border-emerald-200 bg-emerald-50/60'}`}>
                <p className="text-[10px] font-bold uppercase text-slate-500">Channel A (TX-1 / Node A)</p>
                <p className="mt-1 font-mono text-base font-extrabold text-slate-900">{eq.channel_a_status || 'NORMAL'}</p>
                {eq.active_channel === 'A' || eq.active_channel === 'BOTH' ? (
                  <span className="mt-1 inline-block rounded bg-[#0B2545] px-2 py-0.5 text-[9px] font-bold text-sky-300">ACTIVE / ON-AIR</span>
                ) : null}
              </div>
              <div className={`rounded-xl border p-3.5 ${eq.channel_b_status === 'FAULT' ? 'border-rose-300 bg-rose-50' : eq.channel_b_status === 'DEGRADED' ? 'border-amber-300 bg-amber-50' : eq.channel_b_status === 'NONE' ? 'border-slate-200 bg-slate-50' : 'border-sky-200 bg-sky-50/60'}`}>
                <p className="text-[10px] font-bold uppercase text-slate-500">Channel B (TX-2 / Node B)</p>
                <p className="mt-1 font-mono text-base font-extrabold text-slate-900">{eq.channel_b_status || 'STANDBY'}</p>
                {eq.active_channel === 'B' || eq.active_channel === 'BOTH' ? (
                  <span className="mt-1 inline-block rounded bg-[#0B2545] px-2 py-0.5 text-[9px] font-bold text-sky-300">ACTIVE / ON-AIR</span>
                ) : null}
              </div>
            </div>

            {canEdit && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await api.put(`/equipment/${eq.id}/redundancy`, redForm);
                  setRedMsg('Status redundansi Channel A/B & versi firmware diperbarui.');
                  load();
                }}
                className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-xs"
              >
                <div className="col-span-2">
                  <label className="mb-1 block font-semibold text-slate-700">Mode Redundansi</label>
                  <select value={redForm.redundancy_mode} onChange={(e) => setRedForm({ ...redForm, redundancy_mode: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <option value="DUAL_ACTIVE_STANDBY">Dual Redundant (Main / Standby)</option>
                    <option value="DUAL_ACTIVE_ACTIVE">Dual Active-Active / Cluster</option>
                    <option value="SINGLE">Single Channel / Standalone</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Status Channel A</label>
                  <select value={redForm.channel_a_status} onChange={(e) => setRedForm({ ...redForm, channel_a_status: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <option value="NORMAL">NORMAL</option>
                    <option value="STANDBY">STANDBY</option>
                    <option value="DEGRADED">DEGRADED</option>
                    <option value="FAULT">FAULT / U/S</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Status Channel B</label>
                  <select value={redForm.channel_b_status} onChange={(e) => setRedForm({ ...redForm, channel_b_status: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <option value="STANDBY">STANDBY</option>
                    <option value="NORMAL">NORMAL</option>
                    <option value="DEGRADED">DEGRADED</option>
                    <option value="FAULT">FAULT / U/S</option>
                    <option value="NONE">NONE (Single)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Channel Aktif (On-Air)</label>
                  <select value={redForm.active_channel} onChange={(e) => setRedForm({ ...redForm, active_channel: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <option value="A">Channel A</option>
                    <option value="B">Channel B</option>
                    <option value="BOTH">A &amp; B (Cluster / Active-Active)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Versi Firmware / Software</label>
                  <input value={redForm.firmware_version} onChange={(e) => setRedForm({ ...redForm, firmware_version: e.target.value })} placeholder="v4.12 / R7.4" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
                </div>
                <div className="col-span-2">
                  <button type="submit" className="rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]">
                    Simpan Status Channel A/B
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <h2 className="text-base font-bold text-slate-900">Change Management (Firmware / Software / Parameter)</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Catatan perubahan versi firmware, patch OS, atau adaptasi AIRAC beserta rencana rollback (standar CASR 171).
            </p>
            {canEdit && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await api.post(`/equipment/${eq.id}/config-changes`, cfgForm);
                  setCfgForm((f) => ({ ...f, version_after: '', change_reason: '', rollback_plan: '', notes: '' }));
                  setRedMsg('Riwayat perubahan konfigurasi/firmware dicatat.');
                  load();
                }}
                className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
              >
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">Jenis Perubahan</label>
                  <select value={cfgForm.change_type} onChange={(e) => setCfgForm({ ...cfgForm, change_type: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
                    <option value="FIRMWARE">Firmware Update</option>
                    <option value="SOFTWARE">Software / OS Patch</option>
                    <option value="PARAMETER">Parameter / Adaptasi AIRAC</option>
                    <option value="HARDWARE_MOD">Modifikasi Hardware</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">Tanggal</label>
                  <input type="date" value={cfgForm.change_date} onChange={(e) => setCfgForm({ ...cfgForm, change_date: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">Versi Sebelum</label>
                  <input value={cfgForm.version_before} onChange={(e) => setCfgForm({ ...cfgForm, version_before: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">Versi Sesudah *</label>
                  <input required value={cfgForm.version_after} onChange={(e) => setCfgForm({ ...cfgForm, version_after: e.target.value })} placeholder="v4.15 / AIRAC 2612" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs" />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold">Alasan Perubahan *</label>
                  <input required value={cfgForm.change_reason} onChange={(e) => setCfgForm({ ...cfgForm, change_reason: e.target.value })} placeholder="Patch keamanan / pembaruan data sektor" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs" />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold">Rencana Rollback</label>
                  <input value={cfgForm.rollback_plan} onChange={(e) => setCfgForm({ ...cfgForm, rollback_plan: e.target.value })} placeholder="Image backup tersimpan di Node B / NAS" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs" />
                </div>
                <div className="col-span-2">
                  <button type="submit" className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700">
                    + Catat Perubahan Konfigurasi
                  </button>
                </div>
              </form>
            )}

            <div className="mt-4 space-y-2.5">
              {(detail.config_changes || []).length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">Belum ada riwayat perubahan konfigurasi/firmware.</p>
              ) : (
                (detail.config_changes || []).map((c) => (
                  <div key={c.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700">
                        {c.change_type}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">{formatDate(c.change_date)}</span>
                    </div>
                    <p className="mt-1 font-mono font-bold text-[#0B2545]">
                      {c.version_before || '—'} → {c.version_after}
                    </p>
                    <p className="mt-0.5 text-slate-700">{c.change_reason}</p>
                    {c.rollback_plan && <p className="mt-0.5 text-[11px] text-slate-500">Rollback: {c.rollback_plan}</p>}
                    <p className="mt-1 text-[10px] text-slate-400">Oleh: {c.performed_by}{c.approved_by ? ` • Disetujui: ${c.approved_by}` : ''}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: UNIFIED LIFECYCLE TIMELINE */}
      {tab === 'timeline' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <h2 className="mb-5 text-base font-bold text-slate-900">
            Kronologi Lengkap Siklus Hidup Alat ({eq.code})
          </h2>
          {timeline.length === 0 ? (
            <p className="text-sm text-slate-500">Belum ada catatan riwayat pada alat ini.</p>
          ) : (
            <div className="relative space-y-5 pl-7 before:absolute before:top-2 before:bottom-2 before:left-2.5 before:w-0.5 before:bg-slate-200">
              {timeline.map((item) => {
                const iconStyle =
                  item.kind === 'PURCHASE'
                    ? { bg: 'bg-emerald-500', icon: ShoppingCart, tag: 'PENGADAAN' }
                    : item.kind === 'INSTALL'
                    ? { bg: 'bg-sky-500', icon: Wrench, tag: 'INSTALASI' }
                    : item.kind === 'COMMISSIONING'
                    ? { bg: 'bg-teal-600', icon: CheckCircle2, tag: 'COMMISSIONING' }
                    : item.kind === 'PART_REPLACEMENT'
                    ? { bg: 'bg-indigo-600', icon: Cpu, tag: 'GANTI PART' }
                    : { bg: item.subkind === 'CORRECTIVE' ? 'bg-rose-500' : 'bg-[#0B2545]', icon: Wrench, tag: item.subkind || 'PEMELIHARAAN' };
                const Icon = iconStyle.icon;

                return (
                  <div key={item.id} className="relative rounded-xl border border-slate-200/80 bg-slate-50/50 p-4">
                    <span
                      className={`absolute top-4 -left-[29px] flex h-6 w-6 items-center justify-center rounded-full text-white ring-4 ring-white ${iconStyle.bg}`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-slate-200/80 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                          {iconStyle.tag}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                      </div>
                      <span className="font-mono text-xs font-semibold text-slate-500">
                        {formatDateTime(item.date)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-sky-700">{item.subtitle}</p>
                    {item.details && <p className="mt-2 text-xs leading-relaxed text-slate-700">{item.details}</p>}
                    {item.meta?.measurements && (
                      <div className="mt-2 rounded-lg bg-white px-3 py-2 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200">
                        Parameter Ukur: {item.meta.measurements}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SPECS & PROCUREMENT */}
      {tab === 'specs' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-sky-800">
              Identitas &amp; Spesifikasi Teknis
            </h3>
            <dl className="divide-y divide-slate-100 text-xs">
              {[
                ['Kode Alat', eq.code],
                ['Nama Peralatan', eq.name],
                ['Kategori / Sub-Kategori', `${eq.category} — ${eq.sub_category || '-'}`],
                ['Merk / Pabrikan', eq.brand || '—'],
                ['Model / Tipe', eq.model || '—'],
                ['Serial Number (S/N)', eq.serial_number || '—'],
                ['No. BMN / Inventaris', eq.asset_number || '—'],
                ['Lokasi Penempatan', eq.location],
                ['Unit / Cabang', eq.unit_branch],
                ['Frekuensi / Kanal', eq.frequency || '—'],
                ['Daya / Catu Daya', eq.power_rating || '—'],
                ['Estimasi Umur Teknis', `${eq.expected_life_years} Tahun`],
              ].map(([k, v]) => (
                <div key={k} className="grid grid-cols-3 gap-2 py-2.5">
                  <dt className="font-semibold text-slate-500">{k}</dt>
                  <dd className="col-span-2 font-medium text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
            {eq.specs_notes && (
              <div className="mt-4 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700 ring-1 ring-slate-200">
                <p className="mb-1 font-bold text-slate-800">Catatan Teknis:</p>
                {eq.specs_notes}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-sky-800">
              Data Pengadaan, Pemasangan &amp; Garansi
            </h3>
            <dl className="divide-y divide-slate-100 text-xs">
              {[
                ['Tanggal Pembelian', formatDate(eq.purchase_date)],
                ['Nilai Perolehan', formatCurrency(eq.purchase_price)],
                ['Vendor / Penyedia', eq.vendor || '—'],
                ['No. PO / Kontrak', eq.po_number || '—'],
                ['Masa Garansi s/d', formatDate(eq.warranty_until)],
                ['Tanggal Terpasang (Instalasi)', formatDate(eq.install_date)],
                ['Tanggal Commissioning', formatDate(eq.commissioning_date)],
                ['No. BA Pemasangan / SAT', eq.ba_install_number || '—'],
                ['Umur Operasional Saat Ini', calcAgeString(eq.install_date || eq.purchase_date)],
              ].map(([k, v]) => (
                <div key={k} className="grid grid-cols-3 gap-2 py-2.5">
                  <dt className="font-semibold text-slate-500">{k}</dt>
                  <dd className="col-span-2 font-medium text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      {/* TAB 3: MAINTENANCE LOGS */}
      {tab === 'maintenance' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Riwayat Pemeliharaan ({maintenance.length})</h3>
            {canEdit && (
              <button
                type="button"
                onClick={() => setMaintModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700"
              >
                <Plus className="h-4 w-4" /> Catat Pemeliharaan
              </button>
            )}
          </div>
          {maintenance.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">Belum ada log pemeliharaan untuk alat ini.</p>
          ) : (
            <div className="space-y-3">
              {maintenance.map((m) => (
                <div key={m.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <MaintTypeBadge type={m.type} />
                        {m.work_order_no && (
                          <span className="font-mono text-xs font-bold text-slate-500">{m.work_order_no}</span>
                        )}
                        <StatusBadge status={m.condition_after} />
                      </div>
                      <h4 className="mt-1.5 text-sm font-bold text-slate-900">{m.title}</h4>
                    </div>
                    <div className="text-right font-mono text-xs text-slate-500">
                      <p>{formatDateTime(m.start_date)}</p>
                      {m.downtime_minutes > 0 && (
                        <p className="text-rose-600">Downtime: {m.downtime_minutes} mnt</p>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-slate-700 sm:grid-cols-2">
                    {m.symptoms && (
                      <div>
                        <span className="font-bold text-slate-500">Gejala/Temuan:</span> {m.symptoms}
                      </div>
                    )}
                    {m.root_cause && m.root_cause !== '-' && (
                      <div>
                        <span className="font-bold text-slate-500">Penyebab:</span> {m.root_cause}
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      <span className="font-bold text-slate-500">Tindakan:</span> {m.actions_taken}
                    </div>
                    {m.measurements && (
                      <div className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] sm:col-span-2">
                        <span className="font-bold text-sky-800">Pengukuran:</span> {m.measurements}
                      </div>
                    )}
                    {m.replaced_parts && m.replaced_parts.length > 0 && (
                      <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 sm:col-span-2">
                        <p className="mb-1.5 text-[11px] font-bold text-indigo-900">
                          Part Diganti ({m.replaced_parts.length}):
                        </p>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {m.replaced_parts.map((rp, idx) => (
                            <div key={rp.id || idx} className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] ring-1 ring-indigo-100">
                              <p className="font-bold text-slate-800">
                                {rp.part_name} ({rp.quantity} {rp.unit || 'Unit'})
                                {rp.part_brand ? <span className="font-normal text-sky-700"> • {rp.part_brand}</span> : null}
                              </p>
                              {(rp.old_serial_number || rp.new_serial_number) && (
                                <p className="font-mono text-[10px] text-slate-500">
                                  S/N: {rp.old_serial_number || '-'} → {rp.new_serial_number || '-'}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                    <span>
                      Teknisi: <strong className="text-slate-700">{m.technician_name}</strong>
                      {m.supervisor_name ? ` • Pemeriksa: ${m.supervisor_name}` : ''}
                    </span>
                    {m.cost > 0 && <span className="font-mono font-semibold text-slate-700">{formatCurrency(m.cost)}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PART REPLACEMENTS & DURABILITY */}
      {tab === 'parts' && (
        <div className="space-y-5">
          {/* Active Tracked Parts Durability Cards */}
          {replacements.some((r) => r.is_active_installed && (r.expected_life_days || 0) > 0) && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Gauge className="h-5 w-5 text-amber-600" />
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Pemantauan Usia Pakai &amp; Durability Part Terpasang
                    </h3>
                    <p className="text-xs text-slate-500">
                      Pengingat otomatis sebelum mencapai rata-rata usia pakai agar bisa dirawat/diganti preventif sebelum rusak.
                    </p>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {replacements
                  .filter((r) => r.is_active_installed && (r.expected_life_days || 0) > 0)
                  .map((r) => {
                    const isExpired = r.durability_status === 'EXPIRED';
                    const isReminder = r.durability_status === 'REMINDER';
                    return (
                      <div
                        key={r.id}
                        className={`rounded-xl border p-4 ${
                          isExpired
                            ? 'border-rose-300 bg-rose-50/40'
                            : isReminder
                            ? 'border-amber-300 bg-amber-50/40'
                            : 'border-slate-200 bg-slate-50/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="text-sm font-bold text-slate-900">{r.part_name}</h4>
                              {r.part_brand && (
                                <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-sky-800 ring-1 ring-slate-200">
                                  Merek: {r.part_brand}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              Pasang: {formatDate(r.replacement_date)} • Rata-rata usia: {formatLifeDays(r.expected_life_days)}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold ${
                              isExpired
                                ? 'bg-rose-100 text-rose-700'
                                : isReminder
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isExpired
                              ? `Lewat ${Math.abs(r.days_remaining || 0)} hari`
                              : `Sisa ${r.days_remaining} hari`}
                          </span>
                        </div>

                        <div className="mt-3">
                          <div className="mb-1 flex justify-between text-[11px] text-slate-600">
                            <span>Terpakai {r.days_used} / {r.expected_life_days} hari ({r.usage_pct}%)</span>
                            <span>Target rawat: {formatDate(r.next_service_due)}</span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${
                                isExpired ? 'bg-rose-500' : isReminder ? 'bg-amber-500' : 'bg-emerald-500'
                              }`}
                              style={{ width: `${Math.min(100, r.usage_pct || 0)}%` }}
                            />
                          </div>
                        </div>

                        {r.durability_notes && (
                          <p className="mt-2.5 rounded-lg bg-white/90 px-3 py-2 text-xs text-slate-700 ring-1 ring-slate-200/80">
                            <strong className="text-slate-900">Catatan Durability:</strong> {r.durability_notes}
                          </p>
                        )}

                        {canEdit && (
                          <div className="mt-3 flex justify-end">
                            <button
                              type="button"
                              onClick={() => openPreventiveReplace(r)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                            >
                              <Cpu className="h-3.5 w-3.5" /> Ganti / Rawat Preventif
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Replacement History Table */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Riwayat Pergantian Part &amp; Modul ({replacements.length})</h3>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setPForm((f) => ({ ...f, supersedes_replacement_id: '' }));
                    setPartModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" /> Catat Ganti Part
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <th className="px-3 py-2.5">Tanggal</th>
                    <th className="px-3 py-2.5">Nama Part, Merek &amp; P/N</th>
                    <th className="px-3 py-2.5">Qty</th>
                    <th className="px-3 py-2.5">Traceability S/N (Lama → Baru)</th>
                    <th className="px-3 py-2.5">Usia Pakai / Reminder</th>
                    <th className="px-3 py-2.5">Alasan &amp; Teknisi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {replacements.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                        Belum ada riwayat pergantian part pada alat ini.
                      </td>
                    </tr>
                  ) : (
                    replacements.map((r) => (
                      <tr key={r.id}>
                        <td className="whitespace-nowrap px-3 py-3 font-mono">{formatDate(r.replacement_date)}</td>
                        <td className="px-3 py-3">
                          <p className="font-bold text-slate-800">{r.part_name}</p>
                          <p className="text-[11px] text-sky-700">{r.part_brand ? `Merek: ${r.part_brand}` : ''}</p>
                          <p className="font-mono text-[11px] text-slate-500">P/N: {r.part_number || '—'}</p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono font-bold">
                          {r.quantity} {r.unit}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px]">
                          <p className="text-slate-500">Lama: {r.old_serial_number || '—'}</p>
                          <p className="font-semibold text-emerald-700">Baru: {r.new_serial_number || '—'}</p>
                        </td>
                        <td className="px-3 py-3 text-[11px]">
                          {(r.expected_life_days || 0) > 0 ? (
                            <>
                              <p className="font-semibold text-slate-800">{formatLifeDays(r.expected_life_days)}</p>
                              {r.is_active_installed ? (
                                <p className={`font-mono text-[10px] font-bold ${
                                  r.durability_status === 'EXPIRED'
                                    ? 'text-rose-600'
                                    : r.durability_status === 'REMINDER'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                                }`}>
                                  Target: {formatDate(r.next_service_due)} ({r.days_remaining} hari)
                                </p>
                              ) : (
                                <span className="text-[10px] text-slate-400">Sudah diganti</span>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <span className="inline-block rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                            {REASON_LABELS[r.reason] || r.reason}
                          </span>
                          <p className="mt-1 font-medium text-slate-700">{r.technician_name}</p>
                          <p className="text-[10px] text-slate-500">
                            Part lama: {DISPOSITION_LABELS[r.old_part_disposition] || r.old_part_disposition}
                          </p>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: PM SCHEDULES (PER-EQUIPMENT FULL MANAGEMENT) */}
      {tab === 'schedules' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Jadwal Preventive Maintenance — {eq.code} ({schedules.length})
              </h3>
              <p className="text-xs text-slate-500">
                Atur jadwal pemeliharaan berkala khusus alat ini dan catat pelaksanaannya langsung dari sini.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setPmForm((f) => ({
                      ...f,
                      title: f.title || `Pemeliharaan Bulanan ${eq.name}`,
                    }));
                    setPmModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#134074]"
                >
                  <Plus className="h-4 w-4" /> Tambah Jadwal PM
                </button>
              )}
              <Link
                to="/schedules"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Semua Jadwal PM →
              </Link>
            </div>
          </div>
          {schedules.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
              Belum ada jadwal Preventive Maintenance untuk alat ini. Klik <strong>+ Tambah Jadwal PM</strong> untuk membuatnya.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {schedules.map((s) => {
                const isOverdue = s.due_status === 'OVERDUE';
                const isSoon = s.due_status === 'DUE_SOON';
                return (
                  <div
                    key={s.id}
                    className={`rounded-xl border p-4 ${
                      isOverdue
                        ? 'border-rose-300 bg-rose-50/30'
                        : isSoon
                        ? 'border-amber-300 bg-amber-50/30'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="rounded bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                          {FREQ_LABELS[s.frequency_type] || s.frequency_type}
                        </span>
                        <h4 className="mt-1 text-sm font-bold text-slate-900">{s.title}</h4>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold ${
                          isOverdue
                            ? 'bg-rose-100 text-rose-700'
                            : isSoon
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {isOverdue && <AlertTriangle className="h-3 w-3" />}
                        {formatDate(s.next_due_date)}
                      </span>
                    </div>
                    {s.checklist.length > 0 && (
                      <ul className="mt-3 space-y-1 text-xs text-slate-600">
                        {s.checklist.map((c, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            <span>{c}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                      <span>Terakhir: <strong>{formatDate(s.last_done_date)}</strong> • PIC: {s.assigned_to || '-'}</span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openExecPm(s)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                        >
                          <Play className="h-3 w-3" /> Kerjakan
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: ATTACHMENTS (PHOTOS, BA, MANUALS) */}
      {tab === 'attachments' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">Dokumen &amp; Foto Lampiran ({attachments.length})</h3>
              <p className="text-xs text-slate-500">Foto kondisi alat, kerusakan, Berita Acara pemasangan, sertifikat kalibrasi, atau manual PDF.</p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => setUploadModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
              >
                <Upload className="h-4 w-4" /> Upload Dokumen / Foto
              </button>
            )}
          </div>

          {attachments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-500">
              Belum ada lampiran foto atau dokumen. Klik tombol <strong>Upload Dokumen / Foto</strong> untuk menambahkan.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {attachments.map((att) => {
                const isImg = att.mime_type.startsWith('image/');
                const fileUrl = `/uploads/${att.stored_name}`;
                return (
                  <div key={att.id} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/50">
                    {isImg ? (
                      <button
                        type="button"
                        onClick={() => setPreviewImg(fileUrl)}
                        className="block h-40 w-full overflow-hidden bg-slate-900/5"
                      >
                        <img src={fileUrl} alt={att.title} className="h-full w-full object-cover transition hover:scale-105" />
                      </button>
                    ) : (
                      <div className="flex h-40 items-center justify-center bg-slate-100 text-slate-400">
                        <FileText className="h-12 w-12" />
                      </div>
                    )}
                    <div className="p-3.5">
                      <span className="rounded bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                        {DOC_TYPE_LABELS[att.doc_type] || att.doc_type}
                      </span>
                      <p className="mt-1.5 truncate text-xs font-bold text-slate-900">{att.title}</p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        {att.original_name} ({formatBytes(att.file_size)})
                      </p>
                      <div className="mt-3 flex items-center justify-between border-t border-slate-200/70 pt-2.5">
                        <a
                          href={fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                        >
                          <Download className="h-3.5 w-3.5" /> Buka / Unduh
                        </a>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleDeleteAttachment(att.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 7: QR CODE STICKER LABEL */}
      {tab === 'qr' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Label QR Code Aset</h3>
              <p className="text-xs text-slate-500">
                Tempelkan stiker ini pada rak/kabinet peralatan. Scan QR dari ponsel di jaringan LAN untuk langsung membuka kartu riwayat alat.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
            >
              <Printer className="h-4 w-4" /> Cetak Label QR
            </button>
          </div>

          <div className="qr-label-card mx-auto flex max-w-md items-center gap-5 rounded-2xl border-2 border-[#0B2545] bg-white p-5 shadow-sm">
            {qrDataUrl && <img src={qrDataUrl} alt="QR Code" className="h-36 w-36 shrink-0" />}
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                {settings.company_logo && (
                  <img
                    src={`/uploads/${settings.company_logo}`}
                    alt="Logo"
                    className="h-5 w-5 shrink-0 object-contain"
                  />
                )}
                <p className="truncate text-[10px] font-extrabold uppercase tracking-widest text-sky-700">
                  {settings.org_name || 'AIRNAV INDONESIA'} • {settings.branch_code || 'CNS-ATM'}
                </p>
              </div>
              <p className="font-mono text-lg font-extrabold text-[#0B2545]">{eq.code}</p>
              <p className="text-xs font-bold text-slate-900">{eq.name}</p>
              <p className="font-mono text-[10px] text-slate-600">S/N: {eq.serial_number || '-'}</p>
              <p className="text-[10px] text-slate-500">Lokasi: {eq.location}</p>
              <p className="pt-1 font-mono text-[9px] text-slate-400">
                Pasang: {formatDate(eq.install_date)} • Scan untuk riwayat lengkap
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Edit Equipment Modal */}
      <EquipmentFormModal
        open={editModal}
        onClose={() => setEditModal(false)}
        editing={eq}
        onSaved={() => load()}
      />

      {/* Quick Maintenance Modal */}
      <Modal
        open={maintModal}
        onClose={() => setMaintModal(false)}
        title={`Catat Pemeliharaan — ${eq.code}`}
        subtitle={eq.name}
      >
        <form onSubmit={handleCreateMaint} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jenis Pemeliharaan *</label>
              <select
                value={mForm.type}
                onChange={(e) => setMForm({ ...mForm, type: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="PREVENTIVE">Preventive (Berkala)</option>
                <option value="CORRECTIVE">Corrective (Perbaikan Gangguan)</option>
                <option value="CALIBRATION">Kalibrasi / Flight Check</option>
                <option value="INSPECTION">Inspeksi / Audit</option>
                <option value="INSTALLATION">Instalasi / Modifikasi</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">No. Work Order (Opsional)</label>
              <input
                value={mForm.work_order_no}
                onChange={(e) => setMForm({ ...mForm, work_order_no: e.target.value })}
                placeholder="Otomatis jika kosong"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Judul Pekerjaan *</label>
              <input
                required
                value={mForm.title}
                onChange={(e) => setMForm({ ...mForm, title: e.target.value })}
                placeholder="Contoh: Pemeliharaan Bulanan & Ukur TX Power"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Waktu Mulai *</label>
              <input
                required
                type="datetime-local"
                value={mForm.start_date}
                onChange={(e) => setMForm({ ...mForm, start_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Downtime (Menit)</label>
              <input
                type="number"
                min="0"
                value={mForm.downtime_minutes}
                onChange={(e) => setMForm({ ...mForm, downtime_minutes: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Gejala / Temuan Awal</label>
              <input
                value={mForm.symptoms}
                onChange={(e) => setMForm({ ...mForm, symptoms: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Analisis Penyebab</label>
              <input
                value={mForm.root_cause}
                onChange={(e) => setMForm({ ...mForm, root_cause: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tindakan Pemeliharaan / Perbaikan *</label>
              <textarea
                required
                rows={3}
                value={mForm.actions_taken}
                onChange={(e) => setMForm({ ...mForm, actions_taken: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Parameter Pengukuran</label>
              <input
                value={mForm.measurements}
                onChange={(e) => setMForm({ ...mForm, measurements: e.target.value })}
                placeholder="TX Power: 50W | VSWR: 1.15 | DC: 27.6V"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status Alat Setelah Pekerjaan</label>
              <select
                value={mForm.condition_after}
                onChange={(e) => setMForm({ ...mForm, condition_after: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="NORMAL">Normal / Serviceable</option>
                <option value="DEGRADED">Degraded / Terbatas</option>
                <option value="MAINTENANCE">Masih Dalam Pemeliharaan</option>
                <option value="FAULT">Gangguan / U/S</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Teknisi Pelaksana *</label>
              <input
                required
                value={mForm.technician_name}
                onChange={(e) => setMForm({ ...mForm, technician_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <MultiPartReplacementInput
            items={maintInlineParts}
            onChange={setMaintInlineParts}
            spareParts={spareParts}
            defaultReason={mForm.type === 'PREVENTIVE' ? 'PREVENTIVE' : 'RUSAK'}
          />

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setMaintModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="rounded-xl bg-sky-600 px-5 py-2 text-xs font-bold text-white hover:bg-sky-700">
              {submitting ? 'Menyimpan...' : 'Simpan Log Pemeliharaan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Part Replacement Modal */}
      <Modal
        open={partModal}
        onClose={() => setPartModal(false)}
        title={`Catat Pergantian Part — ${eq.code}`}
        subtitle="Isi merek, rata-rata usia pakai, dan catatan durability agar sistem mengingatkan otomatis sebelum part rusak."
      >
        <form onSubmit={handleCreatePart} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Ambil dari Stok Gudang (Opsional)</label>
              <select
                value={pForm.spare_part_id}
                onChange={(e) => {
                  const sid = e.target.value;
                  const found = spareParts.find((sp) => String(sp.id) === sid);
                  setPForm((f) => ({
                    ...f,
                    spare_part_id: sid,
                    part_name: found ? found.name : f.part_name,
                    part_brand: found ? found.brand : f.part_brand,
                    part_number: found ? found.part_number : f.part_number,
                    unit: found ? found.unit : f.unit,
                    unit_cost: found ? String(found.unit_price) : f.unit_cost,
                    expected_life_days: found && found.expected_life_days ? String(found.expected_life_days) : f.expected_life_days,
                    reminder_before_days: found && found.reminder_before_days ? String(found.reminder_before_days) : f.reminder_before_days,
                    durability_notes: found && found.durability_notes ? found.durability_notes : f.durability_notes,
                  }));
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">— Input Manual (Di Luar Gudang) —</option>
                {spareParts.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    [{sp.part_code}] {sp.name} ({sp.brand || '-'}) — Stok: {sp.stock_qty} {sp.unit}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Suku Cadang / Modul *</label>
              <input
                required
                value={pForm.part_name}
                onChange={(e) => setPForm({ ...pForm, part_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Merek Part</label>
              <input
                value={pForm.part_brand}
                onChange={(e) => setPForm({ ...pForm, part_brand: e.target.value })}
                placeholder="Contoh: Rohde & Schwarz, EBM-Papst, Yuasa"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Part Number (P/N)</label>
              <input
                value={pForm.part_number}
                onChange={(e) => setPForm({ ...pForm, part_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Pemasangan / Ganti *</label>
              <input
                required
                type="date"
                value={pForm.replacement_date}
                onChange={(e) => setPForm({ ...pForm, replacement_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Jumlah *</label>
                <input
                  required
                  type="number"
                  min="1"
                  value={pForm.quantity}
                  onChange={(e) => setPForm({ ...pForm, quantity: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Satuan</label>
                <input
                  value={pForm.unit}
                  onChange={(e) => setPForm({ ...pForm, unit: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Teknisi *</label>
              <input
                required
                value={pForm.technician_name}
                onChange={(e) => setPForm({ ...pForm, technician_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">S/N Part Lama (Dilepas)</label>
              <input
                value={pForm.old_serial_number}
                onChange={(e) => setPForm({ ...pForm, old_serial_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">S/N Part Baru (Dipasang)</label>
              <input
                value={pForm.new_serial_number}
                onChange={(e) => setPForm({ ...pForm, new_serial_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Alasan Penggantian</label>
              <select
                value={pForm.reason}
                onChange={(e) => setPForm({ ...pForm, reason: e.target.value as PartReason })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="RUSAK">Rusak / Fault</option>
                <option value="UMUR_PAKAI">Umur Pakai Habis</option>
                <option value="PREVENTIVE">Preventive / Berkala</option>
                <option value="UPGRADE">Upgrade / Modifikasi</option>
                <option value="LAINNYA">Lainnya</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status Part Lama</label>
              <select
                value={pForm.old_part_disposition}
                onChange={(e) => setPForm({ ...pForm, old_part_disposition: e.target.value as PartDisposition })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="DISIMPAN">Disimpan di Gudang</option>
                <option value="KIRIM_REPAIR">Kirim Repair Vendor</option>
                <option value="KALIBRASI">Kirim Kalibrasi</option>
                <option value="SCRAP">Scrap / Afkir</option>
              </select>
            </div>

            {/* Durability & Proactive Reminder Block */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 sm:col-span-2">
              <p className="mb-2 text-xs font-bold text-amber-900">
                Durability &amp; Pengingat Sebelum Rusak (Opsional)
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Rata-rata Usia Pakai (Hari)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={pForm.expected_life_days}
                    onChange={(e) => setPForm({ ...pForm, expected_life_days: e.target.value })}
                    placeholder="365 untuk 1 tahun (0 = tidak dipantau)"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {DURABILITY_PRESETS.slice(1, 6).map((p) => (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => setPForm({ ...pForm, expected_life_days: String(p.days) })}
                        className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-amber-100"
                      >
                        {p.label.split(' (')[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Ingatkan Sebelum Habis (Hari)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={pForm.reminder_before_days}
                    onChange={(e) => setPForm({ ...pForm, reminder_before_days: e.target.value })}
                    placeholder="30"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                  <p className="mt-1 text-[10px] text-slate-500">
                    Misal 30 hari: pengingat muncul 1 bulan sebelum genap usia pakai.
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Catatan Ketahanan / Durability Part &amp; Merek Ini
                  </label>
                  <textarea
                    rows={2}
                    value={pForm.durability_notes}
                    onChange={(e) => setPForm({ ...pForm, durability_notes: e.target.value })}
                    placeholder="Contoh: Part ini dengan merek X rata-rata usia pakai 1 tahun operasi 24/7; lakukan pemeliharaan preventif 30 hari sebelum 1 tahun."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan Tambahan</label>
              <input
                value={pForm.notes}
                onChange={(e) => setPForm({ ...pForm, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          {pForm.spare_part_id && (
            <label className="flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800">
              <input
                type="checkbox"
                checked={pForm.deduct_stock}
                onChange={(e) => setPForm({ ...pForm, deduct_stock: e.target.checked })}
              />
              Kurangi stok gudang otomatis sesuai jumlah part yang dipasang
            </label>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setPartModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700">
              {submitting ? 'Menyimpan...' : 'Simpan Pergantian Part'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Per-Equipment Create PM Schedule Modal */}
      <Modal
        open={pmModal}
        onClose={() => setPmModal(false)}
        title={`Tambah Jadwal Preventive Maintenance — ${eq.code}`}
        subtitle={eq.name}
      >
        <form onSubmit={handleCreatePm} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Judul Jadwal PM *</label>
              <input
                required
                value={pmForm.title}
                onChange={(e) => setPmForm({ ...pmForm, title: e.target.value })}
                placeholder={`Pemeliharaan Bulanan ${eq.name}`}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Frekuensi *</label>
              <select
                value={pmForm.frequency_type}
                onChange={(e) => setPmForm({ ...pmForm, frequency_type: e.target.value as FrequencyType })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="DAILY">Harian (1 Hari)</option>
                <option value="WEEKLY">Mingguan (7 Hari)</option>
                <option value="MONTHLY">Bulanan (30 Hari)</option>
                <option value="QUARTERLY">Triwulanan (90 Hari)</option>
                <option value="SEMIANNUAL">Semesteran (180 Hari)</option>
                <option value="ANNUAL">Tahunan (365 Hari)</option>
                <option value="CUSTOM">Kustom (Hari)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jatuh Tempo Berikutnya *</label>
              <input
                required
                type="date"
                value={pmForm.next_due_date}
                onChange={(e) => setPmForm({ ...pmForm, next_due_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            {pmForm.frequency_type === 'CUSTOM' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Interval (Hari) *</label>
                <input
                  type="number"
                  min="1"
                  value={pmForm.interval_days}
                  onChange={(e) => setPmForm({ ...pmForm, interval_days: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
            )}
            <div className={pmForm.frequency_type === 'CUSTOM' ? '' : 'sm:col-span-2'}>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Teknisi Penanggung Jawab (PIC)</label>
              <input
                value={pmForm.assigned_to}
                onChange={(e) => setPmForm({ ...pmForm, assigned_to: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Checklist Pekerjaan (1 baris per item)</label>
              <textarea
                rows={4}
                value={pmForm.checklistText}
                onChange={(e) => setPmForm({ ...pmForm, checklistText: e.target.value })}
                placeholder={'Cek indikator normal & suhu\nUkur parameter utama\nBersihkan filter udara'}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setPmModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">
              Simpan Jadwal PM
            </button>
          </div>
        </form>
      </Modal>

      {/* Per-Equipment Execute PM Modal */}
      <Modal
        open={Boolean(execPm)}
        onClose={() => setExecPm(null)}
        title={`Eksekusi PM — ${eq.code}`}
        subtitle={`${execPm?.title} (Otomatis mencatat log pemeliharaan & menggeser jadwal berikutnya)`}
      >
        <form onSubmit={handleCompletePm} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Pelaksanaan *</label>
              <input
                required
                type="date"
                value={execPmForm.done_date}
                onChange={(e) => setExecPmForm({ ...execPmForm, done_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kondisi Akhir Alat</label>
              <select
                value={execPmForm.condition_after}
                onChange={(e) => setExecPmForm({ ...execPmForm, condition_after: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="NORMAL">Normal / Serviceable</option>
                <option value="DEGRADED">Degraded / Terbatas</option>
                <option value="MAINTENANCE">Perlu Tindak Lanjut</option>
                <option value="FAULT">Gangguan / U/S</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Hasil Pelaksanaan / Checklist *</label>
              <textarea
                required
                rows={4}
                value={execPmForm.actions_taken}
                onChange={(e) => setExecPmForm({ ...execPmForm, actions_taken: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Parameter Pengukuran</label>
              <input
                value={execPmForm.measurements}
                onChange={(e) => setExecPmForm({ ...execPmForm, measurements: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Teknisi *</label>
              <input
                required
                value={execPmForm.technician_name}
                onChange={(e) => setExecPmForm({ ...execPmForm, technician_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Pemeriksa / Supervisor</label>
              <input
                value={execPmForm.supervisor_name}
                onChange={(e) => setExecPmForm({ ...execPmForm, supervisor_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <MultiPartReplacementInput
            items={pmInlineParts}
            onChange={setPmInlineParts}
            spareParts={spareParts}
            defaultReason="PREVENTIVE"
          />

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setExecPm(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700">
              <CalendarClock className="h-4 w-4" /> Selesaikan PM
            </button>
          </div>
        </form>
      </Modal>

      {/* Upload Attachment Modal */}
      <Modal
        open={uploadModal}
        onClose={() => setUploadModal(false)}
        title={`Upload Dokumen / Foto — ${eq.code}`}
        size="md"
      >
        <form onSubmit={handleUpload} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Jenis Lampiran</label>
            <select
              value={uType}
              onChange={(e) => setUType(e.target.value as DocType)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              {Object.entries(DOC_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Judul / Keterangan Dokumen</label>
            <input
              value={uTitle}
              onChange={(e) => setUTitle(e.target.value)}
              placeholder="Contoh: Berita Acara SAT Pemasangan 2021 / Foto Rak VHF"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Pilih File (Foto / PDF / Dokumen, maks 20MB) *</label>
            <input
              required
              type="file"
              onChange={(e) => setUFile(e.target.files?.[0] || null)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUploadModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={submitting || !uFile} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white hover:bg-[#134074]">
              {submitting ? 'Mengunggah...' : 'Upload Sekarang'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Image Preview Lightbox */}
      {previewImg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-6"
          onClick={() => setPreviewImg(null)}
        >
          <img src={previewImg} alt="Preview" className="max-h-[88vh] max-w-[90vw] rounded-xl shadow-2xl" />
        </div>
      )}
    </div>
  );
}

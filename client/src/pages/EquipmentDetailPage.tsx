import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Cpu,
  Download,
  Edit2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Printer,
  QrCode,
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
  PartDisposition,
  PartReason,
  SparePart,
} from '../types';
import { CategoryBadge, MaintTypeBadge, StatusBadge } from '../components/Badges';
import {
  calcAgeString,
  DISPOSITION_LABELS,
  DOC_TYPE_LABELS,
  formatBytes,
  formatCurrency,
  formatDate,
  formatDateTime,
  FREQ_LABELS,
  REASON_LABELS,
} from '../lib/constants';
import { exportEquipmentCardPdf } from '../lib/pdfExport';
import { EquipmentFormModal } from '../components/EquipmentFormModal';
import { Modal } from '../components/Modal';

type TabKey = 'timeline' | 'specs' | 'maintenance' | 'parts' | 'schedules' | 'attachments' | 'qr';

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
  const [uploadModal, setUploadModal] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [spareParts, setSpareParts] = useState<SparePart[]>([]);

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
    replacement_date: new Date().toISOString().slice(0, 10),
    part_name: '',
    part_number: '',
    quantity: '1',
    unit: 'Unit',
    old_serial_number: '',
    new_serial_number: '',
    reason: 'RUSAK' as PartReason,
    old_part_disposition: 'DISIMPAN' as PartDisposition,
    unit_cost: '0',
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
      });
      setMaintModal(false);
      setMForm((f) => ({ ...f, title: '', symptoms: '', root_cause: '', actions_taken: '', measurements: '', notes: '' }));
      await load();
    } finally {
      setSubmitting(false);
    }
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
        quantity: Number(pForm.quantity) || 1,
        unit_cost: Number(pForm.unit_cost) || 0,
      });
      setPartModal(false);
      setPForm((f) => ({
        ...f,
        spare_part_id: '',
        part_name: '',
        part_number: '',
        old_serial_number: '',
        new_serial_number: '',
        notes: '',
      }));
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

      {/* Tabs Navigation */}
      <div className="no-print flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs">
        {[
          { key: 'timeline', label: `Timeline Siklus Hidup (${timeline.length})`, icon: Clock },
          { key: 'specs', label: 'Identitas & Pengadaan', icon: FileText },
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

      {/* TAB 4: PART REPLACEMENTS */}
      {tab === 'parts' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Riwayat Pergantian Part &amp; Modul ({replacements.length})</h3>
            {canEdit && (
              <button
                type="button"
                onClick={() => setPartModal(true)}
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
                  <th className="px-3 py-2.5">Nama Part &amp; P/N</th>
                  <th className="px-3 py-2.5">Qty</th>
                  <th className="px-3 py-2.5">Traceability S/N (Lama → Baru)</th>
                  <th className="px-3 py-2.5">Alasan &amp; Disposisi</th>
                  <th className="px-3 py-2.5">Teknisi</th>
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
                        <p className="font-mono text-[11px] text-slate-500">P/N: {r.part_number || '—'}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono font-bold">
                        {r.quantity} {r.unit}
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px]">
                        <p className="text-slate-500">Lama: {r.old_serial_number || '—'}</p>
                        <p className="font-semibold text-emerald-700">Baru: {r.new_serial_number || '—'}</p>
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-block rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                          {REASON_LABELS[r.reason] || r.reason}
                        </span>
                        <p className="mt-1 text-[11px] text-slate-500">
                          Part lama: {DISPOSITION_LABELS[r.old_part_disposition] || r.old_part_disposition}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-slate-700">{r.technician_name}</p>
                        {r.notes && <p className="text-[11px] text-slate-500">{r.notes}</p>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: PM SCHEDULES */}
      {tab === 'schedules' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Jadwal Pemeliharaan Berkala ({schedules.length})</h3>
            <Link
              to="/schedules"
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Kelola Semua Jadwal PM →
            </Link>
          </div>
          {schedules.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">Belum ada jadwal PM untuk alat ini.</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {schedules.map((s) => (
                <div key={s.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                        {FREQ_LABELS[s.frequency_type] || s.frequency_type}
                      </span>
                      <h4 className="mt-1 text-sm font-bold text-slate-900">{s.title}</h4>
                    </div>
                    <div className="text-right font-mono text-xs">
                      <p className="text-[10px] text-slate-400">Jatuh Tempo</p>
                      <p className="font-bold text-slate-800">{formatDate(s.next_due_date)}</p>
                    </div>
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
                </div>
              ))}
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
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-sky-700">
                AIRNAV INDONESIA • CNS-ATM
              </p>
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
        subtitle="Pilih dari stok gudang untuk pengurangan stok otomatis, atau isi part secara manual."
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
                    part_number: found ? found.part_number : f.part_number,
                    unit: found ? found.unit : f.unit,
                    unit_cost: found ? String(found.unit_price) : f.unit_cost,
                  }));
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">— Input Manual (Di Luar Gudang) —</option>
                {spareParts.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    [{sp.part_code}] {sp.name} (P/N: {sp.part_number}) — Stok: {sp.stock_qty} {sp.unit}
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">Part Number (P/N)</label>
              <input
                value={pForm.part_number}
                onChange={(e) => setPForm({ ...pForm, part_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Penggantian *</label>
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan</label>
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

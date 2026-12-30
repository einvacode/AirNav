import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Package,
  Cpu,
  AlertTriangle,
  ArrowUpDown,
  Gauge,
  History,
  FileText,
  FileSpreadsheet,
  Upload,
  Edit2,
  Trash2,
  Search,
  ShieldCheck,
  Building2,
  Send,
} from 'lucide-react';
import { api, downloadExcel } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Branch, PaginatedResponse, PartAmoCondition, PartDisposition, PartReason, PartReplacement, SparePart } from '../types';
import { CategoryBadge } from '../components/Badges';
import {
  DISPOSITION_LABELS,
  DURABILITY_PRESETS,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatLifeDays,
  REASON_LABELS,
} from '../lib/constants';
import { exportPartsReportPdf } from '../lib/pdfExport';
import { Modal } from '../components/Modal';
import { ImportExcelModal } from '../components/ImportExcelModal';
import { Pagination } from '../components/Pagination';
import { EquipmentPicker } from '../components/EquipmentPicker';

export function PartsPage() {
  const { canEdit, isAdmin, isHq, isHqAdmin, branches, activeBranchId, user, settings } = useAuth();
  const canInspectAmo = Boolean(
    user &&
      (['hq_admin', 'branch_admin', 'branch_lead'].includes(user.role) || Number(user.inspector_auth) === 1)
  );
  const canRequestFromHq = Boolean(
    user && !isHq && ['branch_admin', 'branch_lead', 'technician'].includes(user.role)
  );
  const showBranchBadge = isHq && activeBranchId === 'ALL';
  const [tab, setTab] = useState<'durability' | 'replacements' | 'inventory' | 'hq_stock'>('durability');
  const [hqBranch, setHqBranch] = useState<Branch | null>(null);
  const [hqItems, setHqItems] = useState<SparePart[]>([]);
  const [hqSummary, setHqSummary] = useState({ total_items: 0, total_units: 0, serviceable: 0, quarantine: 0, low_stock: 0 });
  const [hqOnlyServiceable, setHqOnlyServiceable] = useState(false);
  const [reqPart, setReqPart] = useState<SparePart | null>(null);
  const [reqForm, setReqForm] = useState({
    quantity: '1',
    transfer_type: 'PINJAM_PAKAI' as 'PINJAM_PAKAI' | 'MUTASI_PERMANEN',
    urgency: 'EMERGENCY' as 'EMERGENCY' | 'NORMAL',
    notes: '',
  });

  // Shared pagination + search per active tab
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [durabilityList, setDurabilityList] = useState<PartReplacement[]>([]);
  const [durabilityAlertCount, setDurabilityAlertCount] = useState(0);
  const [durabilityFilter, setDurabilityFilter] = useState<'ALL' | 'ALERT' | 'HEALTHY'>('ALL');

  const [replacements, setReplacements] = useState<PartReplacement[]>([]);
  const [inventory, setInventory] = useState<SparePart[]>([]);
  const [lowCount, setLowCount] = useState(0);
  const [lowOnly, setLowOnly] = useState(false);
  const [amoCondFilter, setAmoCondFilter] = useState<'ALL' | 'SERVICEABLE' | 'QUARANTINE' | 'UNSERVICEABLE' | 'SHELF_ALERT'>('ALL');
  const [amoSummary, setAmoSummary] = useState({ serviceable: 0, quarantine: 0, unserviceable: 0, shelf_alert: 0 });
  const [inspectSp, setInspectSp] = useState<SparePart | null>(null);
  const [inspectSpForm, setInspectSpForm] = useState({ coc_number: '', batch_lot_no: '', shelf_life_until: '', amo_condition: 'SERVICEABLE' as PartAmoCondition, notes: '' });
  const [bannerMsg, setBannerMsg] = useState('');
  const [bannerErr, setBannerErr] = useState('');

  // Full spare parts dropdown only loaded when modal opens
  const [modalSpareParts, setModalSpareParts] = useState<SparePart[]>([]);

  // Modals
  const [repModal, setRepModal] = useState(false);
  const [spModal, setSpModal] = useState(false);
  const [editingSp, setEditingSp] = useState<SparePart | null>(null);
  const [stockModal, setStockModal] = useState<SparePart | null>(null);
  const [historyModal, setHistoryModal] = useState<{ part: SparePart; rows: any[] } | null>(null);

  const [repForm, setRepForm] = useState({
    equipment_id: '',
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

  const [spForm, setSpForm] = useState({
    branch_id: '',
    part_code: '',
    part_number: '',
    name: '',
    category: 'COM',
    brand: '',
    compatible_equipment: '',
    storage_location: '',
    stock_qty: '1',
    min_stock: '2',
    unit: 'Unit',
    unit_price: '0',
    expected_life_days: '365',
    reminder_before_days: '30',
    durability_notes: '',
    amo_condition: 'SERVICEABLE' as PartAmoCondition,
    batch_lot_no: '',
    coc_number: '',
    shelf_life_until: '',
    notes: '',
  });

  const [stockForm, setStockForm] = useState({ movement_type: 'IN', quantity: '1', notes: '' });
  const [importOpen, setImportOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadActiveTab = () => {
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (debouncedSearch) qs.set('search', debouncedSearch);

    if (tab === 'durability') {
      if (durabilityFilter !== 'ALL') qs.set('status', durabilityFilter);
      api
        .get<PaginatedResponse<PartReplacement>>(`/parts/durability/reminders?${qs.toString()}`)
        .then((res) => {
          setDurabilityList(res.items);
          setTotal(res.total);
          setTotalPages(res.total_pages);
          setDurabilityAlertCount(res.alert_total ?? 0);
        })
        .finally(() => setLoading(false));
    } else if (tab === 'replacements') {
      api
        .get<PaginatedResponse<PartReplacement>>(`/parts/replacements/list?${qs.toString()}`)
        .then((res) => {
          setReplacements(res.items);
          setTotal(res.total);
          setTotalPages(res.total_pages);
        })
        .finally(() => setLoading(false));
    } else if (tab === 'hq_stock') {
      const hqs = new URLSearchParams();
      if (debouncedSearch) hqs.set('search', debouncedSearch);
      if (hqOnlyServiceable) hqs.set('only_serviceable', '1');
      api
        .get<{ hq_branch: Branch | null; items: SparePart[]; summary: typeof hqSummary }>(`/parts/hq-stock?${hqs.toString()}`)
        .then((res) => {
          setHqBranch(res.hq_branch);
          setHqItems(res.items);
          setHqSummary(res.summary);
        })
        .finally(() => setLoading(false));
    } else {
      if (lowOnly) qs.set('low_stock', '1');
      if (amoCondFilter !== 'ALL') qs.set('amo_condition', amoCondFilter);
      api
        .get<PaginatedResponse<SparePart>>(`/parts?${qs.toString()}`)
        .then((res) => {
          setInventory(res.items);
          setTotal(res.total);
          setTotalPages(res.total_pages);
          setLowCount(res.low_total ?? 0);
          if (res.amo_summary) setAmoSummary(res.amo_summary);
        })
        .finally(() => setLoading(false));
    }
  };

  useEffect(() => {
    loadActiveTab();
  }, [tab, page, limit, debouncedSearch, durabilityFilter, lowOnly, amoCondFilter, hqOnlyServiceable]);

  // Initial badge counts
  useEffect(() => {
    api
      .get<PaginatedResponse<SparePart>>('/parts?page=1&limit=1')
      .then((r) => setLowCount(r.low_total ?? 0))
      .catch(() => {});
    api
      .get<PaginatedResponse<PartReplacement>>('/parts/durability/reminders?page=1&limit=1')
      .then((r) => setDurabilityAlertCount(r.alert_total ?? 0))
      .catch(() => {});
    api
      .get<{ hq_branch: Branch | null; items: SparePart[]; summary: typeof hqSummary }>('/parts/hq-stock')
      .then((r) => {
        setHqBranch(r.hq_branch);
        setHqSummary(r.summary);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (repModal) {
      api.get<SparePart[]>('/parts').then(setModalSpareParts).catch(() => {});
    }
  }, [repModal]);

  useEffect(() => {
    if (user?.full_name) {
      setRepForm((f) => ({ ...f, technician_name: f.technician_name || user.full_name }));
    }
  }, [user]);

  const switchTab = (next: 'durability' | 'replacements' | 'inventory' | 'hq_stock') => {
    setTab(next);
    setPage(1);
    setSearch('');
    setDebouncedSearch('');
  };

  const openRequestFromHq = (sp: SparePart) => {
    setReqPart(sp);
    setReqForm({
      quantity: '1',
      transfer_type: 'PINJAM_PAKAI',
      urgency: 'EMERGENCY',
      notes: `Permintaan dari Gudang Pusat (${hqBranch?.code || 'HQ'}) untuk kebutuhan pemeliharaan cabang ${user?.branch_code || ''}.`,
    });
  };

  const handleSubmitHqRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqPart || !hqBranch) return;
    setSaving(true);
    setBannerErr('');
    try {
      await api.post('/logistics/transfers', {
        from_branch_id: hqBranch.id,
        to_branch_id: user?.branch_id,
        spare_part_id: reqPart.id,
        part_name: reqPart.name,
        part_number: reqPart.part_number,
        quantity: Math.max(1, Number(reqForm.quantity) || 1),
        unit: reqPart.unit,
        transfer_type: reqForm.transfer_type,
        urgency: reqForm.urgency,
        notes: reqForm.notes,
      });
      setReqPart(null);
      setBannerMsg(
        `Permintaan ${reqPart.name} (${reqForm.quantity} ${reqPart.unit}) ke Gudang Pusat (${hqBranch.code}) berhasil diajukan! Pantau status pengiriman di menu RMA, Mutasi & Hour Meter.`
      );
    } catch (err: any) {
      setBannerErr(err.message || 'Gagal mengajukan permintaan ke Gudang Pusat.');
    } finally {
      setSaving(false);
    }
  };

  const openPreventiveReplace = (oldPart: PartReplacement) => {
    setRepForm({
      equipment_id: String(oldPart.equipment_id),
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
    setRepModal(true);
  };

  const handleSaveReplacement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/parts/replacements', {
        ...repForm,
        equipment_id: Number(repForm.equipment_id),
        spare_part_id: repForm.spare_part_id ? Number(repForm.spare_part_id) : null,
        supersedes_replacement_id: repForm.supersedes_replacement_id ? Number(repForm.supersedes_replacement_id) : null,
        quantity: Number(repForm.quantity) || 1,
        unit_cost: Number(repForm.unit_cost) || 0,
        expected_life_days: Number(repForm.expected_life_days) || 0,
        reminder_before_days: Number(repForm.reminder_before_days) || 30,
      });
      setRepModal(false);
      setRepForm((f) => ({
        ...f,
        equipment_id: '',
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
      loadActiveTab();
    } finally {
      setSaving(false);
    }
  };

  const openSpModal = (sp?: SparePart, forceBranchId?: number) => {
    const centralBranch = branches.find((b) => Number(b.is_central_warehouse) === 1 || b.code === 'HQ');
    const defaultBranch =
      forceBranchId
        ? String(forceBranchId)
        : activeBranchId && activeBranchId !== 'ALL'
          ? activeBranchId
          : centralBranch
            ? String(centralBranch.id)
            : branches[0]
              ? String(branches[0].id)
              : '';

    if (sp) {
      setEditingSp(sp);
      setSpForm({
        branch_id: sp.branch_id ? String(sp.branch_id) : defaultBranch,
        part_code: sp.part_code,
        part_number: sp.part_number,
        name: sp.name,
        category: sp.category,
        brand: sp.brand,
        compatible_equipment: sp.compatible_equipment,
        storage_location: sp.storage_location,
        stock_qty: String(sp.stock_qty),
        min_stock: String(sp.min_stock),
        unit: sp.unit,
        unit_price: String(sp.unit_price),
        expected_life_days: String(sp.expected_life_days || 0),
        reminder_before_days: String(sp.reminder_before_days || 30),
        durability_notes: sp.durability_notes || '',
        amo_condition: (sp.amo_condition || 'SERVICEABLE') as PartAmoCondition,
        batch_lot_no: sp.batch_lot_no || '',
        coc_number: sp.coc_number || '',
        shelf_life_until: sp.shelf_life_until || '',
        notes: sp.notes,
      });
    } else {
      setEditingSp(null);
      setSpForm({
        branch_id: defaultBranch,
        part_code: '',
        part_number: '',
        name: '',
        category: 'COM',
        brand: '',
        compatible_equipment: '',
        storage_location: '',
        stock_qty: '1',
        min_stock: '2',
        unit: 'Unit',
        unit_price: '0',
        expected_life_days: '365',
        reminder_before_days: '30',
        durability_notes: '',
        amo_condition: 'QUARANTINE',
        batch_lot_no: '',
        coc_number: '',
        shelf_life_until: '',
        notes: '',
      });
    }
    setSpModal(true);
  };

  const handleSaveSparePart = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...spForm,
        branch_id: spForm.branch_id ? Number(spForm.branch_id) : undefined,
        stock_qty: Number(spForm.stock_qty) || 0,
        min_stock: Number(spForm.min_stock) || 1,
        unit_price: Number(spForm.unit_price) || 0,
        expected_life_days: Number(spForm.expected_life_days) || 0,
        reminder_before_days: Number(spForm.reminder_before_days) || 30,
      };
      if (editingSp) await api.put(`/parts/${editingSp.id}`, payload);
      else await api.post('/parts', payload);
      setSpModal(false);
      loadActiveTab();
    } finally {
      setSaving(false);
    }
  };

  const handleStockAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockModal) return;
    setSaving(true);
    try {
      await api.post(`/parts/${stockModal.id}/stock`, {
        movement_type: stockForm.movement_type,
        quantity: Number(stockForm.quantity) || 1,
        notes: stockForm.notes,
      });
      setStockModal(null);
      setStockForm({ movement_type: 'IN', quantity: '1', notes: '' });
      loadActiveTab();
    } finally {
      setSaving(false);
    }
  };

  const handleIncomingInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectSp) return;
    setSaving(true);
    setBannerErr('');
    try {
      const res = await api.post<{ message: string }>(`/parts/${inspectSp.id}/incoming-inspect`, inspectSpForm);
      setBannerMsg(res.message);
      setInspectSp(null);
      loadActiveTab();
    } catch (err: any) {
      setBannerErr(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openMovements = async (part: SparePart) => {
    const rows = await api.get<any[]>(`/parts/${part.id}/movements`);
    setHistoryModal({ part, rows });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            Pergantian Part, Durability &amp; Stok Gudang
          </h1>
          <p className="text-xs text-slate-500">
            Reminder usia pakai part, riwayat S/N lama → baru, dan stok suku cadang terintegrasi (mode tabel cepat ber-halaman).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              const [reps, inv] = await Promise.all([
                api.get<PaginatedResponse<PartReplacement>>('/parts/replacements/list?page=1&limit=200'),
                api.get<PaginatedResponse<SparePart>>('/parts?page=1&limit=200'),
              ]);
              exportPartsReportPdf(reps.items, inv.items, 'Rekap Pergantian Part & Stok Gudang', settings);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-3.5 w-3.5 text-rose-600" /> PDF
          </button>
          <button
            type="button"
            onClick={() => downloadExcel('/reports/export/parts.xlsx')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Excel
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
              >
                <Upload className="h-3.5 w-3.5 text-sky-700" /> Import Excel
              </button>
              <button
                type="button"
                onClick={() => setRepModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Cpu className="h-3.5 w-3.5" /> + Ganti Part
              </button>
              <button
                type="button"
                onClick={() => openSpModal()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#134074]"
              >
                <Plus className="h-3.5 w-3.5" /> + Stok Part
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-white p-2.5 shadow-xs">
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => switchTab('durability')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === 'durability' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Gauge className="h-3.5 w-3.5" />
            Reminder Durability
            {durabilityAlertCount > 0 && (
              <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {durabilityAlertCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => switchTab('replacements')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === 'replacements' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Riwayat Ganti Part
          </button>
          <button
            type="button"
            onClick={() => switchTab('inventory')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === 'inventory' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            {isHq ? 'Semua Stok Nasional' : 'Stok Gudang Cabang'}
            {lowCount > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {lowCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => switchTab('hq_stock')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === 'hq_stock' ? 'bg-indigo-700 text-white' : 'text-indigo-700 hover:bg-indigo-50'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Stok Gudang Pusat (HQ)
            {hqSummary.total_units > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  tab === 'hq_stock' ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-800'
                }`}
              >
                {hqSummary.total_units}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'durability' && (
            <select
              value={durabilityFilter}
              onChange={(e) => {
                setDurabilityFilter(e.target.value as any);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="ALL">Semua Status Usia</option>
              <option value="ALERT">Perlu Rawat / Ganti ({durabilityAlertCount})</option>
              <option value="HEALTHY">Aman</option>
            </select>
          )}
          {tab === 'inventory' && (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-rose-700">
              <input
                type="checkbox"
                checked={lowOnly}
                onChange={(e) => {
                  setLowOnly(e.target.checked);
                  setPage(1);
                }}
              />
              Stok Menipis Saja
            </label>
          )}
          {tab === 'hq_stock' && (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <input
                type="checkbox"
                checked={hqOnlyServiceable}
                onChange={(e) => setHqOnlyServiceable(e.target.checked)}
              />
              Siap Kirim (Tag Hijau) Saja
            </label>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari part, merek, P/N, S/N, alat..."
              className="w-56 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* TAB 1: DURABILITY COMPACT TABLE */}
      {tab === 'durability' && (
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <th className="px-3 py-2.5">Sisa Usia</th>
                  <th className="px-3 py-2.5">Peralatan</th>
                  <th className="px-3 py-2.5">Part &amp; Merek</th>
                  <th className="px-3 py-2.5">Progress Usia Pakai</th>
                  <th className="px-3 py-2.5">Catatan Durability</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">Memuat data durability...</td></tr>
                ) : durabilityList.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">Tidak ada part sesuai filter.</td></tr>
                ) : (
                  durabilityList.map((r) => {
                    const isExpired = r.durability_status === 'EXPIRED';
                    const isReminder = r.durability_status === 'REMINDER';
                    return (
                      <tr key={r.id} className={isExpired ? 'bg-rose-50/35' : isReminder ? 'bg-amber-50/35' : 'hover:bg-slate-50'}>
                        <td className="whitespace-nowrap px-3 py-2">
                          <span
                            className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                              isExpired
                                ? 'bg-rose-100 text-rose-700'
                                : isReminder
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isExpired ? `LEWAT ${Math.abs(r.days_remaining || 0)}h` : `Sisa ${r.days_remaining}h`}
                          </span>
                          <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                            Target: {formatDate(r.next_service_due)}
                          </p>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {showBranchBadge && r.branch_code && (
                              <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                                {r.branch_code}
                              </span>
                            )}
                            {r.equipment_category && <CategoryBadge category={r.equipment_category} />}
                            <Link to={`/equipment/${r.equipment_id}`} className="font-mono text-xs font-bold text-[#0B2545] hover:underline">
                              {r.equipment_code}
                            </Link>
                          </div>
                          <p className="max-w-[160px] truncate text-[10px] text-slate-500">{r.equipment_name}</p>
                        </td>
                        <td className="max-w-[210px] px-3 py-2">
                          <p className="truncate text-xs font-bold text-slate-900">{r.part_name}</p>
                          <p className="truncate text-[10px] text-sky-700">
                            {r.part_brand ? `Merek: ${r.part_brand}` : '—'} • P/N: {r.part_number || '—'}
                          </p>
                        </td>
                        <td className="w-44 px-3 py-2">
                          <div className="mb-1 flex justify-between font-mono text-[10px] text-slate-600">
                            <span>{r.days_used}/{r.expected_life_days}h</span>
                            <span className="font-bold">{r.usage_pct}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${isExpired ? 'bg-rose-500' : isReminder ? 'bg-amber-500' : 'bg-emerald-500'}`}
                              style={{ width: `${Math.min(100, r.usage_pct || 0)}%` }}
                            />
                          </div>
                          <p className="mt-0.5 text-[10px] text-slate-400">
                            Pasang: {formatDate(r.replacement_date)} ({formatLifeDays(r.expected_life_days)})
                          </p>
                        </td>
                        <td className="max-w-[240px] px-3 py-2">
                          <p className="line-clamp-2 text-[11px] text-slate-600" title={r.durability_notes}>
                            {r.durability_notes || '—'}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openPreventiveReplace(r)}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-indigo-700"
                            >
                              <Cpu className="h-3 w-3" /> Rawat/Ganti
                            </button>
                          )}
                        </td>
                      </tr>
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
            label="part terpantau"
          />
        </div>
      )}

      {/* TAB 2: REPLACEMENTS */}
      {tab === 'replacements' && (
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5">Peralatan</th>
                  <th className="px-3 py-2.5">Suku Cadang / Merek / P/N</th>
                  <th className="px-3 py-2.5">Qty</th>
                  <th className="px-3 py-2.5">S/N Lama → Baru</th>
                  <th className="px-3 py-2.5">Alasan &amp; Disposisi</th>
                  <th className="px-3 py-2.5">Teknisi</th>
                  {isAdmin && <th className="px-3 py-2.5 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={isAdmin ? 8 : 7} className="px-4 py-8 text-center text-xs text-slate-500">Memuat riwayat ganti part...</td></tr>
                ) : replacements.length === 0 ? (
                  <tr><td colSpan={isAdmin ? 8 : 7} className="px-4 py-8 text-center text-xs text-slate-500">Belum ada data pergantian part.</td></tr>
                ) : (
                  replacements.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-3 py-2 font-mono">{formatDate(r.replacement_date)}</td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1">
                          {showBranchBadge && r.branch_code && (
                            <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                              {r.branch_code}
                            </span>
                          )}
                          <Link to={`/equipment/${r.equipment_id}`} className="font-mono text-xs font-bold text-sky-700 hover:underline">
                            {r.equipment_code}
                          </Link>
                        </div>
                        <p className="max-w-[160px] truncate text-[10px] text-slate-500">{r.equipment_name}</p>
                      </td>
                      <td className="max-w-[220px] px-3 py-2">
                        <p className="truncate font-bold text-slate-800">{r.part_name}</p>
                        <p className="truncate font-mono text-[10px] text-slate-500">
                          {r.part_brand ? `${r.part_brand} • ` : ''}P/N: {r.part_number || '—'}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono font-bold">
                        {r.quantity} {r.unit}
                      </td>
                      <td className="px-3 py-2 font-mono text-[10px]">
                        <p className="text-slate-500">L: {r.old_serial_number || '—'}</p>
                        <p className="font-semibold text-emerald-700">B: {r.new_serial_number || '—'}</p>
                      </td>
                      <td className="px-3 py-2">
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {REASON_LABELS[r.reason] || r.reason}
                        </span>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          {DISPOSITION_LABELS[r.old_part_disposition] || r.old_part_disposition}
                        </p>
                      </td>
                      <td className="max-w-[140px] truncate px-3 py-2 font-medium text-slate-800">{r.technician_name}</td>
                      {isAdmin && (
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!confirm('Hapus catatan pergantian part ini?')) return;
                              await api.delete(`/parts/replacements/${r.id}`);
                              loadActiveTab();
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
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
            label="riwayat ganti part"
          />
        </div>
      )}

      {/* TAB 3: INVENTORY (AMO Tagging: Serviceable / Quarantine / Unserviceable + CoC + Shelf-Life) */}
      {tab === 'inventory' && (
        <div className="space-y-3">
          {bannerMsg && (
            <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
              <span>{bannerMsg}</span>
              <button type="button" onClick={() => setBannerMsg('')} className="underline">Tutup</button>
            </div>
          )}
          {bannerErr && (
            <div className="flex items-center justify-between rounded-xl bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-800 ring-1 ring-rose-200">
              <span>{bannerErr}</span>
              <button type="button" onClick={() => setBannerErr('')} className="underline">Tutup</button>
            </div>
          )}

          {/* AMO Condition Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { key: 'ALL', label: 'Semua Tag AMO', count: amoSummary.serviceable + amoSummary.quarantine + amoSummary.unserviceable },
              { key: 'SERVICEABLE', label: 'Tag Hijau (Serviceable)', count: amoSummary.serviceable },
              { key: 'QUARANTINE', label: 'Karantina (Incoming QA)', count: amoSummary.quarantine },
              { key: 'UNSERVICEABLE', label: 'Tag Merah (Unserviceable)', count: amoSummary.unserviceable },
              { key: 'SHELF_ALERT', label: 'Shelf-Life Alert (H-60)', count: amoSummary.shelf_alert },
            ].map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setAmoCondFilter(p.key as any);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  amoCondFilter === p.key
                    ? 'bg-[#0B2545] text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span>{p.label}</span>
                <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${amoCondFilter === p.key ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
                  {p.count}
                </span>
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <th className="px-3 py-2.5">Kode &amp; Nama Part</th>
                  <th className="px-3 py-2.5">P/N &amp; Merek</th>
                  <th className="px-3 py-2.5">Tag AMO, CoC &amp; Shelf-Life</th>
                  <th className="px-3 py-2.5">Durability / Usia Pakai</th>
                  <th className="px-3 py-2.5">Lokasi Gudang</th>
                  <th className="px-3 py-2.5 text-center">Stok / Min</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">Memuat stok gudang...</td></tr>
                ) : inventory.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">Tidak ada suku cadang sesuai filter.</td></tr>
                ) : (
                  inventory.map((sp) => {
                    const isLow = sp.stock_qty <= sp.min_stock;
                    const cond = sp.amo_condition || 'SERVICEABLE';
                    return (
                      <tr key={sp.id} className={cond === 'QUARANTINE' ? 'bg-amber-50/40' : isLow ? 'bg-rose-50/35' : 'hover:bg-slate-50/60'}>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {showBranchBadge && sp.branch_code && (
                              <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                                {sp.branch_code}
                              </span>
                            )}
                            <CategoryBadge category={sp.category} />
                            <span className="font-mono text-xs font-bold text-[#0B2545]">{sp.part_code}</span>
                          </div>
                          <p className="mt-0.5 max-w-[210px] truncate text-xs font-bold text-slate-800">{sp.name}</p>
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-mono text-slate-700">{sp.part_number}</p>
                          <p className="text-[10px] font-semibold text-sky-700">{sp.brand || '—'}</p>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1">
                            {cond === 'SERVICEABLE' && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-800 ring-1 ring-emerald-300">
                                TAG HIJAU • SERVICEABLE
                              </span>
                            )}
                            {cond === 'QUARANTINE' && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-900 ring-1 ring-amber-300">
                                KARANTINA • QUARANTINE
                              </span>
                            )}
                            {cond === 'UNSERVICEABLE' && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-extrabold text-rose-800 ring-1 ring-rose-300">
                                TAG MERAH • U/S
                              </span>
                            )}
                          </div>
                          {(sp.coc_number || sp.batch_lot_no) && (
                            <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                              {sp.coc_number ? `CoC: ${sp.coc_number}` : ''}
                              {sp.coc_number && sp.batch_lot_no ? ' • ' : ''}
                              {sp.batch_lot_no ? `Lot: ${sp.batch_lot_no}` : ''}
                            </p>
                          )}
                          {sp.shelf_life_until && (
                            <p
                              className={`mt-0.5 font-mono text-[10px] font-bold ${
                                sp.shelf_life_status === 'EXPIRED'
                                  ? 'text-rose-700'
                                  : sp.shelf_life_status === 'EXPIRING_SOON'
                                    ? 'text-amber-700'
                                    : 'text-slate-500'
                              }`}
                            >
                              Shelf-Life: {formatDate(sp.shelf_life_until)}
                              {sp.shelf_life_status === 'EXPIRED' ? ' (EXPIRED!)' : sp.shelf_life_status === 'EXPIRING_SOON' ? ` (H-${sp.shelf_life_days_remaining})` : ''}
                            </p>
                          )}
                        </td>
                        <td className="max-w-[200px] px-3 py-2">
                          {(sp.expected_life_days || 0) > 0 ? (
                            <>
                              <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
                                <Gauge className="h-2.5 w-2.5" /> {formatLifeDays(sp.expected_life_days)}
                              </span>
                              {sp.durability_notes && (
                                <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-500" title={sp.durability_notes}>
                                  {sp.durability_notes}
                                </p>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{sp.storage_location || '—'}</td>
                        <td className="px-3 py-2 text-center">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
                              isLow ? 'bg-rose-100 text-rose-700' : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isLow && <AlertTriangle className="h-3 w-3" />}
                            {sp.stock_qty} {sp.unit}
                          </span>
                          <p className="text-[10px] text-slate-400">Min: {sp.min_stock}</p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            {cond === 'QUARANTINE' && canInspectAmo && (
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectSp(sp);
                                  setInspectSpForm({
                                    coc_number: sp.coc_number || `COC-AN-${new Date().getFullYear()}-${String(sp.id).padStart(4, '0')}`,
                                    batch_lot_no: sp.batch_lot_no || '',
                                    shelf_life_until: sp.shelf_life_until || '',
                                    amo_condition: 'SERVICEABLE',
                                    notes: sp.notes || '',
                                  });
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                                title="Incoming Inspection — Loloskan ke Tag Hijau (Serviceable)"
                              >
                                <ShieldCheck className="h-3 w-3" /> Inspeksi QA
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStockModal(sp);
                                  setStockForm({ movement_type: 'IN', quantity: '1', notes: '' });
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-700 hover:bg-sky-100"
                              >
                                <ArrowUpDown className="h-3 w-3" /> Stok
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openMovements(sp)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-100"
                              title="Riwayat Mutasi"
                            >
                              <History className="h-3.5 w-3.5" />
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openSpModal(sp)}
                                className="rounded p-1 text-slate-500 hover:bg-slate-100"
                                title="Edit"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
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
            label="suku cadang"
          />
        </div>
        </div>
      )}

      {/* TAB 4: STOK GUDANG PUSAT (HQ BUFFER STOCK — VISIBLE TO ALL BRANCHES & HQ) */}
      {tab === 'hq_stock' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-gradient-to-r from-[#0B2545] to-[#134074] p-4 text-white shadow-xs">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 text-sky-300">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-amber-400/20 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-200 ring-1 ring-amber-300/40">
                    {hqBranch?.code || 'HQ'} · GUDANG PUSAT
                  </span>
                  <h2 className="text-sm font-extrabold">{hqBranch?.name || 'Gudang & Workshop Pusat AirNav'}</h2>
                </div>
                <p className="mt-1 text-[11px] text-slate-300">
                  {isHq
                    ? 'Stok buffer strategis Kantor Pusat untuk distribusi cepat atau pinjam-pakai darurat ke seluruh cabang AirNav.'
                    : 'Katalog real-time stok buffer Kantor Pusat. Klik "Minta dari Pusat" untuk mengajukan pengiriman darurat atau distribusi ke cabang Anda.'}
                </p>
              </div>
            </div>
            {isHqAdmin && hqBranch && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openSpModal(undefined, hqBranch.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-sky-400"
                >
                  <Plus className="h-3.5 w-3.5" /> Tambah Stok Pusat
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-[10px] font-bold text-slate-500 uppercase">Jenis Spare Part Pusat</p>
              <p className="mt-0.5 font-mono text-xl font-extrabold text-[#0B2545]">{hqSummary.total_items}</p>
            </div>
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
              <p className="text-[10px] font-bold text-indigo-700 uppercase">Total Unit Buffer</p>
              <p className="mt-0.5 font-mono text-xl font-extrabold text-indigo-800">{hqSummary.total_units}</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
              <p className="text-[10px] font-bold text-emerald-700 uppercase">Siap Kirim (Tag Hijau)</p>
              <p className="mt-0.5 font-mono text-xl font-extrabold text-emerald-800">{hqSummary.serviceable}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
              <p className="text-[10px] font-bold text-amber-700 uppercase">Karantina QA Pusat</p>
              <p className="mt-0.5 font-mono text-xl font-extrabold text-amber-800">{hqSummary.quarantine}</p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Kode &amp; P/N</th>
                    <th className="px-3 py-2.5">Nama Spare Part / Merk</th>
                    <th className="px-3 py-2.5">Kompatibilitas &amp; Rak</th>
                    <th className="px-3 py-2.5 text-center">Tag AMO</th>
                    <th className="px-3 py-2.5 text-center">Stok Pusat</th>
                    <th className="px-3 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">Memuat stok Gudang Pusat...</td>
                    </tr>
                  ) : hqItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        Belum ada data stok di Gudang Pusat sesuai filter ini.
                      </td>
                    </tr>
                  ) : (
                    hqItems.map((sp) => {
                      const low = sp.stock_qty <= sp.min_stock;
                      const cond = sp.amo_condition || 'SERVICEABLE';
                      const canOrder = cond === 'SERVICEABLE' && sp.stock_qty > 0;
                      return (
                        <tr key={sp.id} className="hover:bg-slate-50/80">
                          <td className="px-3 py-2.5 align-top">
                            <p className="font-mono font-bold text-[#0B2545]">{sp.part_code}</p>
                            <p className="font-mono text-[10px] text-slate-500">P/N: {sp.part_number}</p>
                            <div className="mt-1"><CategoryBadge category={sp.category} /></div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <p className="font-bold text-slate-900">{sp.name}</p>
                            <p className="text-[11px] text-slate-500">{sp.brand || '-'} · {formatCurrency(sp.unit_price)}</p>
                            {sp.coc_number && (
                              <p className="mt-0.5 font-mono text-[10px] text-emerald-700">CoC: {sp.coc_number}</p>
                            )}
                          </td>
                          <td className="px-3 py-2.5 align-top text-[11px] text-slate-600">
                            <p>{sp.compatible_equipment || '-'}</p>
                            <p className="text-[10px] text-slate-400">Lokasi: {sp.storage_location || 'Gudang Pusat'}</p>
                            {sp.shelf_life_until && (
                              <p className="text-[10px] font-medium text-amber-700">Shelf-Life: {formatDate(sp.shelf_life_until)}</p>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center align-top">
                            <span
                              className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                cond === 'SERVICEABLE'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : cond === 'QUARANTINE'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {cond === 'SERVICEABLE' ? 'TAG HIJAU' : cond === 'QUARANTINE' ? 'KARANTINA' : 'TAG MERAH'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center align-top">
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs font-extrabold ${
                                low ? 'bg-rose-100 text-rose-800' : 'bg-indigo-50 text-indigo-900'
                              }`}
                            >
                              {sp.stock_qty} {sp.unit}
                            </span>
                            <p className="mt-0.5 text-[10px] text-slate-400">Min: {sp.min_stock}</p>
                          </td>
                          <td className="px-3 py-2.5 text-right align-top">
                            <div className="flex items-center justify-end gap-1.5">
                              {canRequestFromHq && (
                                <button
                                  type="button"
                                  disabled={!canOrder}
                                  onClick={() => openRequestFromHq(sp)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                                >
                                  <Send className="h-3 w-3" /> Minta dari Pusat
                                </button>
                              )}
                              {isHqAdmin && (
                                <>
                                  {cond === 'QUARANTINE' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInspectSp(sp);
                                        setInspectSpForm({
                                          amo_condition: 'SERVICEABLE',
                                          coc_number: sp.coc_number || '',
                                          batch_lot_no: sp.batch_lot_no || '',
                                          shelf_life_until: sp.shelf_life_until || '',
                                          notes: '',
                                        });
                                      }}
                                      className="rounded-lg bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-200"
                                    >
                                      Inspeksi QA
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStockModal(sp);
                                      setStockForm({ movement_type: 'IN', quantity: '1', notes: '' });
                                    }}
                                    className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    Stok +/-
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openSpModal(sp)}
                                    className="rounded p-1 text-slate-500 hover:bg-slate-100"
                                    title="Edit"
                                  >
                                    <Edit2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Record Part Replacement Modal */}
      <Modal
        open={repModal}
        onClose={() => setRepModal(false)}
        title="Catat Pergantian Part / Modul"
        subtitle="Cari alat cepat, pilih stok gudang untuk pengurangan otomatis, dan atur reminder durability."
      >
        <form onSubmit={handleSaveReplacement} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Cari &amp; Pilih Peralatan *</label>
              <EquipmentPicker
                required
                value={repForm.equipment_id}
                onChange={(val) => setRepForm({ ...repForm, equipment_id: val })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Pilih dari Stok Gudang (Opsional)</label>
              <select
                value={repForm.spare_part_id}
                onChange={(e) => {
                  const sid = e.target.value;
                  const found = modalSpareParts.find((x) => String(x.id) === sid);
                  setRepForm((f) => ({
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
                <option value="">— Input Manual —</option>
                {modalSpareParts.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    [{sp.part_code}] {sp.name} ({sp.brand || '-'}) — Stok: {sp.stock_qty} {sp.unit}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Part *</label>
              <input
                required
                value={repForm.part_name}
                onChange={(e) => setRepForm({ ...repForm, part_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Merek Part</label>
              <input
                value={repForm.part_brand}
                onChange={(e) => setRepForm({ ...repForm, part_brand: e.target.value })}
                placeholder="Contoh: Rohde & Schwarz, EBM-Papst, Yuasa"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Part Number (P/N)</label>
              <input
                value={repForm.part_number}
                onChange={(e) => setRepForm({ ...repForm, part_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Ganti *</label>
              <input
                required
                type="date"
                value={repForm.replacement_date}
                onChange={(e) => setRepForm({ ...repForm, replacement_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Jumlah</label>
                <input
                  type="number"
                  min="1"
                  value={repForm.quantity}
                  onChange={(e) => setRepForm({ ...repForm, quantity: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Satuan</label>
                <input
                  value={repForm.unit}
                  onChange={(e) => setRepForm({ ...repForm, unit: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Teknisi *</label>
              <input
                required
                value={repForm.technician_name}
                onChange={(e) => setRepForm({ ...repForm, technician_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">S/N Part Lama</label>
              <input
                value={repForm.old_serial_number}
                onChange={(e) => setRepForm({ ...repForm, old_serial_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">S/N Part Baru</label>
              <input
                value={repForm.new_serial_number}
                onChange={(e) => setRepForm({ ...repForm, new_serial_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Alasan</label>
              <select
                value={repForm.reason}
                onChange={(e) => setRepForm({ ...repForm, reason: e.target.value as PartReason })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="RUSAK">Rusak / Fault</option>
                <option value="UMUR_PAKAI">Umur Pakai Habis</option>
                <option value="PREVENTIVE">Preventive</option>
                <option value="UPGRADE">Upgrade</option>
                <option value="LAINNYA">Lainnya</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status Part Lama</label>
              <select
                value={repForm.old_part_disposition}
                onChange={(e) => setRepForm({ ...repForm, old_part_disposition: e.target.value as PartDisposition })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="DISIMPAN">Disimpan di Gudang</option>
                <option value="KIRIM_REPAIR">Kirim Repair Vendor</option>
                <option value="KALIBRASI">Kirim Kalibrasi</option>
                <option value="SCRAP">Scrap / Afkir</option>
              </select>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 sm:col-span-2">
              <p className="mb-2 text-xs font-bold text-amber-900">
                Durability &amp; Reminder Usia Pakai (Cegah Rusak Sebelum Habis Umur)
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Rata-rata Usia Pakai (Hari)</label>
                  <input
                    type="number"
                    min="0"
                    value={repForm.expected_life_days}
                    onChange={(e) => setRepForm({ ...repForm, expected_life_days: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {DURABILITY_PRESETS.slice(1, 6).map((p) => (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => setRepForm({ ...repForm, expected_life_days: String(p.days) })}
                        className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-amber-100"
                      >
                        {p.label.split(' (')[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Ingatkan Sebelum Habis (Hari)</label>
                  <input
                    type="number"
                    min="1"
                    value={repForm.reminder_before_days}
                    onChange={(e) => setRepForm({ ...repForm, reminder_before_days: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Catatan Ketahanan / Durability</label>
                  <textarea
                    rows={2}
                    value={repForm.durability_notes}
                    onChange={(e) => setRepForm({ ...repForm, durability_notes: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setRepModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white">
              {saving ? 'Menyimpan...' : 'Simpan Pergantian'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Spare Part Create/Edit Modal */}
      <Modal
        open={spModal}
        onClose={() => setSpModal(false)}
        title={editingSp ? `Edit Spare Part: ${editingSp.part_code}` : 'Tambah Master Suku Cadang'}
      >
        <form onSubmit={handleSaveSparePart} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {isHqAdmin && (
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Lokasi Gudang / Cabang *</label>
                <select
                  value={spForm.branch_id}
                  onChange={(e) => setSpForm({ ...spForm, branch_id: e.target.value })}
                  className="w-full rounded-lg border border-indigo-200 bg-indigo-50/40 px-3 py-2 text-xs font-semibold text-[#0B2545]"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {Number(b.is_central_warehouse) === 1 ? `🏢 [${b.code}] ${b.name} (Gudang Pusat)` : `[${b.code}] ${b.name}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kode Part *</label>
              <input required value={spForm.part_code} onChange={(e) => setSpForm({ ...spForm, part_code: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Part Number (P/N) *</label>
              <input required value={spForm.part_number} onChange={(e) => setSpForm({ ...spForm, part_number: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Suku Cadang *</label>
              <input required value={spForm.name} onChange={(e) => setSpForm({ ...spForm, name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kategori</label>
              <select value={spForm.category} onChange={(e) => setSpForm({ ...spForm, category: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <option value="COM">COM</option>
                <option value="NAV">NAV</option>
                <option value="SUR">SUR</option>
                <option value="ATM">ATM</option>
                <option value="SUP">SUP</option>
                <option value="GENERAL">GENERAL</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Merk</label>
              <input value={spForm.brand} onChange={(e) => setSpForm({ ...spForm, brand: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kompatibel Alat</label>
              <input value={spForm.compatible_equipment} onChange={(e) => setSpForm({ ...spForm, compatible_equipment: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Lokasi Penyimpanan</label>
              <input value={spForm.storage_location} onChange={(e) => setSpForm({ ...spForm, storage_location: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            {!editingSp && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Stok Awal</label>
                <input type="number" min="0" value={spForm.stock_qty} onChange={(e) => setSpForm({ ...spForm, stock_qty: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Stok Minimum</label>
              <input type="number" min="0" value={spForm.min_stock} onChange={(e) => setSpForm({ ...spForm, min_stock: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Satuan</label>
              <input value={spForm.unit} onChange={(e) => setSpForm({ ...spForm, unit: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Harga Satuan (Rp)</label>
              <input type="number" min="0" value={spForm.unit_price} onChange={(e) => setSpForm({ ...spForm, unit_price: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 sm:col-span-2">
              <p className="mb-2 text-xs font-bold text-emerald-950">Tagging Gudang AMO, Batch/CoC &amp; Shelf-Life</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Status Tag AMO</label>
                  <select
                    value={spForm.amo_condition}
                    onChange={(e) => setSpForm({ ...spForm, amo_condition: e.target.value as PartAmoCondition })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="SERVICEABLE">Tag Hijau — SERVICEABLE (Siap Pasang)</option>
                    <option value="QUARANTINE">Karantina — QUARANTINE (Menunggu Incoming QA)</option>
                    <option value="UNSERVICEABLE">Tag Merah — UNSERVICEABLE / Repairable</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">No. CoC / Form 1</label>
                  <input
                    value={spForm.coc_number}
                    onChange={(e) => setSpForm({ ...spForm, coc_number: e.target.value })}
                    placeholder="COC-AN-2026-0001"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">No. Batch / Lot Pabrikan</label>
                  <input
                    value={spForm.batch_lot_no}
                    onChange={(e) => setSpForm({ ...spForm, batch_lot_no: e.target.value })}
                    placeholder="LOT-2026-001"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Shelf-Life s/d (Baterai/Sealant/Kapasitor)</label>
                  <input
                    type="date"
                    value={spForm.shelf_life_until}
                    onChange={(e) => setSpForm({ ...spForm, shelf_life_until: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 sm:col-span-2">
              <p className="mb-2 text-xs font-bold text-amber-900">Benchmark Durability &amp; Reminder Default</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Rata-rata Usia Pakai (Hari)</label>
                  <input type="number" min="0" value={spForm.expected_life_days} onChange={(e) => setSpForm({ ...spForm, expected_life_days: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs" />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {DURABILITY_PRESETS.slice(1, 6).map((p) => (
                      <button key={p.days} type="button" onClick={() => setSpForm({ ...spForm, expected_life_days: String(p.days) })} className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-amber-100">
                        {p.label.split(' (')[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Ingatkan Sebelum Habis (Hari)</label>
                  <input type="number" min="1" value={spForm.reminder_before_days} onChange={(e) => setSpForm({ ...spForm, reminder_before_days: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs" />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Catatan Durability</label>
                  <textarea rows={2} value={spForm.durability_notes} onChange={(e) => setSpForm({ ...spForm, durability_notes: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs" />
                </div>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setSpModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">Simpan Suku Cadang</button>
          </div>
        </form>
      </Modal>

      {/* AMO Incoming Inspection Modal */}
      <Modal
        open={Boolean(inspectSp)}
        onClose={() => setInspectSp(null)}
        title={`Incoming Inspection QA — ${inspectSp?.part_code || ''}`}
        subtitle={inspectSp?.name}
        size="md"
      >
        <form onSubmit={handleIncomingInspect} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Keputusan Inspeksi AMO *</label>
            <select
              value={inspectSpForm.amo_condition}
              onChange={(e) => setInspectSpForm({ ...inspectSpForm, amo_condition: e.target.value as PartAmoCondition })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold"
            >
              <option value="SERVICEABLE">LOLOS → Tag Hijau (SERVICEABLE / Siap Pasang)</option>
              <option value="UNSERVICEABLE">TOLAK → Tag Merah (UNSERVICEABLE / Retur)</option>
              <option value="QUARANTINE">Tahan di Karantina (QUARANTINE)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">No. Certificate of Conformance (CoC / Form 1) *</label>
            <input
              required={inspectSpForm.amo_condition === 'SERVICEABLE'}
              value={inspectSpForm.coc_number}
              onChange={(e) => setInspectSpForm({ ...inspectSpForm, coc_number: e.target.value })}
              placeholder="COC-AN-2026-0001"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">No. Batch / Lot</label>
              <input
                value={inspectSpForm.batch_lot_no}
                onChange={(e) => setInspectSpForm({ ...inspectSpForm, batch_lot_no: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Shelf-Life s/d</label>
              <input
                type="date"
                value={inspectSpForm.shelf_life_until}
                onChange={(e) => setInspectSpForm({ ...inspectSpForm, shelf_life_until: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan Incoming Inspection</label>
            <input
              value={inspectSpForm.notes}
              onChange={(e) => setInspectSpForm({ ...inspectSpForm, notes: e.target.value })}
              placeholder="Fisik mulus, segel pabrikan utuh, dokumen CoC terverifikasi."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setInspectSp(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700">
              {saving ? 'Menyimpan...' : 'Simpan Hasil Inspeksi QA'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        open={Boolean(stockModal)}
        onClose={() => setStockModal(null)}
        title={`Kelola Stok — ${stockModal?.part_code}`}
        subtitle={`${stockModal?.name} (Stok saat ini: ${stockModal?.stock_qty} ${stockModal?.unit})`}
        size="md"
      >
        <form onSubmit={handleStockAdjust} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Jenis Transaksi</label>
            <select value={stockForm.movement_type} onChange={(e) => setStockForm({ ...stockForm, movement_type: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
              <option value="IN">Stok Masuk (Pengadaan / Terima Gudang)</option>
              <option value="OUT">Stok Keluar Manual</option>
              <option value="ADJUST">Opname / Set Jumlah Stok Aktual</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Jumlah</label>
            <input required type="number" min="1" value={stockForm.quantity} onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Keterangan</label>
            <input value={stockForm.notes} onChange={(e) => setStockForm({ ...stockForm, notes: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStockModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-sky-600 px-5 py-2 text-xs font-bold text-white">Simpan</button>
          </div>
        </form>
      </Modal>

      {/* Stock Movement History Modal */}
      <Modal
        open={Boolean(historyModal)}
        onClose={() => setHistoryModal(null)}
        title={`Riwayat Mutasi Stok — ${historyModal?.part.part_code}`}
        subtitle={historyModal?.part.name}
      >
        <div className="space-y-2">
          {historyModal?.rows.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">Belum ada riwayat mutasi.</p>
          ) : (
            historyModal?.rows.map((mv) => (
              <div key={mv.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                <div>
                  <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${mv.movement_type === 'IN' ? 'bg-emerald-50 text-emerald-700' : mv.movement_type === 'OUT' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>
                    {mv.movement_type} ({mv.quantity})
                  </span>
                  <p className="mt-1 font-medium text-slate-800">{mv.notes || mv.reference_type}</p>
                  <p className="text-[11px] text-slate-400">Oleh: {mv.user_name || 'Sistem'}</p>
                </div>
                <span className="font-mono text-[11px] text-slate-500">{formatDateTime(mv.created_at)}</span>
              </div>
            ))
          )}
        </div>
      </Modal>

      <ImportExcelModal
        open={importOpen}
        entity="spare_parts"
        onClose={() => setImportOpen(false)}
        onImported={() => {
          setTab(isHqAdmin ? 'hq_stock' : 'inventory');
          loadActiveTab();
        }}
      />

      {/* Quick Request Part from Central Warehouse (HQ) Modal */}
      <Modal
        open={Boolean(reqPart)}
        onClose={() => setReqPart(null)}
        title="Ajukan Permintaan Stok dari Gudang Pusat"
        subtitle={reqPart ? `${reqPart.part_code} · ${reqPart.name} (Tersedia: ${reqPart.stock_qty} ${reqPart.unit})` : ''}
      >
        <form onSubmit={handleSubmitHqRequest} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jumlah Diminta *</label>
              <input
                type="number"
                min={1}
                max={reqPart?.stock_qty || 1}
                required
                value={reqForm.quantity}
                onChange={(e) => setReqForm({ ...reqForm, quantity: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jenis Pengajuan</label>
              <select
                value={reqForm.transfer_type}
                onChange={(e) => setReqForm({ ...reqForm, transfer_type: e.target.value as any })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="PINJAM_PAKAI">Pinjam-Pakai Darurat</option>
                <option value="MUTASI_PERMANEN">Distribusi / Mutasi Permanen</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Prioritas / Urgensi</label>
              <select
                value={reqForm.urgency}
                onChange={(e) => setReqForm({ ...reqForm, urgency: e.target.value as any })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="EMERGENCY">EMERGENCY (Alat Fault / NOTAM)</option>
                <option value="NORMAL">NORMAL (Pengisian Buffer Cabang)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Cabang Tujuan</label>
              <input
                disabled
                value={`${user?.branch_code || ''} — ${user?.branch_name || ''}`}
                className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Alasan / Referensi Alat / NOTAM</label>
              <textarea
                rows={2}
                value={reqForm.notes}
                onChange={(e) => setReqForm({ ...reqForm, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={() => setReqPart(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">
              Batal
            </button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700">
              <Send className="h-3.5 w-3.5" /> {saving ? 'Mengirim...' : 'Kirim Permintaan ke Pusat'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

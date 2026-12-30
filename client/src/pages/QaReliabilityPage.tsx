import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Plane,
  ClipboardList,
  Plus,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  ShieldCheck,
  Edit2,
  Trash2,
  ChevronDown,
  ChevronRight,
  Lock,
  Radio,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { FlightCalibration, NcrCapaItem } from '../types';
import { CategoryBadge } from '../components/Badges';
import { formatDate, formatDateTime } from '../lib/constants';
import { Modal } from '../components/Modal';
import { EquipmentPicker } from '../components/EquipmentPicker';

interface ReliabilityResponse {
  period_days: number;
  since_date: string;
  sla_target_pct: number;
  summary: {
    equipment_count: number;
    fleet_availability_pct: number;
    meets_sla: boolean;
    below_sla_equipment: number;
    total_downtime_minutes: number;
    total_failures: number;
    avg_mtbf_hours: number | null;
    avg_mttr_minutes: number;
    notam_count: number;
  };
  by_branch: {
    branch_code: string;
    branch_name: string;
    equipment_count: number;
    downtime_minutes: number;
    failure_count: number;
    availability_pct: number;
    meets_sla: boolean;
    mtbf_hours: number | null;
    mttr_minutes: number;
  }[];
  by_category: {
    category: any;
    equipment_count: number;
    downtime_minutes: number;
    failure_count: number;
    availability_pct: number;
    meets_sla: boolean;
    mtbf_hours: number | null;
    mttr_minutes: number;
  }[];
  per_equipment: {
    id: number;
    code: string;
    name: string;
    category: any;
    branch_code?: string;
    location: string;
    downtime_minutes: number;
    failure_count: number;
    notam_count: number;
    availability_pct: number;
    meets_sla: boolean;
    mtbf_hours: number | null;
    mttr_minutes: number;
  }[];
  notam_outages: {
    id: number;
    equipment_id: number;
    equipment_code: string;
    equipment_name: string;
    branch_code?: string;
    work_order_no: string;
    title: string;
    start_date: string;
    downtime_minutes: number;
    notam_number: string;
    condition_after: string;
  }[];
}

const FC_TYPE_LABEL: Record<string, string> = {
  FLIGHT_CHECK: 'Flight Check Berkala',
  GROUND_CHECK: 'Ground Check',
  COMMISSIONING_FC: 'Commissioning FC',
  SPECIAL_FC: 'Special Flight Check',
};

const NCR_SOURCE_LABEL: Record<string, string> = {
  INTERNAL_AUDIT: 'Audit Internal QA',
  DJPU_AUDIT: 'Audit Inspektur DJPU',
  OCCURRENCE: 'Gangguan / Occurrence',
  INSPECTION: 'Inspeksi Rutin',
  SMS_HAZARD: 'Hazard Report (SMS)',
};

export function QaReliabilityPage() {
  const { user, canEdit, isAdmin, isHq, activeBranchId } = useAuth();
  const canVerifyQa = Boolean(
    user && (['hq_admin', 'branch_admin', 'branch_lead'].includes(user.role) || Number(user.inspector_auth) === 1)
  );
  const showBranchBadge = isHq && activeBranchId === 'ALL';

  const [tab, setTab] = useState<'reliability' | 'flight' | 'ncr'>('reliability');
  const [days, setDays] = useState(90);
  const [rel, setRel] = useState<ReliabilityResponse | null>(null);
  const [fcList, setFcList] = useState<FlightCalibration[]>([]);
  const [fcSummary, setFcSummary] = useState({ total: 0, unrestricted: 0, restricted: 0, due_soon: 0, overdue: 0 });
  const [ncrList, setNcrList] = useState<NcrCapaItem[]>([]);
  const [ncrSummary, setNcrSummary] = useState({ total: 0, open: 0, in_progress: 0, verification: 0, closed: 0, major_active: 0, overdue: 0 });
  const [ncrStatusFilter, setNcrStatusFilter] = useState('ALL');
  const [expandedNcr, setExpandedNcr] = useState<number | null>(null);

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  // Flight Cal Modal
  const [fcModal, setFcModal] = useState(false);
  const [editingFc, setEditingFc] = useState<FlightCalibration | null>(null);
  const [fcForm, setFcForm] = useState({
    equipment_id: '',
    cal_type: 'FLIGHT_CHECK' as FlightCalibration['cal_type'],
    cal_date: new Date().toISOString().slice(0, 10),
    next_due_date: '',
    interval_days: '180',
    aircraft_reg: 'PK-CAC (King Air 350i)',
    inspector_agency: 'Balai Kalibrasi Fasilitas Penerbangan (BKFP)',
    report_number: '',
    result: 'UNRESTRICTED' as FlightCalibration['result'],
    key_parameters: '',
    notes: '',
  });

  // NCR Modal
  const [ncrModal, setNcrModal] = useState(false);
  const [editingNcr, setEditingNcr] = useState<NcrCapaItem | null>(null);
  const [ncrForm, setNcrForm] = useState({
    equipment_id: '',
    source: 'INTERNAL_AUDIT' as NcrCapaItem['source'],
    severity: 'MINOR' as NcrCapaItem['severity'],
    title: '',
    finding_description: '',
    regulatory_ref: 'CASR Part 171 / ICAO Annex 10',
    root_cause: '',
    corrective_action: '',
    preventive_action: '',
    pic_name: '',
    due_date: '',
    status: 'OPEN' as NcrCapaItem['status'],
  });

  // Close NCR Modal (QA Verification)
  const [closeTarget, setCloseTarget] = useState<NcrCapaItem | null>(null);
  const [closeNotes, setCloseNotes] = useState('');

  const loadReliability = () => {
    api.get<ReliabilityResponse>(`/amo/reliability?days=${days}`).then(setRel).catch(() => {});
  };

  const loadFlightCal = () => {
    api
      .get<{ items: FlightCalibration[]; summary: typeof fcSummary }>('/amo/flight-calibrations')
      .then((res) => {
        setFcList(res.items);
        setFcSummary(res.summary);
      })
      .catch(() => {});
  };

  const loadNcr = () => {
    const qs = ncrStatusFilter !== 'ALL' ? `?status=${ncrStatusFilter}` : '';
    api
      .get<{ items: NcrCapaItem[]; summary: typeof ncrSummary }>(`/amo/ncr${qs}`)
      .then((res) => {
        setNcrList(res.items);
        setNcrSummary(res.summary);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadReliability();
  }, [days]);

  useEffect(() => {
    loadFlightCal();
  }, []);

  useEffect(() => {
    loadNcr();
  }, [ncrStatusFilter]);

  const openCreateFc = () => {
    const next6m = new Date();
    next6m.setDate(next6m.getDate() + 180);
    setEditingFc(null);
    setFcForm({
      equipment_id: '',
      cal_type: 'FLIGHT_CHECK',
      cal_date: new Date().toISOString().slice(0, 10),
      next_due_date: next6m.toISOString().slice(0, 10),
      interval_days: '180',
      aircraft_reg: 'PK-CAC (King Air 350i)',
      inspector_agency: 'Balai Kalibrasi Fasilitas Penerbangan (BKFP)',
      report_number: '',
      result: 'UNRESTRICTED',
      key_parameters: '',
      notes: '',
    });
    setFcModal(true);
  };

  const handleSaveFc = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const payload = { ...fcForm, equipment_id: Number(fcForm.equipment_id), interval_days: Number(fcForm.interval_days) || 180 };
      if (editingFc) await api.put(`/amo/flight-calibrations/${editingFc.id}`, payload);
      else await api.post('/amo/flight-calibrations', payload);
      setFcModal(false);
      setMsg('Data Flight Calibration / Ground Check berhasil disimpan.');
      loadFlightCal();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const openCreateNcr = () => {
    const due14 = new Date();
    due14.setDate(due14.getDate() + 14);
    setEditingNcr(null);
    setNcrForm({
      equipment_id: '',
      source: 'INTERNAL_AUDIT',
      severity: 'MINOR',
      title: '',
      finding_description: '',
      regulatory_ref: 'CASR Part 171 / ICAO Annex 10',
      root_cause: '',
      corrective_action: '',
      preventive_action: '',
      pic_name: user?.full_name || '',
      due_date: due14.toISOString().slice(0, 10),
      status: 'OPEN',
    });
    setNcrModal(true);
  };

  const openEditNcr = (n: NcrCapaItem) => {
    setEditingNcr(n);
    setNcrForm({
      equipment_id: n.equipment_id ? String(n.equipment_id) : '',
      source: n.source,
      severity: n.severity,
      title: n.title,
      finding_description: n.finding_description,
      regulatory_ref: n.regulatory_ref || '',
      root_cause: n.root_cause || '',
      corrective_action: n.corrective_action || '',
      preventive_action: n.preventive_action || '',
      pic_name: n.pic_name || '',
      due_date: n.due_date || '',
      status: n.status === 'CLOSED' ? 'VERIFICATION' : n.status,
    });
    setNcrModal(true);
  };

  const handleSaveNcr = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const payload = { ...ncrForm, equipment_id: ncrForm.equipment_id ? Number(ncrForm.equipment_id) : null };
      if (editingNcr) await api.put(`/amo/ncr/${editingNcr.id}`, payload);
      else await api.post('/amo/ncr', payload);
      setNcrModal(false);
      setMsg(editingNcr ? `CAPA ${editingNcr.ncr_no} diperbarui.` : 'Temuan QA (NCR) baru berhasil diterbitkan.');
      loadNcr();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCloseNcr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closeTarget) return;
    setSaving(true);
    setErr('');
    try {
      const res = await api.post<{ message: string }>(`/amo/ncr/${closeTarget.id}/close`, {
        verification_notes: closeNotes,
      });
      setMsg(res.message);
      setCloseTarget(null);
      setCloseNotes('');
      loadNcr();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              QA, Kalibrasi Penerbangan &amp; Keandalan ICAO
            </h1>
            <span className="rounded-full bg-[#0B2545] px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
              ICAO Annex 10 &amp; Doc 8071
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Pemantauan Availability SLA (target ≥ 99,9%), MTBF/MTTR, NOTAM, Flight Calibration BKFP, dan tindak lanjut audit NCR/CAPA.
          </p>
        </div>
      </div>

      {msg && (
        <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="underline">Tutup</button>
        </div>
      )}
      {err && (
        <div className="flex items-center justify-between rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800 ring-1 ring-rose-200">
          <span>{err}</span>
          <button type="button" onClick={() => setErr('')} className="underline">Tutup</button>
        </div>
      )}

      {/* Main Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs">
        <button
          type="button"
          onClick={() => setTab('reliability')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'reliability' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Activity className="h-3.5 w-3.5" /> Keandalan ICAO (SLA / MTBF / MTTR)
        </button>
        <button
          type="button"
          onClick={() => setTab('flight')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'flight' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Plane className="h-3.5 w-3.5" /> Flight Calibration &amp; Ground Check ({fcSummary.total})
          {(fcSummary.overdue + fcSummary.due_soon) > 0 && (
            <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
              {fcSummary.overdue + fcSummary.due_soon}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab('ncr')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'ncr' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ClipboardList className="h-3.5 w-3.5" /> Temuan Audit NCR &amp; CAPA ({ncrSummary.total})
          {(ncrSummary.open + ncrSummary.in_progress + ncrSummary.verification) > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
              {ncrSummary.open + ncrSummary.in_progress + ncrSummary.verification}
            </span>
          )}
        </button>
      </div>

      {/* ==================== TAB 1: ICAO RELIABILITY (SLA, MTBF, MTTR, NOTAM) ==================== */}
      {tab === 'reliability' && rel && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600">
              Periode evaluasi: <strong>{formatDate(rel.since_date)}</strong> s/d hari ini ({rel.period_days} hari • Target SLA ICAO Annex 10: <strong>≥ {rel.sla_target_pct}%</strong>)
            </p>
            <div className="flex gap-1.5">
              {[30, 90, 180, 365].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                    days === d ? 'bg-[#0B2545] text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {d} Hari
                </button>
              ))}
            </div>
          </div>

          {/* Reliability KPI Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className={`rounded-xl border bg-white p-4 shadow-xs ${rel.summary.meets_sla ? 'border-emerald-200' : 'border-rose-300'}`}>
              <span className="text-[10px] font-bold uppercase text-slate-500">Availability Armada</span>
              <p className={`mt-1 font-mono text-2xl font-extrabold ${rel.summary.meets_sla ? 'text-emerald-700' : 'text-rose-700'}`}>
                {rel.summary.fleet_availability_pct.toFixed(3)}%
              </p>
              <p className="text-[11px] text-slate-500">
                {rel.summary.meets_sla ? 'Memenuhi SLA ≥ 99,9%' : `${rel.summary.below_sla_equipment} alat di bawah SLA`}
              </p>
            </div>

            <div className="rounded-xl border border-sky-200 bg-white p-4 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-slate-500">Rata-rata MTBF</span>
              <p className="mt-1 font-mono text-2xl font-extrabold text-[#0B2545]">
                {rel.summary.avg_mtbf_hours !== null ? `${rel.summary.avg_mtbf_hours.toLocaleString('id-ID')} jam` : 'Zero Failure'}
              </p>
              <p className="text-[11px] text-slate-500">Mean Time Between Failures</p>
            </div>

            <div className="rounded-xl border border-indigo-200 bg-white p-4 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-slate-500">Rata-rata MTTR</span>
              <p className="mt-1 font-mono text-2xl font-extrabold text-indigo-700">
                {rel.summary.avg_mttr_minutes} mnt
              </p>
              <p className="text-[11px] text-slate-500">Mean Time To Repair</p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-white p-4 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-slate-500">Total Downtime &amp; NOTAM</span>
              <p className="mt-1 font-mono text-2xl font-extrabold text-amber-800">
                {rel.summary.total_downtime_minutes} mnt
              </p>
              <p className="text-[11px] text-slate-500">
                {rel.summary.total_failures} gangguan • {rel.summary.notam_count} NOTAM terkait
              </p>
            </div>
          </div>

          {/* Per-Branch & Per-Category Reliability Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs">
              <h3 className="mb-3 text-sm font-bold text-slate-900">Pencapaian SLA per Cabang / Lokasi</h3>
              <div className="space-y-2.5">
                {rel.by_branch.map((b) => (
                  <div key={b.branch_code} className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                          {b.branch_code}
                        </span>{' '}
                        <strong className="text-slate-800">{b.branch_name}</strong>
                        <span className="ml-1.5 text-[10px] text-slate-500">({b.equipment_count} alat)</span>
                      </div>
                      <span className={`font-mono text-xs font-extrabold ${b.meets_sla ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {b.availability_pct.toFixed(3)}%
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-3 font-mono text-[10px] text-slate-500">
                      <span>Downtime: {b.downtime_minutes} mnt</span>
                      <span>Gangguan: {b.failure_count}x</span>
                      <span>MTTR: {b.mttr_minutes} mnt</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs">
              <h3 className="mb-3 text-sm font-bold text-slate-900">Keandalan per Kategori CNS-ATM</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                      <th className="py-2">Kategori</th>
                      <th className="py-2 text-center">Alat</th>
                      <th className="py-2 text-right">Availability</th>
                      <th className="py-2 text-right">MTBF</th>
                      <th className="py-2 text-right">MTTR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {rel.by_category.map((c) => (
                      <tr key={c.category}>
                        <td className="py-2"><CategoryBadge category={c.category} /></td>
                        <td className="py-2 text-center text-slate-600">{c.equipment_count}</td>
                        <td className={`py-2 text-right font-extrabold ${c.meets_sla ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {c.availability_pct.toFixed(3)}%
                        </td>
                        <td className="py-2 text-right text-slate-700">{c.mtbf_hours ? `${c.mtbf_hours}j` : '∞'}</td>
                        <td className="py-2 text-right text-slate-700">{c.mttr_minutes}m</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* NOTAM & Outage Log */}
          {rel.notam_outages.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-white p-4 shadow-xs">
              <h3 className="mb-2.5 flex items-center gap-2 text-sm font-bold text-slate-900">
                <Radio className="h-4 w-4 text-rose-600" />
                Catatan Outage &amp; NOTAM Penerbangan ({rel.notam_outages.length})
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {rel.notam_outages.map((n) => (
                  <div key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {n.notam_number && (
                          <span className="rounded bg-rose-100 px-2 py-0.5 font-mono text-[10px] font-extrabold text-rose-800 ring-1 ring-rose-300">
                            NOTAM: {n.notam_number}
                          </span>
                        )}
                        <Link to={`/equipment/${n.equipment_id}`} className="font-mono font-bold text-[#0B2545] hover:underline">
                          {n.equipment_code}
                        </Link>
                        <span className="font-semibold text-slate-800">{n.title}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {n.branch_code ? `[${n.branch_code}] ` : ''}{n.work_order_no} • {formatDateTime(n.start_date)}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-rose-700">
                      Downtime: {n.downtime_minutes} menit
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Per-Equipment Reliability Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Peringkat Keandalan per Peralatan (Diurutkan dari Availability Terendah)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                    <th className="px-4 py-2">Peralatan</th>
                    <th className="px-4 py-2 text-right">Availability (%)</th>
                    <th className="px-4 py-2 text-center">SLA 99,9%</th>
                    <th className="px-4 py-2 text-right">Downtime</th>
                    <th className="px-4 py-2 text-center">Gangguan</th>
                    <th className="px-4 py-2 text-right">MTBF (Jam)</th>
                    <th className="px-4 py-2 text-right">MTTR (Mnt)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rel.per_equipment.slice(0, 30).map((e) => (
                    <tr key={e.id} className={!e.meets_sla ? 'bg-rose-50/40' : 'hover:bg-slate-50/60'}>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-1.5">
                          {showBranchBadge && e.branch_code && (
                            <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[9px] font-bold text-sky-300">
                              {e.branch_code}
                            </span>
                          )}
                          <CategoryBadge category={e.category} />
                          <Link to={`/equipment/${e.id}`} className="font-mono font-bold text-[#0B2545] hover:underline">
                            {e.code}
                          </Link>
                        </div>
                        <p className="text-[10px] text-slate-500">{e.name}</p>
                      </td>
                      <td className={`px-4 py-2 text-right font-mono font-extrabold ${e.meets_sla ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {e.availability_pct.toFixed(3)}%
                      </td>
                      <td className="px-4 py-2 text-center">
                        {e.meets_sla ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">PASS</span>
                        ) : (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold text-rose-700">BELOW SLA</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-slate-700">{e.downtime_minutes} mnt</td>
                      <td className="px-4 py-2 text-center font-mono text-slate-700">{e.failure_count}</td>
                      <td className="px-4 py-2 text-right font-mono text-slate-700">{e.mtbf_hours !== null ? `${e.mtbf_hours} j` : 'Zero Fail'}</td>
                      <td className="px-4 py-2 text-right font-mono text-slate-700">{e.mttr_minutes} m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: FLIGHT CALIBRATION & GROUND CHECK ==================== */}
      {tab === 'flight' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5">
                <span className="text-[10px] font-bold uppercase text-slate-500">Unrestricted</span>
                <p className="font-mono text-xl font-extrabold text-emerald-700">{fcSummary.unrestricted}</p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-white px-3.5 py-2.5">
                <span className="text-[10px] font-bold uppercase text-slate-500">Restricted / U/S</span>
                <p className="font-mono text-xl font-extrabold text-amber-700">{fcSummary.restricted}</p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-white px-3.5 py-2.5">
                <span className="text-[10px] font-bold uppercase text-slate-500">H-30 Jatuh Tempo</span>
                <p className="font-mono text-xl font-extrabold text-sky-700">{fcSummary.due_soon}</p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-white px-3.5 py-2.5">
                <span className="text-[10px] font-bold uppercase text-slate-500">Overdue</span>
                <p className="font-mono text-xl font-extrabold text-rose-700">{fcSummary.overdue}</p>
              </div>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={openCreateFc}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#134074]"
              >
                <Plus className="h-4 w-4" /> Catat Flight / Ground Check
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <th className="px-4 py-2.5">Peralatan Navigasi / Radar</th>
                    <th className="px-4 py-2.5">Jenis &amp; Laporan BKFP</th>
                    <th className="px-4 py-2.5">Hasil ICAO Doc 8071</th>
                    <th className="px-4 py-2.5">Jadwal Berikutnya</th>
                    <th className="px-4 py-2.5">Parameter Utama</th>
                    {isAdmin && <th className="px-4 py-2.5 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {fcList.map((fc) => (
                    <tr key={fc.id} className={fc.due_status === 'OVERDUE' ? 'bg-rose-50/40' : 'hover:bg-slate-50/70'}>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {showBranchBadge && fc.branch_code && (
                            <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                              {fc.branch_code}
                            </span>
                          )}
                          {fc.equipment_category && <CategoryBadge category={fc.equipment_category} />}
                          <Link to={`/equipment/${fc.equipment_id}`} className="font-mono font-bold text-[#0B2545] hover:underline">
                            {fc.equipment_code}
                          </Link>
                        </div>
                        <p className="mt-0.5 font-semibold text-slate-800">{fc.equipment_name}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-800">{FC_TYPE_LABEL[fc.cal_type] || fc.cal_type}</p>
                        <p className="font-mono text-[10px] text-sky-700">{fc.report_number || '—'}</p>
                        <p className="text-[10px] text-slate-500">
                          {fc.aircraft_reg || '—'} • {formatDate(fc.cal_date)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                            fc.result === 'UNRESTRICTED'
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : fc.result === 'RESTRICTED'
                                ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-300'
                                : 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
                          }`}
                        >
                          {fc.result}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-slate-800">{formatDate(fc.next_due_date)}</p>
                        {fc.due_status === 'OVERDUE' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-rose-700">
                            <XCircle className="h-3 w-3" /> OVERDUE {Math.abs(fc.days_remaining || 0)} hari
                          </span>
                        )}
                        {fc.due_status === 'DUE_SOON' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700">
                            <Clock className="h-3 w-3" /> H-{fc.days_remaining} hari
                          </span>
                        )}
                        {fc.due_status === 'ON_TRACK' && (
                          <span className="text-[10px] font-semibold text-emerald-700">On Track ({fc.days_remaining} hr)</span>
                        )}
                      </td>
                      <td className="max-w-[260px] px-4 py-3">
                        <p className="font-mono text-[10px] text-slate-700">{fc.key_parameters || '—'}</p>
                        {fc.notes && <p className="mt-0.5 text-[10px] text-slate-500">{fc.notes}</p>}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!confirm('Hapus catatan Flight Calibration ini?')) return;
                              await api.delete(`/amo/flight-calibrations/${fc.id}`);
                              loadFlightCal();
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: NCR & CAPA (QUALITY ASSURANCE) ==================== */}
      {tab === 'ncr' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'ALL', label: 'Semua NCR', count: ncrSummary.total },
                { key: 'OPEN', label: 'Open', count: ncrSummary.open },
                { key: 'IN_PROGRESS', label: 'Dalam Tindak Lanjut', count: ncrSummary.in_progress },
                { key: 'VERIFICATION', label: 'Verifikasi QA', count: ncrSummary.verification },
                { key: 'CLOSED', label: 'Closed 🔒', count: ncrSummary.closed },
              ].map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setNcrStatusFilter(p.key)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    ncrStatusFilter === p.key
                      ? 'bg-[#0B2545] text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span>{p.label}</span>
                  <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${ncrStatusFilter === p.key ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
                    {p.count}
                  </span>
                </button>
              ))}
            </div>
            {(canEdit || canVerifyQa) && (
              <button
                type="button"
                onClick={openCreateNcr}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
              >
                <Plus className="h-4 w-4" /> Buat Temuan NCR / CAPA
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <th className="w-7 px-2 py-2.5"></th>
                    <th className="px-3 py-2.5">No. NCR &amp; Sumber</th>
                    <th className="px-3 py-2.5">Tingkat</th>
                    <th className="px-3 py-2.5">Judul Temuan &amp; Referensi Regulasi</th>
                    <th className="px-3 py-2.5">PIC &amp; Batas Waktu</th>
                    <th className="px-3 py-2.5">Status QA</th>
                    <th className="px-3 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ncrList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">Belum ada temuan NCR sesuai filter.</td>
                    </tr>
                  ) : (
                    ncrList.map((n) => {
                      const isOpen = expandedNcr === n.id;
                      return (
                        <React.Fragment key={n.id}>
                          <tr
                            onClick={() => setExpandedNcr(isOpen ? null : n.id)}
                            className={`cursor-pointer transition ${n.is_overdue ? 'bg-rose-50/40' : isOpen ? 'bg-sky-50/60' : 'hover:bg-slate-50/70'}`}
                          >
                            <td className="px-2 py-2.5 text-slate-400">
                              {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              <div className="flex items-center gap-1.5">
                                {showBranchBadge && n.branch_code && (
                                  <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[9px] font-bold text-sky-300">
                                    {n.branch_code}
                                  </span>
                                )}
                                <span className="font-mono font-extrabold text-[#0B2545]">{n.ncr_no}</span>
                              </div>
                              <p className="text-[10px] text-slate-500">{NCR_SOURCE_LABEL[n.source] || n.source}</p>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              <span
                                className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                                  n.severity === 'MAJOR'
                                    ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
                                    : n.severity === 'MINOR'
                                      ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
                                      : 'bg-sky-50 text-sky-700 ring-1 ring-sky-200'
                                }`}
                              >
                                {n.severity}
                              </span>
                            </td>
                            <td className="max-w-[300px] px-3 py-2.5">
                              <p className="font-bold text-slate-900">{n.title}</p>
                              <p className="truncate font-mono text-[10px] text-slate-500">
                                {n.regulatory_ref || '—'}{n.equipment_code ? ` • Alat: ${n.equipment_code}` : ''}
                              </p>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              <p className="font-semibold text-slate-800">{n.pic_name || '—'}</p>
                              <p className={`font-mono text-[10px] ${n.is_overdue ? 'font-extrabold text-rose-700' : 'text-slate-500'}`}>
                                Due: {formatDate(n.due_date)}{n.is_overdue ? ' (OVERDUE!)' : ''}
                              </p>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                                  n.status === 'CLOSED'
                                    ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300'
                                    : n.status === 'VERIFICATION'
                                      ? 'bg-indigo-100 text-indigo-800 ring-1 ring-indigo-200'
                                      : n.status === 'IN_PROGRESS'
                                        ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                                        : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                                }`}
                              >
                                {n.status === 'CLOSED' && <Lock className="h-2.5 w-2.5" />}
                                {n.status}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                              {n.status !== 'CLOSED' ? (
                                <div className="inline-flex items-center gap-1">
                                  {(canEdit || canVerifyQa) && (
                                    <button
                                      type="button"
                                      onClick={() => openEditNcr(n)}
                                      className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                                      title="Perbarui CAPA"
                                    >
                                      <Edit2 className="h-3 w-3" />
                                    </button>
                                  )}
                                  {canVerifyQa && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCloseTarget(n);
                                        setCloseNotes(n.verification_notes || '');
                                      }}
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                                    >
                                      <ShieldCheck className="h-3 w-3" /> Tutup QA
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[10px] font-semibold text-emerald-700">Terkunci QA</span>
                              )}
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="bg-slate-50/80">
                              <td colSpan={7} className="px-6 py-3.5 text-xs">
                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                  <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200 md:col-span-2">
                                    <p className="text-[10px] font-bold uppercase text-slate-400">Deskripsi Temuan (Non-Conformance)</p>
                                    <p className="mt-0.5 text-slate-800">{n.finding_description}</p>
                                  </div>
                                  <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                                    <p className="text-[10px] font-bold uppercase text-amber-700">Analisis Akar Masalah (Root Cause)</p>
                                    <p className="mt-0.5 text-slate-700">{n.root_cause || 'Belum diisi.'}</p>
                                  </div>
                                  <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                                    <p className="text-[10px] font-bold uppercase text-sky-700">Tindakan Korektif (Corrective Action)</p>
                                    <p className="mt-0.5 text-slate-700">{n.corrective_action || 'Belum diisi.'}</p>
                                  </div>
                                  <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200 md:col-span-2">
                                    <p className="text-[10px] font-bold uppercase text-indigo-700">Tindakan Preventif (Preventive Action)</p>
                                    <p className="mt-0.5 text-slate-700">{n.preventive_action || 'Belum diisi.'}</p>
                                  </div>
                                  {n.verification_notes && (
                                    <div className="rounded-lg bg-emerald-50 p-3 text-emerald-900 ring-1 ring-emerald-200 md:col-span-2">
                                      <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase">
                                        <CheckCircle2 className="h-3.5 w-3.5" /> Verifikasi QA {n.closed_by ? `oleh ${n.closed_by} (${formatDateTime(n.closed_at)})` : ''}
                                      </p>
                                      <p className="mt-0.5">{n.verification_notes}</p>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create/Edit Flight Calibration */}
      <Modal
        open={fcModal}
        onClose={() => setFcModal(false)}
        title="Catat Hasil Flight Calibration / Ground Check"
        subtitle="Standar pengujian alat bantu navigasi & radar sesuai ICAO Doc 8071."
        size="lg"
      >
        <form onSubmit={handleSaveFc} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Peralatan Navigasi / Surveillance *</label>
              <EquipmentPicker required value={fcForm.equipment_id} onChange={(v) => setFcForm({ ...fcForm, equipment_id: v })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jenis Kalibrasi *</label>
              <select value={fcForm.cal_type} onChange={(e) => setFcForm({ ...fcForm, cal_type: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <option value="FLIGHT_CHECK">Flight Check Berkala (ICAO Doc 8071)</option>
                <option value="GROUND_CHECK">Ground Check</option>
                <option value="COMMISSIONING_FC">Commissioning Flight Check</option>
                <option value="SPECIAL_FC">Special Flight Check</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Hasil Kategori ICAO *</label>
              <select value={fcForm.result} onChange={(e) => setFcForm({ ...fcForm, result: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold">
                <option value="UNRESTRICTED">UNRESTRICTED (Lulus Penuh)</option>
                <option value="RESTRICTED">RESTRICTED (Terbatas / Observasi)</option>
                <option value="UNUSABLE">UNUSABLE (Tidak Laik Operasi)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Pelaksanaan *</label>
              <input required type="date" value={fcForm.cal_date} onChange={(e) => setFcForm({ ...fcForm, cal_date: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jatuh Tempo Berikutnya *</label>
              <input required type="date" value={fcForm.next_due_date} onChange={(e) => setFcForm({ ...fcForm, next_due_date: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">No. Laporan / Sertifikat BKFP</label>
              <input value={fcForm.report_number} onChange={(e) => setFcForm({ ...fcForm, report_number: e.target.value })} placeholder="FC-BKFP-2026-WIII-015" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Registrasi Pesawat Kalibrasi</label>
              <input value={fcForm.aircraft_reg} onChange={(e) => setFcForm({ ...fcForm, aircraft_reg: e.target.value })} placeholder="PK-CAC (King Air 350i)" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Parameter Kunci (LOC/GP/Bearing/Coverage)</label>
              <input value={fcForm.key_parameters} onChange={(e) => setFcForm({ ...fcForm, key_parameters: e.target.value })} placeholder="LOC Align: 0.002 DDM | GP Angle: 3.00 deg | CAT I PASS" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan / Rekomendasi Inspektur</label>
              <input value={fcForm.notes} onChange={(e) => setFcForm({ ...fcForm, notes: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={() => setFcModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">Simpan Kalibrasi</button>
          </div>
        </form>
      </Modal>

      {/* Modal: Create/Edit NCR & CAPA */}
      <Modal
        open={ncrModal}
        onClose={() => setNcrModal(false)}
        title={editingNcr ? `Perbarui CAPA: ${editingNcr.ncr_no}` : 'Terbitkan Temuan Audit (NCR & CAPA)'}
        subtitle="Catat ketidaksesuaian standar CASR/ICAO beserta tindakan korektif dan preventifnya."
        size="xl"
      >
        <form onSubmit={handleSaveNcr} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Sumber Temuan</label>
              <select value={ncrForm.source} onChange={(e) => setNcrForm({ ...ncrForm, source: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                {Object.entries(NCR_SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tingkat Keparahan *</label>
              <select value={ncrForm.severity} onChange={(e) => setNcrForm({ ...ncrForm, severity: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold">
                <option value="MAJOR">MAJOR (Kritis / Keselamatan)</option>
                <option value="MINOR">MINOR (Prosedural / Deviasi)</option>
                <option value="OBSERVATION">OBSERVATION (Saran Peningkatan)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status Tindak Lanjut</label>
              <select value={ncrForm.status} onChange={(e) => setNcrForm({ ...ncrForm, status: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <option value="OPEN">OPEN</option>
                <option value="IN_PROGRESS">IN_PROGRESS</option>
                <option value="VERIFICATION">VERIFICATION (Siap Dicek QA)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Judul Temuan *</label>
              <input required value={ncrForm.title} onChange={(e) => setNcrForm({ ...ncrForm, title: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Referensi Regulasi</label>
              <input value={ncrForm.regulatory_ref} onChange={(e) => setNcrForm({ ...ncrForm, regulatory_ref: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Deskripsi Ketidaksesuaian (Finding) *</label>
              <textarea required rows={2} value={ncrForm.finding_description} onChange={(e) => setNcrForm({ ...ncrForm, finding_description: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Analisis Akar Masalah (Root Cause)</label>
              <input value={ncrForm.root_cause} onChange={(e) => setNcrForm({ ...ncrForm, root_cause: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tindakan Korektif (Corrective Action)</label>
              <textarea rows={2} value={ncrForm.corrective_action} onChange={(e) => setNcrForm({ ...ncrForm, corrective_action: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tindakan Preventif (Preventive Action)</label>
              <textarea rows={2} value={ncrForm.preventive_action} onChange={(e) => setNcrForm({ ...ncrForm, preventive_action: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">PIC Penanggung Jawab</label>
              <input value={ncrForm.pic_name} onChange={(e) => setNcrForm({ ...ncrForm, pic_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Target Penyelesaian (Due Date)</label>
              <input type="date" value={ncrForm.due_date} onChange={(e) => setNcrForm({ ...ncrForm, due_date: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Terkait Peralatan (Opsional)</label>
              <EquipmentPicker value={ncrForm.equipment_id} onChange={(v) => setNcrForm({ ...ncrForm, equipment_id: v })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={() => setNcrModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">Simpan NCR / CAPA</button>
          </div>
        </form>
      </Modal>

      {/* Modal: QA Verification & Close NCR */}
      <Modal
        open={Boolean(closeTarget)}
        onClose={() => setCloseTarget(null)}
        title={`Verifikasi & Tutup Temuan QA: ${closeTarget?.ncr_no || ''}`}
        subtitle={closeTarget?.title}
        size="md"
      >
        <form onSubmit={handleCloseNcr} className="space-y-3">
          <div className="rounded-xl bg-amber-50 p-3 text-[11px] text-amber-900 ring-1 ring-amber-200">
            <AlertTriangle className="mb-1 inline h-3.5 w-3.5 text-amber-600" /> Setelah dinyatakan <strong>CLOSED</strong>, temuan ini terkunci permanen untuk bukti audit DJPU/ISO 9001.
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan Verifikasi Efektivitas CAPA *</label>
            <textarea
              required
              rows={3}
              value={closeNotes}
              onChange={(e) => setCloseNotes(e.target.value)}
              placeholder="Contoh: Bukti perbaikan & sertifikat kalibrasi baru telah diverifikasi efektif."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCloseTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700">
              {saving ? 'Memverifikasi...' : 'Verifikasi & Tutup (CLOSED)'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

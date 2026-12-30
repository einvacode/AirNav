import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Truck,
  ArrowLeftRight,
  Timer,
  Plus,
  CheckCircle2,
  Fuel,
  AlertTriangle,
  PackageCheck,
  Send,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Branch, HourMeterEquipment, HourMeterLog, PartTransfer, RmaRepair, SparePart } from '../types';
import { formatCurrency, formatDate, formatDateTime } from '../lib/constants';
import { Modal } from '../components/Modal';
import { EquipmentPicker } from '../components/EquipmentPicker';

const RMA_STATUS_LABEL: Record<string, string> = {
  SENT: 'Dikirim ke Workshop/Vendor',
  RECEIVED_AT_VENDOR: 'Diterima Workshop/Vendor',
  IN_REPAIR: 'Sedang Diperbaiki',
  RETURNED: 'Kembali ke Cabang (Cek QA)',
  COMPLETED_SERVICEABLE: 'Selesai — Serviceable',
  BER_SCRAP: 'BER / Afkir (Scrap)',
};

export function LogisticsOpsPage() {
  const { user, canEdit, isHq, isBranchAdmin, branches, activeBranchId } = useAuth();
  const canApproveTransfer = isHq || isBranchAdmin || user?.role === 'branch_lead';
  const showBranchBadge = isHq && activeBranchId === 'ALL';

  const [tab, setTab] = useState<'rma' | 'transfers' | 'hourmeter'>('rma');
  const [rmaList, setRmaList] = useState<RmaRepair[]>([]);
  const [rmaSummary, setRmaSummary] = useState({ total: 0, in_transit_or_repair: 0, returned: 0, completed: 0, total_cost: 0 });
  const [transfers, setTransfers] = useState<PartTransfer[]>([]);
  const [trfSummary, setTrfSummary] = useState({ total: 0, requested: 0, in_transit: 0, active_loans: 0 });
  const [hmEquipment, setHmEquipment] = useState<HourMeterEquipment[]>([]);
  const [hmLogs, setHmLogs] = useState<HourMeterLog[]>([]);
  const [hmSummary, setHmSummary] = useState({ tracked_count: 0, due_or_overdue: 0, total_fuel_liters: 0 });

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  // Modals
  const [rmaModal, setRmaModal] = useState(false);
  const [rmaForm, setRmaForm] = useState({
    equipment_id: '',
    part_name: '',
    part_number: '',
    serial_number: '',
    destination_type: 'WORKSHOP_YIA' as RmaRepair['destination_type'],
    destination_name: 'Fasilitas Maintenance AirNav YIA (Workshop Pusat)',
    shipment_no: '',
    sent_date: new Date().toISOString().slice(0, 10),
    estimated_return_date: '',
    repair_cost: '0',
    notes: '',
  });

  const [trfModal, setTrfModal] = useState(false);
  const [dirBranches, setDirBranches] = useState<Branch[]>([]);
  const [spareParts, setSpareParts] = useState<SparePart[]>([]);
  const [hqSpareParts, setHqSpareParts] = useState<SparePart[]>([]);
  const [trfForm, setTrfForm] = useState({
    from_branch_id: '',
    to_branch_id: '',
    spare_part_id: '',
    part_name: '',
    part_number: '',
    quantity: '1',
    unit: 'Unit',
    transfer_type: 'PINJAM_PAKAI' as PartTransfer['transfer_type'],
    urgency: 'EMERGENCY' as PartTransfer['urgency'],
    notes: '',
  });

  const [hmModal, setHmModal] = useState(false);
  const [hmForm, setHmForm] = useState({
    equipment_id: '',
    recorded_at: new Date().toISOString().slice(0, 16),
    running_hours: '',
    service_interval_hours: '250',
    fuel_level_pct: '',
    fuel_added_liters: '0',
    service_completed: false,
    notes: '',
  });

  const loadRma = () => {
    api.get<{ items: RmaRepair[]; summary: typeof rmaSummary }>('/logistics/rma').then((r) => {
      setRmaList(r.items);
      setRmaSummary(r.summary);
    }).catch(() => {});
  };

  const loadTransfers = () => {
    api.get<{ items: PartTransfer[]; summary: typeof trfSummary }>('/logistics/transfers').then((r) => {
      setTransfers(r.items);
      setTrfSummary(r.summary);
    }).catch(() => {});
  };

  const loadHourMeters = () => {
    api.get<{ equipment: HourMeterEquipment[]; logs: HourMeterLog[]; summary: typeof hmSummary }>('/logistics/hour-meters').then((r) => {
      setHmEquipment(r.equipment);
      setHmLogs(r.logs);
      setHmSummary(r.summary);
    }).catch(() => {});
  };

  useEffect(() => {
    loadRma();
    loadTransfers();
    loadHourMeters();
  }, []);

  useEffect(() => {
    api.get<Branch[]>('/branches/directory').then(setDirBranches).catch(() => {});
  }, []);

  useEffect(() => {
    if (trfModal) {
      api.get<SparePart[]>('/parts').then(setSpareParts).catch(() => {});
      api
        .get<{ items: SparePart[] }>('/parts/hq-stock')
        .then((r) => setHqSpareParts(r.items || []))
        .catch(() => {});
      if (!isHq && user?.branch_id && !trfForm.to_branch_id) {
        const central = dirBranches.find((b) => Number(b.is_central_warehouse) === 1 || b.code === 'HQ');
        setTrfForm((f) => ({
          ...f,
          from_branch_id: f.from_branch_id || (central ? String(central.id) : ''),
          to_branch_id: String(user.branch_id),
        }));
      }
    }
  }, [trfModal]);

  const handleSaveRma = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      await api.post('/logistics/rma', {
        ...rmaForm,
        equipment_id: rmaForm.equipment_id ? Number(rmaForm.equipment_id) : null,
        repair_cost: Number(rmaForm.repair_cost) || 0,
      });
      setRmaModal(false);
      setMsg('Pengiriman modul repair (RMA) berhasil dicatat.');
      loadRma();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateRmaStatus = async (r: RmaRepair, nextStatus: RmaRepair['status']) => {
    try {
      await api.put(`/logistics/rma/${r.id}`, { status: nextStatus });
      setMsg(`Status ${r.rma_no} diperbarui menjadi ${RMA_STATUS_LABEL[nextStatus]}.`);
      loadRma();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      await api.post('/logistics/transfers', {
        ...trfForm,
        from_branch_id: Number(trfForm.from_branch_id),
        to_branch_id: Number(trfForm.to_branch_id),
        spare_part_id: trfForm.spare_part_id ? Number(trfForm.spare_part_id) : null,
        quantity: Number(trfForm.quantity) || 1,
      });
      setTrfModal(false);
      setMsg('Pengajuan mutasi / pinjam-pakai spare part antar cabang dicatat.');
      loadTransfers();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveHm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      await api.post('/logistics/hour-meters', {
        ...hmForm,
        equipment_id: Number(hmForm.equipment_id),
        running_hours: Number(hmForm.running_hours),
        service_interval_hours: Number(hmForm.service_interval_hours) || 250,
        fuel_level_pct: hmForm.fuel_level_pct === '' ? null : Number(hmForm.fuel_level_pct),
        fuel_added_liters: Number(hmForm.fuel_added_liters) || 0,
      });
      setHmModal(false);
      setMsg('Pembacaan Hour Meter & BBM berhasil dicatat.');
      loadHourMeters();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            RMA Repair Modul, Mutasi Antar Cabang &amp; Hour Meter
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Pelacakan modul rusak di Workshop YIA/OEM, pinjam-pakai spare part lintas cabang, dan pemeliharaan berbasis jam operasi (Genset/AC/Radar).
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

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs">
        <button
          type="button"
          onClick={() => setTab('rma')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'rma' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Truck className="h-3.5 w-3.5" /> Pelacakan Repair Modul / RMA ({rmaSummary.in_transit_or_repair} Proses)
        </button>
        <button
          type="button"
          onClick={() => setTab('transfers')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'transfers' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" /> Mutasi &amp; Pinjam-Pakai Antar Cabang ({trfSummary.total})
        </button>
        <button
          type="button"
          onClick={() => setTab('hourmeter')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'hourmeter' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Timer className="h-3.5 w-3.5" /> Hour Meter &amp; BBM Genset
          {hmSummary.due_or_overdue > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
              {hmSummary.due_or_overdue}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: RMA REPAIR TRACKING */}
      {tab === 'rma' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-3 text-xs">
              <span className="rounded-xl border border-slate-200 bg-white px-3 py-1.5">
                Sedang di Workshop/Vendor: <strong className="font-mono text-amber-700">{rmaSummary.in_transit_or_repair}</strong>
              </span>
              <span className="rounded-xl border border-slate-200 bg-white px-3 py-1.5">
                Estimasi Total Biaya Repair: <strong className="font-mono text-[#0B2545]">{formatCurrency(rmaSummary.total_cost)}</strong>
              </span>
            </div>
            {canEdit && (
              <button type="button" onClick={() => setRmaModal(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]">
                <Plus className="h-4 w-4" /> Kirim Modul Repair (RMA)
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <th className="px-4 py-2.5">No. RMA &amp; Modul</th>
                    <th className="px-4 py-2.5">Tujuan Workshop / Vendor</th>
                    <th className="px-4 py-2.5">Tgl Kirim / Est. Kembali</th>
                    <th className="px-4 py-2.5">Status Repair</th>
                    <th className="px-4 py-2.5 text-right">Update Tahap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rmaList.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {showBranchBadge && r.branch_code && (
                            <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[9px] font-bold text-sky-300">{r.branch_code}</span>
                          )}
                          <span className="font-mono font-extrabold text-[#0B2545]">{r.rma_no}</span>
                        </div>
                        <p className="mt-0.5 font-bold text-slate-900">{r.part_name}</p>
                        <p className="font-mono text-[10px] text-slate-500">
                          P/N: {r.part_number || '-'} • S/N: {r.serial_number || '-'}
                          {r.equipment_code ? ` • Alat: ${r.equipment_code}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-800">{r.destination_name}</p>
                        <p className="font-mono text-[10px] text-slate-500">Resi/SJ: {r.shipment_no || '—'}</p>
                        {r.repair_cost > 0 && <p className="font-mono text-[10px] font-bold text-sky-800">{formatCurrency(r.repair_cost)}</p>}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        <p>Kirim: {formatDate(r.sent_date)}</p>
                        <p className="text-slate-500">Est: {formatDate(r.estimated_return_date)}</p>
                        {r.returned_date && <p className="font-bold text-emerald-700">Kembali: {formatDate(r.returned_date)}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            r.status === 'COMPLETED_SERVICEABLE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : r.status === 'BER_SCRAP'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'
                          }`}
                        >
                          {RMA_STATUS_LABEL[r.status] || r.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {canEdit && !['COMPLETED_SERVICEABLE', 'BER_SCRAP'].includes(r.status) && (
                          <select
                            value={r.status}
                            onChange={(e) => handleUpdateRmaStatus(r, e.target.value as any)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-[#0B2545]"
                          >
                            {Object.entries(RMA_STATUS_LABEL).map(([k, v]) => (
                              <option key={k} value={k}>{v}</option>
                            ))}
                          </select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INTER-BRANCH SPARE PART TRANSFERS & LOANS */}
      {tab === 'transfers' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setTrfForm((f) => ({
                    ...f,
                    from_branch_id: branches[0] ? String(branches[0].id) : '',
                    to_branch_id: user?.branch_id ? String(user.branch_id) : (branches[1] ? String(branches[1].id) : ''),
                  }));
                  setTrfModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]"
              >
                <Plus className="h-4 w-4" /> Ajukan Mutasi / Pinjam-Pakai
              </button>
            )}
          </div>

          <div className="space-y-3">
            {transfers.map((t) => (
              <div key={t.id} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-extrabold text-[#0B2545]">{t.transfer_no}</span>
                      <span className={`rounded px-2 py-0.5 text-[10px] font-extrabold ${t.urgency === 'EMERGENCY' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>
                        {t.urgency}
                      </span>
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        {t.transfer_type === 'PINJAM_PAKAI' ? 'Pinjam-Pakai' : 'Mutasi Permanen'}
                      </span>
                      <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
                        {t.status}
                      </span>
                    </div>
                    <h3 className="mt-1 text-sm font-bold text-slate-900">
                      {t.part_name} ({t.quantity} {t.unit}) {t.part_number ? `— P/N: ${t.part_number}` : ''}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Dari: <strong className="font-mono text-[#0B2545]">[{t.from_branch_code}]</strong> {t.from_branch_name} → Ke:{' '}
                      <strong className="font-mono text-emerald-700">[{t.to_branch_code}]</strong> {t.to_branch_name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Pemohon: {t.requested_by} {t.approved_by ? `• Disetujui: ${t.approved_by}` : ''} {t.shipment_no ? `• Resi: ${t.shipment_no}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {t.status === 'REQUESTED' && canApproveTransfer && (
                      <button
                        type="button"
                        onClick={async () => {
                          const resi = prompt('Masukkan nomor surat jalan / resi pengiriman:', t.shipment_no || 'CARGO-');
                          if (resi === null) return;
                          const res = await api.post<{ message: string }>(`/logistics/transfers/${t.id}/approve-ship`, { shipment_no: resi });
                          setMsg(res.message);
                          loadTransfers();
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700"
                      >
                        <Send className="h-3.5 w-3.5" /> Setujui &amp; Kirim
                      </button>
                    )}
                    {t.status === 'APPROVED_SHIPPED' && canEdit && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await api.post<{ message: string }>(`/logistics/transfers/${t.id}/receive`, {});
                          setMsg(res.message);
                          loadTransfers();
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <PackageCheck className="h-3.5 w-3.5" /> Konfirmasi Terima
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: HOUR METER & BBM GENSET */}
      {tab === 'hourmeter' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-3 text-xs">
              <span className="rounded-xl border border-amber-200 bg-white px-3 py-1.5">
                Mendekati / Lewat Servis Jam: <strong className="font-mono text-amber-700">{hmSummary.due_or_overdue}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 py-1.5">
                <Fuel className="h-3.5 w-3.5 text-sky-700" />
                Total Isi BBM Tercatat: <strong className="font-mono text-[#0B2545]">{hmSummary.total_fuel_liters} Liter</strong>
              </span>
            </div>
            {canEdit && (
              <button type="button" onClick={() => setHmModal(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#134074]">
                <Plus className="h-4 w-4" /> Catat Hour Meter &amp; BBM
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {hmEquipment.map((eq) => (
              <div
                key={eq.id}
                className={`rounded-xl border bg-white p-4 shadow-xs ${
                  eq.hm_status === 'OVERDUE'
                    ? 'border-rose-300 bg-rose-50/30'
                    : eq.hm_status === 'DUE_SOON'
                      ? 'border-amber-300 bg-amber-50/30'
                      : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <Link to={`/equipment/${eq.id}`} className="font-mono text-xs font-extrabold text-[#0B2545] hover:underline">
                    {eq.branch_code ? `[${eq.branch_code}] ` : ''}{eq.code}
                  </Link>
                  {eq.hm_status === 'DUE_SOON' || eq.hm_status === 'OVERDUE' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                      <AlertTriangle className="h-3 w-3" /> {eq.hm_status === 'OVERDUE' ? 'OVERDUE SERVIS' : `Sisa ${eq.hours_remaining} Jam`}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" /> {eq.hours_remaining !== null ? `Sisa ${eq.hours_remaining} Jam` : 'Aktif'}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs font-bold text-slate-800">{eq.name}</p>
                <div className="mt-2.5 flex items-baseline justify-between border-t border-slate-100 pt-2 font-mono">
                  <div>
                    <span className="text-[10px] text-slate-400">HOUR METER</span>
                    <p className="text-lg font-extrabold text-[#0B2545]">{eq.current_running_hours || 0} jam</p>
                  </div>
                  {eq.next_service_hours > 0 && (
                    <div className="text-right">
                      <span className="text-[10px] text-slate-400">SERVIS BERIKUTNYA ({eq.service_interval_hours}j)</span>
                      <p className="text-sm font-bold text-sky-800">{eq.next_service_hours} jam</p>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700">
              Riwayat Pembacaan Hour Meter &amp; Pengisian BBM Solar
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-[10px] font-bold uppercase text-slate-500">
                    <th className="px-4 py-2">Waktu</th>
                    <th className="px-4 py-2">Peralatan</th>
                    <th className="px-4 py-2 text-right">Hour Meter</th>
                    <th className="px-4 py-2 text-right">Delta</th>
                    <th className="px-4 py-2 text-right">Level / Isi BBM</th>
                    <th className="px-4 py-2">Petugas &amp; Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {hmLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-[11px]">{formatDateTime(l.recorded_at)}</td>
                      <td className="px-4 py-2">
                        <span className="font-mono font-bold text-[#0B2545]">{l.equipment_code}</span>{' '}
                        <span className="text-slate-600">{l.equipment_name}</span>
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-extrabold text-slate-900">{l.running_hours} j</td>
                      <td className="px-4 py-2 text-right font-mono text-sky-700">+{l.hours_delta} j</td>
                      <td className="px-4 py-2 text-right font-mono">
                        {l.fuel_level_pct !== null ? `${l.fuel_level_pct}%` : '—'}
                        {l.fuel_added_liters > 0 ? <span className="ml-1 font-bold text-emerald-700">(+{l.fuel_added_liters}L)</span> : ''}
                      </td>
                      <td className="px-4 py-2 text-[11px] text-slate-600">
                        <strong>{l.recorded_by}</strong>{l.notes ? ` • ${l.notes}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Send RMA */}
      <Modal open={rmaModal} onClose={() => setRmaModal(false)} title="Kirim Modul Rusak ke Workshop / Vendor (RMA)" size="lg">
        <form onSubmit={handleSaveRma} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Asal Peralatan (Opsional)</label>
              <EquipmentPicker value={rmaForm.equipment_id} onChange={(v) => setRmaForm({ ...rmaForm, equipment_id: v })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Nama Modul / Part *</label>
              <input required value={rmaForm.part_name} onChange={(e) => setRmaForm({ ...rmaForm, part_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Part Number / Serial Number</label>
              <div className="grid grid-cols-2 gap-1.5">
                <input value={rmaForm.part_number} onChange={(e) => setRmaForm({ ...rmaForm, part_number: e.target.value })} placeholder="P/N" className="rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs" />
                <input value={rmaForm.serial_number} onChange={(e) => setRmaForm({ ...rmaForm, serial_number: e.target.value })} placeholder="S/N" className="rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Jenis Tujuan</label>
              <select value={rmaForm.destination_type} onChange={(e) => setRmaForm({ ...rmaForm, destination_type: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <option value="WORKSHOP_YIA">Workshop Pusat (AirNav YIA)</option>
                <option value="VENDOR_OEM">Vendor / Pabrikan OEM</option>
                <option value="LAB_KALIBRASI">Lab Kalibrasi Eksternal</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Nama Workshop / Vendor *</label>
              <input required value={rmaForm.destination_name} onChange={(e) => setRmaForm({ ...rmaForm, destination_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">No. Surat Jalan / Resi / AWB</label>
              <input value={rmaForm.shipment_no} onChange={(e) => setRmaForm({ ...rmaForm, shipment_no: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Estimasi Biaya Repair (Rp)</label>
              <input type="number" min="0" value={rmaForm.repair_cost} onChange={(e) => setRmaForm({ ...rmaForm, repair_cost: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Tanggal Kirim *</label>
              <input required type="date" value={rmaForm.sent_date} onChange={(e) => setRmaForm({ ...rmaForm, sent_date: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Estimasi Kembali</label>
              <input type="date" value={rmaForm.estimated_return_date} onChange={(e) => setRmaForm({ ...rmaForm, estimated_return_date: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={() => setRmaModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">Simpan RMA</button>
          </div>
        </form>
      </Modal>

      {/* Modal: Request Inter-Branch Transfer */}
      <Modal open={trfModal} onClose={() => setTrfModal(false)} title="Pengajuan Mutasi / Pinjam-Pakai Spare Part Antar Cabang" size="lg">
        <form onSubmit={handleSaveTransfer} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Lokasi Pengirim (Gudang Pusat / Cabang Asal) *</label>
              <select required value={trfForm.from_branch_id} onChange={(e) => setTrfForm({ ...trfForm, from_branch_id: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <option value="">— Pilih Gudang Pusat / Cabang Asal —</option>
                {(dirBranches.length > 0 ? dirBranches : branches).map((b) => (
                  <option key={b.id} value={b.id}>
                    {Number(b.is_central_warehouse) === 1 ? `🏢 [${b.code}] ${b.name} (Gudang Pusat)` : `[${b.code}] ${b.name}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Cabang Penerima (Tujuan) *</label>
              <select required value={trfForm.to_branch_id} onChange={(e) => setTrfForm({ ...trfForm, to_branch_id: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <option value="">— Pilih Cabang Tujuan —</option>
                {(dirBranches.length > 0 ? dirBranches : branches).map((b) => (
                  <option key={b.id} value={b.id}>
                    {Number(b.is_central_warehouse) === 1 ? `🏢 [${b.code}] ${b.name} (Gudang Pusat)` : `[${b.code}] ${b.name}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Pilih dari Stok Gudang Pusat / Cabang (Opsional)</label>
              {(() => {
                const combinedParts = [
                  ...hqSpareParts,
                  ...spareParts.filter((s) => !hqSpareParts.some((h) => h.id === s.id)),
                ];
                return (
                  <select
                    value={trfForm.spare_part_id}
                    onChange={(e) => {
                      const sp = combinedParts.find((s) => String(s.id) === e.target.value);
                      setTrfForm({
                        ...trfForm,
                        spare_part_id: e.target.value,
                        from_branch_id: sp?.branch_id ? String(sp.branch_id) : trfForm.from_branch_id,
                        part_name: sp ? sp.name : trfForm.part_name,
                        part_number: sp ? sp.part_number : trfForm.part_number,
                        unit: sp ? sp.unit : trfForm.unit,
                      });
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">— Manual / Tidak terikat stok —</option>
                    {combinedParts.map((s) => (
                      <option key={s.id} value={s.id}>
                        [{s.branch_code || 'HQ'}] {s.part_code} — {s.name} (Stok: {s.stock_qty} {s.unit})
                      </option>
                    ))}
                  </select>
                );
              })()}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Nama Suku Cadang *</label>
              <input required value={trfForm.part_name} onChange={(e) => setTrfForm({ ...trfForm, part_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Part Number &amp; Qty</label>
              <div className="grid grid-cols-3 gap-1.5">
                <input value={trfForm.part_number} onChange={(e) => setTrfForm({ ...trfForm, part_number: e.target.value })} placeholder="P/N" className="col-span-2 rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs" />
                <input type="number" min="1" value={trfForm.quantity} onChange={(e) => setTrfForm({ ...trfForm, quantity: e.target.value })} className="rounded-lg border border-slate-200 px-2 py-2 font-mono text-xs" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Jenis Mutasi</label>
              <select value={trfForm.transfer_type} onChange={(e) => setTrfForm({ ...trfForm, transfer_type: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <option value="PINJAM_PAKAI">Pinjam-Pakai (Darurat Operasional)</option>
                <option value="MUTASI_PERMANEN">Mutasi Permanen Antar Cabang</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Prioritas</label>
              <select value={trfForm.urgency} onChange={(e) => setTrfForm({ ...trfForm, urgency: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold">
                <option value="EMERGENCY">EMERGENCY (AOG / NOTAM Aktif)</option>
                <option value="NORMAL">NORMAL</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={() => setTrfModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">Ajukan Mutasi</button>
          </div>
        </form>
      </Modal>

      {/* Modal: Record Hour Meter & Fuel */}
      <Modal open={hmModal} onClose={() => setHmModal(false)} title="Catat Pembacaan Hour Meter & BBM Genset" size="md">
        <form onSubmit={handleSaveHm} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">Peralatan (Genset / AC / Radar) *</label>
            <EquipmentPicker required value={hmForm.equipment_id} onChange={(v) => setHmForm({ ...hmForm, equipment_id: v })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Pembacaan Hour Meter (Jam) *</label>
              <input required type="number" step="0.1" min="0" value={hmForm.running_hours} onChange={(e) => setHmForm({ ...hmForm, running_hours: e.target.value })} placeholder="1490" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Interval Servis (Jam)</label>
              <input type="number" min="0" value={hmForm.service_interval_hours} onChange={(e) => setHmForm({ ...hmForm, service_interval_hours: e.target.value })} placeholder="250" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Level BBM Tangki (%)</label>
              <input type="number" min="0" max="100" value={hmForm.fuel_level_pct} onChange={(e) => setHmForm({ ...hmForm, fuel_level_pct: e.target.value })} placeholder="80" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Penambahan Solar (Liter)</label>
              <input type="number" min="0" value={hmForm.fuel_added_liters} onChange={(e) => setHmForm({ ...hmForm, fuel_added_liters: e.target.value })} placeholder="0" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-emerald-800">
            <input type="checkbox" checked={hmForm.service_completed} onChange={(e) => setHmForm({ ...hmForm, service_completed: e.target.checked })} />
            Servis berkala jam operasi baru saja selesai (reset target +interval jam berikutnya)
          </label>
          <div>
            <label className="mb-1 block text-xs font-semibold">Catatan</label>
            <input value={hmForm.notes} onChange={(e) => setHmForm({ ...hmForm, notes: e.target.value })} placeholder="Warming-up / uji beban AMF" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setHmModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">Simpan Pembacaan</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

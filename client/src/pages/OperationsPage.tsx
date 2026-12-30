import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardCheck,
  AlertOctagon,
  Plus,
  CheckCircle2,
  Clock,
  Wrench,
  Radio,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { postWithOfflineQueue } from '../lib/offlineQueue';
import { useAuth } from '../context/AuthContext';
import type { EquipmentOption, ShiftHandover, TroubleTicket } from '../types';
import { formatDate, formatDateTime } from '../lib/constants';
import { Modal } from '../components/Modal';
import { EquipmentPicker } from '../components/EquipmentPicker';

export function OperationsPage() {
  const { user, canEdit, isAdmin, isHq, activeBranchId } = useAuth();
  const showBranchBadge = isHq && activeBranchId === 'ALL';

  const [tab, setTab] = useState<'shifts' | 'tickets'>('shifts');
  const [shifts, setShifts] = useState<ShiftHandover[]>([]);
  const [shiftSummary, setShiftSummary] = useState({ total: 0, pending_confirm: 0, confirmed: 0 });
  const [tickets, setTickets] = useState<TroubleTicket[]>([]);
  const [ticketSummary, setTicketSummary] = useState({ total: 0, open: 0, active: 0, critical_active: 0, avg_response_minutes: 0 });
  const [ticketFilter, setTicketFilter] = useState('ALL');

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  // Shift Modal
  const [shiftModal, setShiftModal] = useState(false);
  const [shiftForm, setShiftForm] = useState({
    shift_date: new Date().toISOString().slice(0, 10),
    shift_name: 'PAGI' as ShiftHandover['shift_name'],
    outgoing_tech: user?.full_name || '',
    incoming_tech: '',
    shelter_temp: '21.5°C',
    ups_load: '45%',
    pln_status: 'NORMAL',
    genset_ready: 'AUTO READY',
    comm_link: 'FO + VSAT OK',
    alarm_panel: 'NIHIL / NORMAL',
    outstanding_issues: '',
    notes: '',
  });
  const [shiftEqChecks, setShiftEqChecks] = useState<{ code: string; name: string; ch_a: string; ch_b: string; status: string; note: string }[]>([]);

  // Ticket Modal
  const [ticketModal, setTicketModal] = useState(false);
  const [ticketForm, setTicketForm] = useState({
    equipment_id: '',
    reported_by: '',
    reporter_unit: 'ATC Tower / APP',
    priority: 'HIGH' as TroubleTicket['priority'],
    title: '',
    description: '',
  });

  // Resolve Ticket Modal
  const [resolveTarget, setResolveTarget] = useState<TroubleTicket | null>(null);
  const [resolveNotes, setResolveNotes] = useState('');

  const loadShifts = () => {
    api
      .get<{ items: ShiftHandover[]; summary: typeof shiftSummary }>('/operations/shifts')
      .then((res) => {
        setShifts(res.items);
        setShiftSummary(res.summary);
      })
      .catch(() => {});
  };

  const loadTickets = () => {
    const qs = ticketFilter !== 'ALL' ? `?status=${ticketFilter}` : '';
    api
      .get<{ items: TroubleTicket[]; summary: typeof ticketSummary }>(`/operations/tickets${qs}`)
      .then((res) => {
        setTickets(res.items);
        setTicketSummary(res.summary);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadShifts();
  }, []);

  useEffect(() => {
    loadTickets();
  }, [ticketFilter]);

  const openShiftModal = async () => {
    setShiftForm((f) => ({
      ...f,
      shift_date: new Date().toISOString().slice(0, 10),
      outgoing_tech: user?.full_name || f.outgoing_tech,
      outstanding_issues: '',
      notes: '',
    }));
    // Pre-populate branch equipment checklist automatically
    try {
      const eqs = await api.get<EquipmentOption[]>('/equipment/options?limit=25');
      setShiftEqChecks(
        eqs.slice(0, 12).map((e) => ({
          code: e.code,
          name: e.name,
          ch_a: e.status === 'FAULT' ? 'FAULT' : 'MAIN OK',
          ch_b: e.status === 'DEGRADED' ? 'DEGRADED' : 'STBY OK',
          status: e.status,
          note: '',
        }))
      );
    } catch {
      setShiftEqChecks([]);
    }
    setShiftModal(true);
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const payload = {
        shift_date: shiftForm.shift_date,
        shift_name: shiftForm.shift_name,
        outgoing_tech: shiftForm.outgoing_tech,
        incoming_tech: shiftForm.incoming_tech,
        equipment_checks: shiftEqChecks,
        facility_checks: {
          shelter_temp: shiftForm.shelter_temp,
          ups_load: shiftForm.ups_load,
          pln_status: shiftForm.pln_status,
          genset_ready: shiftForm.genset_ready,
          comm_link: shiftForm.comm_link,
          alarm_panel: shiftForm.alarm_panel,
        },
        outstanding_issues: shiftForm.outstanding_issues,
        notes: shiftForm.notes,
      };
      const res = await postWithOfflineQueue('/operations/shifts', payload, `Shift ${shiftForm.shift_name} (${shiftForm.shift_date})`);
      setShiftModal(false);
      if (res.queued) {
        setMsg('Mode Offline: Daily Check & Serah Terima Shift disimpan di Antrean Sync dan akan terkirim otomatis saat sinyal kembali.');
      } else {
        setMsg(`Daily Check & Serah Terima Shift ${shiftForm.shift_name} berhasil dicatat.`);
        loadShifts();
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmShift = async (s: ShiftHandover) => {
    if (!confirm(`Konfirmasi penerimaan dinas Shift ${s.shift_name} (${formatDate(s.shift_date)}) dari ${s.outgoing_tech}?`)) return;
    try {
      const res = await api.post<{ message: string }>(`/operations/shifts/${s.id}/confirm`, {
        incoming_tech: user?.full_name || '',
      });
      setMsg(res.message);
      loadShifts();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const payload = {
        ...ticketForm,
        equipment_id: ticketForm.equipment_id ? Number(ticketForm.equipment_id) : null,
      };
      const res = await postWithOfflineQueue('/operations/tickets', payload, `Tiket ATC: ${ticketForm.title}`);
      setTicketModal(false);
      setTicketForm({ equipment_id: '', reported_by: '', reporter_unit: 'ATC Tower / APP', priority: 'HIGH', title: '', description: '' });
      if (res.queued) {
        setMsg('Mode Offline: Tiket gangguan disimpan di Antrean Sync dan otomatis dikirim saat online.');
      } else {
        setMsg('Tiket gangguan ATC berhasil diterbitkan & alert dikirim.');
        loadTickets();
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRespondTicket = async (t: TroubleTicket) => {
    const sw = confirm(`Respons tiket ${t.ticket_no} sekarang?\n\nKlik OK jika switch-over ke channel backup SUDAH dilakukan, atau Cancel jika belum.`);
    try {
      const res = await api.post<{ message: string }>(`/operations/tickets/${t.id}/respond`, { switchover_done: sw });
      setMsg(res.message);
      loadTickets();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const handleEscalateWo = async (t: TroubleTicket) => {
    if (!confirm(`Buat Work Order Corrective otomatis dari tiket ${t.ticket_no}?`)) return;
    try {
      const res = await api.post<{ message: string }>(`/operations/tickets/${t.id}/escalate-wo`, {});
      setMsg(res.message);
      loadTickets();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const handleResolveTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    setSaving(true);
    try {
      const res = await api.post<{ message: string }>(`/operations/tickets/${resolveTarget.id}/resolve`, {
        resolution_notes: resolveNotes,
        close_ticket: true,
      });
      setMsg(res.message);
      setResolveTarget(null);
      setResolveNotes('');
      loadTickets();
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
            Operasional Shift Harian &amp; Tiket Gangguan ATC
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Daily Operational Check 3 Shift (Pagi/Siang/Malam), Berita Acara Serah Terima Dinas, dan pelaporan gangguan ATC dengan Response Time SLA.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openShiftModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2545] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#134074]"
            >
              <Plus className="h-4 w-4" /> Isi Daily Check &amp; Shift
            </button>
            <button
              type="button"
              onClick={() => setTicketModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              <AlertOctagon className="h-4 w-4" /> Lapor Gangguan ATC
            </button>
          </div>
        )}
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
          onClick={() => setTab('shifts')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'shifts' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ClipboardCheck className="h-3.5 w-3.5" /> Daily Check &amp; Serah Terima Shift ({shiftSummary.total})
          {shiftSummary.pending_confirm > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
              {shiftSummary.pending_confirm}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab('tickets')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'tickets' ? 'bg-[#0B2545] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <AlertOctagon className="h-3.5 w-3.5" /> Tiket Gangguan ATC / Operasi ({ticketSummary.active} Aktif)
          {ticketSummary.critical_active > 0 && (
            <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
              {ticketSummary.critical_active} CRITICAL
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: DAILY SHIFT HANDOVERS */}
      {tab === 'shifts' && (
        <div className="space-y-4">
          {shifts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
              Belum ada catatan Daily Check &amp; Serah Terima Dinas Shift.
            </div>
          ) : (
            shifts.map((s) => (
              <div key={s.id} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {showBranchBadge && s.branch_code && (
                        <span className="rounded bg-[#0B2545] px-2 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                          {s.branch_code}
                        </span>
                      )}
                      <span className="rounded-lg bg-sky-100 px-2.5 py-0.5 text-xs font-extrabold text-[#0B2545]">
                        SHIFT {s.shift_name} • {formatDate(s.shift_date)}
                      </span>
                      {s.status === 'CONFIRMED' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                          <CheckCircle2 className="h-3 w-3" /> Serah Terima Dikonfirmasi
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-300">
                          <Clock className="h-3 w-3" /> Menunggu Konfirmasi Shift Masuk
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600">
                      Shift Keluar: <strong className="text-slate-900">{s.outgoing_tech}</strong> → Shift Masuk:{' '}
                      <strong className="text-emerald-800">{s.incoming_tech || 'Belum dikonfirmasi'}</strong>
                      {s.confirmed_at ? ` (${formatDateTime(s.confirmed_at)})` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {s.status !== 'CONFIRMED' && canEdit && (
                      <button
                        type="button"
                        onClick={() => handleConfirmShift(s)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" /> Konfirmasi Terima Dinas
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!confirm('Hapus catatan shift ini?')) return;
                          await api.delete(`/operations/shifts/${s.id}`);
                          loadShifts();
                        }}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Facility Quick Strip */}
                {s.facility_checks && Object.keys(s.facility_checks).length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    {[
                      ['Suhu Shelter', s.facility_checks.shelter_temp],
                      ['Beban UPS', s.facility_checks.ups_load],
                      ['PLN / Listrik', s.facility_checks.pln_status],
                      ['Genset Standby', s.facility_checks.genset_ready],
                      ['Link Komunikasi', s.facility_checks.comm_link],
                      ['Panel Alarm', s.facility_checks.alarm_panel],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] ring-1 ring-slate-200/70">
                        <p className="text-[9px] font-bold uppercase text-slate-400">{k}</p>
                        <p className="truncate font-mono font-bold text-slate-800">{v || '—'}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Equipment Patrol Checklist Grid */}
                {s.equipment_checks && s.equipment_checks.length > 0 && (
                  <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                    {s.equipment_checks.map((ec, i) => (
                      <div
                        key={i}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                          ec.status === 'FAULT'
                            ? 'border-rose-300 bg-rose-50/70'
                            : ec.status === 'DEGRADED' || ec.status === 'MAINTENANCE'
                              ? 'border-amber-200 bg-amber-50/60'
                              : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono font-bold text-[#0B2545]">{ec.code}</span>
                          <span className="font-mono text-[9px] font-bold text-slate-600">{ec.ch_a} / {ec.ch_b}</span>
                        </div>
                        <p className="truncate text-[10px] text-slate-600">{ec.name}</p>
                        {ec.note && <p className="truncate text-[10px] font-medium text-slate-800">• {ec.note}</p>}
                      </div>
                    ))}
                  </div>
                )}

                {s.outstanding_issues && (
                  <div className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2 text-xs text-amber-950 ring-1 ring-amber-200">
                    <strong>Tindak Lanjut / Outstanding untuk Shift Berikutnya:</strong> {s.outstanding_issues}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: ATC TROUBLE TICKETS */}
      {tab === 'tickets' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'OPEN', 'RESPONDED', 'IN_REPAIR', 'RESOLVED', 'CLOSED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setTicketFilter(st)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    ticketFilter === st ? 'bg-[#0B2545] text-white' : 'border border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {st === 'ALL' ? `Semua (${ticketSummary.total})` : st}
                </button>
              ))}
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-[#0B2545]">
              Rata-rata Response Time SLA: <span className="font-mono text-sky-700">{ticketSummary.avg_response_minutes} menit</span>
            </div>
          </div>

          <div className="space-y-3">
            {tickets.map((t) => (
              <div
                key={t.id}
                className={`rounded-2xl border bg-white p-4 shadow-xs ${
                  t.priority === 'CRITICAL' && !['RESOLVED', 'CLOSED'].includes(t.status)
                    ? 'border-rose-300 ring-1 ring-rose-200'
                    : 'border-slate-200/80'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {showBranchBadge && t.branch_code && (
                        <span className="rounded bg-[#0B2545] px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                          {t.branch_code}
                        </span>
                      )}
                      <span className="font-mono text-xs font-extrabold text-[#0B2545]">{t.ticket_no}</span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-extrabold ${
                          t.priority === 'CRITICAL'
                            ? 'bg-rose-100 text-rose-800'
                            : t.priority === 'HIGH'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-sky-50 text-sky-700'
                        }`}
                      >
                        {t.priority}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {t.status}
                      </span>
                      {t.switchover_done === 1 && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                          Switch-Over Backup OK
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 text-sm font-bold text-slate-900">{t.title}</h3>
                    <p className="mt-0.5 text-xs text-slate-600">{t.description}</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">
                      <span>Pelapor: <strong>{t.reported_by}</strong> ({t.reporter_unit})</span>
                      <span>Lapor: <strong className="font-mono">{formatDateTime(t.reported_at)}</strong></span>
                      {t.equipment_code && (
                        <Link to={`/equipment/${t.equipment_id}`} className="inline-flex items-center gap-1 font-mono font-bold text-sky-700 hover:underline">
                          <Radio className="h-3 w-3" /> {t.equipment_code}
                        </Link>
                      )}
                      {t.response_minutes !== null && (
                        <span className="font-mono font-bold text-emerald-700">Respons: {t.response_minutes} mnt</span>
                      )}
                      {t.linked_wo_no && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono font-bold text-indigo-700">
                          WO: {t.linked_wo_no}
                        </span>
                      )}
                    </div>
                    {t.resolution_notes && (
                      <p className="mt-2 rounded-lg bg-emerald-50/70 px-3 py-1.5 text-xs text-emerald-900 ring-1 ring-emerald-200">
                        <strong>Penyelesaian &amp; Konfirmasi ATC:</strong> {t.resolution_notes}
                      </p>
                    )}
                  </div>

                  {canEdit && !['RESOLVED', 'CLOSED'].includes(t.status) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {t.status === 'OPEN' && (
                        <button
                          type="button"
                          onClick={() => handleRespondTicket(t)}
                          className="rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600"
                        >
                          Respons SLA
                        </button>
                      )}
                      {t.equipment_id && !t.linked_maintenance_id && (
                        <button
                          type="button"
                          onClick={() => handleEscalateWo(t)}
                          className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                        >
                          <Wrench className="h-3.5 w-3.5" /> Buat WO
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setResolveTarget(t);
                          setResolveNotes('');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Selesai &amp; Info ATC
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Daily Check & Shift Handover */}
      <Modal
        open={shiftModal}
        onClose={() => setShiftModal(false)}
        title="Daily Operational Check & Serah Terima Dinas Shift"
        subtitle="Isi cepat kondisi fasilitas & peralatan per shift (mendukung mode offline di site terpencil)."
        size="xl"
      >
        <form onSubmit={handleSaveShift} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold">Tanggal Shift *</label>
              <input required type="date" value={shiftForm.shift_date} onChange={(e) => setShiftForm({ ...shiftForm, shift_date: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Shift Dinas *</label>
              <select value={shiftForm.shift_name} onChange={(e) => setShiftForm({ ...shiftForm, shift_name: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold">
                <option value="PAGI">PAGI (07:00 – 13:00)</option>
                <option value="SIANG">SIANG (13:00 – 19:00)</option>
                <option value="MALAM">MALAM (19:00 – 07:00)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Teknisi Shift Keluar *</label>
              <input required value={shiftForm.outgoing_tech} onChange={(e) => setShiftForm({ ...shiftForm, outgoing_tech: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Penerima Shift Masuk</label>
              <input value={shiftForm.incoming_tech} onChange={(e) => setShiftForm({ ...shiftForm, incoming_tech: e.target.value })} placeholder="Opsional (diisi saat konfirmasi)" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <p className="mb-2 text-xs font-bold text-[#0B2545]">Checklist Fasilitas Penunjang &amp; Lingkungan Shelter</p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                ['shelter_temp', 'Suhu Ruang Server/Shelter'],
                ['ups_load', 'Beban & Tegangan UPS'],
                ['pln_status', 'Status Catu Daya PLN'],
                ['genset_ready', 'Kesiapan Genset & Solar'],
                ['comm_link', 'Status Link FO / VSAT'],
                ['alarm_panel', 'Status Panel Alarm'],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">{label}</label>
                  <input
                    value={(shiftForm as any)[key]}
                    onChange={(e) => setShiftForm({ ...shiftForm, [key]: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          {shiftEqChecks.length > 0 && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/30 p-3">
              <p className="mb-2 text-xs font-bold text-[#0B2545]">Pengecekan Cepat Peralatan Utama ({shiftEqChecks.length} Alat)</p>
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {shiftEqChecks.map((ec, idx) => (
                  <div key={ec.code} className="grid grid-cols-12 items-center gap-1.5 rounded-lg bg-white p-1.5 text-[11px] ring-1 ring-slate-200">
                    <span className="col-span-3 truncate font-mono font-bold text-[#0B2545]">{ec.code}</span>
                    <input
                      value={ec.ch_a}
                      onChange={(e) => {
                        const c = [...shiftEqChecks];
                        c[idx] = { ...c[idx], ch_a: e.target.value };
                        setShiftEqChecks(c);
                      }}
                      placeholder="Ch-A"
                      className="col-span-2 rounded border border-slate-200 px-1.5 py-1 font-mono text-[10px]"
                    />
                    <input
                      value={ec.ch_b}
                      onChange={(e) => {
                        const c = [...shiftEqChecks];
                        c[idx] = { ...c[idx], ch_b: e.target.value };
                        setShiftEqChecks(c);
                      }}
                      placeholder="Ch-B"
                      className="col-span-2 rounded border border-slate-200 px-1.5 py-1 font-mono text-[10px]"
                    />
                    <select
                      value={ec.status}
                      onChange={(e) => {
                        const c = [...shiftEqChecks];
                        c[idx] = { ...c[idx], status: e.target.value };
                        setShiftEqChecks(c);
                      }}
                      className="col-span-2 rounded border border-slate-200 bg-white px-1 py-1 text-[10px] font-bold"
                    >
                      <option value="NORMAL">NORMAL</option>
                      <option value="DEGRADED">DEGRADED</option>
                      <option value="MAINTENANCE">MAINT</option>
                      <option value="FAULT">FAULT</option>
                    </select>
                    <input
                      value={ec.note}
                      onChange={(e) => {
                        const c = [...shiftEqChecks];
                        c[idx] = { ...c[idx], note: e.target.value };
                        setShiftEqChecks(c);
                      }}
                      placeholder="Catatan singkat"
                      className="col-span-3 rounded border border-slate-200 px-2 py-1 text-[10px]"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold">Outstanding Issues / Hal yang Harus Dipantau Shift Berikutnya</label>
            <textarea rows={2} value={shiftForm.outstanding_issues} onChange={(e) => setShiftForm({ ...shiftForm, outstanding_issues: e.target.value })} placeholder="Contoh: Pantau suhu PA TX-2 DVOR & tunggu kiriman modul dari pusat." className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={() => setShiftModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#0B2545] px-5 py-2 text-xs font-bold text-white">Simpan &amp; Serahkan Shift</button>
          </div>
        </form>
      </Modal>

      {/* Modal: New ATC Trouble Ticket */}
      <Modal
        open={ticketModal}
        onClose={() => setTicketModal(false)}
        title="Catat Tiket Gangguan dari ATC / Operasi"
        subtitle="Response Time SLA langsung dihitung sejak waktu pelaporan (mendukung mode offline)."
        size="lg"
      >
        <form onSubmit={handleCreateTicket} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Nama Pelapor (ATC / PIC) *</label>
              <input required value={ticketForm.reported_by} onChange={(e) => setTicketForm({ ...ticketForm, reported_by: e.target.value })} placeholder="Contoh: Rina Kusuma (ATC Tower)" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Unit Pelapor</label>
              <input value={ticketForm.reporter_unit} onChange={(e) => setTicketForm({ ...ticketForm, reporter_unit: e.target.value })} placeholder="Tower / APP / ACC / Briefing Office" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Prioritas Gangguan *</label>
              <select value={ticketForm.priority} onChange={(e) => setTicketForm({ ...ticketForm, priority: e.target.value as any })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold">
                <option value="CRITICAL">CRITICAL (Layanan Terputus / Safety Impact)</option>
                <option value="HIGH">HIGH (Degraded / Backup Aktif)</option>
                <option value="NORMAL">NORMAL (Minor / Non-Kritis)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Peralatan Terkait</label>
              <EquipmentPicker value={ticketForm.equipment_id} onChange={(v) => setTicketForm({ ...ticketForm, equipment_id: v })} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Judul Keluhan / Gangguan *</label>
              <input required value={ticketForm.title} onChange={(e) => setTicketForm({ ...ticketForm, title: e.target.value })} placeholder="Contoh: Audio RX VHF 118.1 MHz ada noise / Radar MSSR lag" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Kronologi / Detail Laporan *</label>
              <textarea required rows={3} value={ticketForm.description} onChange={(e) => setTicketForm({ ...ticketForm, description: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={() => setTicketModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-rose-600 px-5 py-2 text-xs font-bold text-white hover:bg-rose-700">Terbitkan Tiket Gangguan</button>
          </div>
        </form>
      </Modal>

      {/* Modal: Resolve Ticket */}
      <Modal
        open={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        title={`Selesaikan Tiket & Konfirmasi ATC: ${resolveTarget?.ticket_no || ''}`}
        subtitle={resolveTarget?.title}
        size="md"
      >
        <form onSubmit={handleResolveTicket} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">Hasil Perbaikan &amp; Konfirmasi ke Unit ATC *</label>
            <textarea required rows={3} value={resolveNotes} onChange={(e) => setResolveNotes(e.target.value)} placeholder="Contoh: Konektor feeder diperbaiki, uji komunikasi dengan Tower jernih, ATC konfirmasi normal." className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setResolveTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white">Tandai Selesai (CLOSED)</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

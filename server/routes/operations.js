import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { hasBranchAccess, resolveBranchScope, resolveTargetBranchId } from '../tenant.js';
import { logAudit } from '../audit.js';
import { dispatchAlertAsync } from '../notify.js';

const router = express.Router();

function safeJson(str, fallback) {
  try {
    return JSON.parse(str || '');
  } catch {
    return fallback;
  }
}

function diffMinutes(fromIso, toIso) {
  if (!fromIso || !toIso) return null;
  const a = new Date(fromIso);
  const b = new Date(toIso);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
}

// ==================== 1. DAILY OPERATIONAL CHECK & SHIFT HANDOVER ====================

// GET /api/operations/shifts
router.get('/shifts', requireAuth, (req, res) => {
  const branchScope = resolveBranchScope(req);
  const where = branchScope ? 'WHERE s.branch_id = ?' : '';
  const params = branchScope ? [branchScope] : [];

  const rows = db
    .prepare(`
      SELECT s.*, b.code AS branch_code, b.name AS branch_name
      FROM shift_handovers s
      LEFT JOIN branches b ON b.id = s.branch_id
      ${where}
      ORDER BY s.shift_date DESC, s.id DESC
      LIMIT 60
    `)
    .all(...params)
    .map((r) => ({
      ...r,
      equipment_checks: safeJson(r.equipment_checks_json, []),
      facility_checks: safeJson(r.facility_checks_json, {}),
    }));

  const summary = {
    total: rows.length,
    pending_confirm: rows.filter((r) => r.status === 'HANDED_OVER').length,
    confirmed: rows.filter((r) => r.status === 'CONFIRMED').length,
  };
  res.json({ items: rows, summary });
});

// POST /api/operations/shifts
router.post('/shifts', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.shift_date || !b.shift_name) {
    return res.status(400).json({ error: 'Tanggal dan nama shift (PAGI/SIANG/MALAM) wajib diisi.' });
  }
  let targetBranchId = resolveTargetBranchId(req, b.branch_id);
  if (!targetBranchId) targetBranchId = db.prepare('SELECT id FROM branches ORDER BY id ASC LIMIT 1').get()?.id || null;

  const eqChecks = Array.isArray(b.equipment_checks) ? b.equipment_checks : [];
  const facChecks = b.facility_checks && typeof b.facility_checks === 'object' ? b.facility_checks : {};
  const status = ['DRAFT', 'HANDED_OVER'].includes(b.status) ? b.status : 'HANDED_OVER';

  const info = db
    .prepare(`
      INSERT INTO shift_handovers (
        branch_id, shift_date, shift_name, outgoing_tech, incoming_tech,
        equipment_checks_json, facility_checks_json, outstanding_issues, notes, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      targetBranchId,
      String(b.shift_date).slice(0, 10),
      b.shift_name,
      String(b.outgoing_tech || req.user.full_name).trim(),
      String(b.incoming_tech || '').trim(),
      JSON.stringify(eqChecks),
      JSON.stringify(facChecks),
      String(b.outstanding_issues || '').trim(),
      String(b.notes || '').trim(),
      status,
      req.user.id
    );

  const created = db.prepare('SELECT * FROM shift_handovers WHERE id = ?').get(info.lastInsertRowid);
  logAudit(req, {
    branchId: targetBranchId,
    action: 'CREATE',
    entityType: 'shift_handover',
    entityId: created.id,
    entityCode: `SHIFT-${created.shift_date}-${created.shift_name}`,
    summary: `Daily Check & Serah Terima Dinas Shift ${created.shift_name} (${created.shift_date}) oleh ${created.outgoing_tech} (${eqChecks.length} alat diperiksa).`,
  });

  res.status(201).json({
    ...created,
    equipment_checks: eqChecks,
    facility_checks: facChecks,
  });
});

// POST /api/operations/shifts/:id/confirm (Incoming technician signs off receipt of shift)
router.post('/shifts/:id/confirm', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM shift_handovers WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Catatan serah terima shift tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengonfirmasi shift milik cabang lain.' });
  }
  const nowIso = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const incomingName = String(req.body?.incoming_tech || req.user.full_name).trim();
  const extraNote = String(req.body?.notes || '').trim();
  const mergedNotes = extraNote ? [existing.notes, `Konfirmasi Shift Masuk: ${extraNote}`].filter(Boolean).join(' | ') : existing.notes;

  db.prepare(`
    UPDATE shift_handovers
    SET status = 'CONFIRMED', incoming_tech = ?, confirmed_by = ?, confirmed_at = ?, notes = ?
    WHERE id = ?
  `).run(incomingName, req.user.full_name, nowIso, mergedNotes, id);

  logAudit(req, {
    branchId: existing.branch_id,
    action: 'SHIFT_CONFIRM',
    entityType: 'shift_handover',
    entityId: id,
    entityCode: `SHIFT-${existing.shift_date}-${existing.shift_name}`,
    summary: `Konfirmasi Serah Terima Shift ${existing.shift_name} (${existing.shift_date}): ${existing.outgoing_tech} → ${incomingName}.`,
  });

  const updated = db.prepare('SELECT * FROM shift_handovers WHERE id = ?').get(id);
  res.json({
    message: `Serah terima shift ${existing.shift_name} dikonfirmasi oleh ${incomingName}.`,
    shift: {
      ...updated,
      equipment_checks: safeJson(updated.equipment_checks_json, []),
      facility_checks: safeJson(updated.facility_checks_json, {}),
    },
  });
});

// DELETE /api/operations/shifts/:id
router.delete('/shifts/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM shift_handovers WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Catatan shift tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) return res.status(403).json({ error: 'Akses ditolak.' });
  db.prepare('DELETE FROM shift_handovers WHERE id = ?').run(id);
  res.json({ message: 'Log shift dihapus.' });
});

// ==================== 2. ATC / OPERATIONAL TROUBLE TICKETS ====================

// GET /api/operations/tickets
router.get('/tickets', requireAuth, (req, res) => {
  const { status = '', priority = '' } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('t.branch_id = ?');
    params.push(branchScope);
  }
  if (priority && priority !== 'ALL') {
    conditions.push('t.priority = ?');
    params.push(priority);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const allRows = db
    .prepare(`
      SELECT t.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category,
             b.code AS branch_code, b.name AS branch_name, m.work_order_no AS linked_wo_no
      FROM trouble_tickets t
      LEFT JOIN equipment e ON e.id = t.equipment_id
      LEFT JOIN branches b ON b.id = t.branch_id
      LEFT JOIN maintenance_logs m ON m.id = t.linked_maintenance_id
      ${where}
      ORDER BY (CASE t.status WHEN 'OPEN' THEN 0 WHEN 'RESPONDED' THEN 1 WHEN 'IN_REPAIR' THEN 2 WHEN 'RESOLVED' THEN 3 ELSE 4 END), t.id DESC
    `)
    .all(...params);

  const respondedRows = allRows.filter((r) => r.response_minutes !== null && r.response_minutes !== undefined);
  const avgResponseMin =
    respondedRows.length > 0
      ? Math.round((respondedRows.reduce((s, r) => s + Number(r.response_minutes || 0), 0) / respondedRows.length) * 10) / 10
      : 0;

  const summary = {
    total: allRows.length,
    open: allRows.filter((r) => r.status === 'OPEN').length,
    active: allRows.filter((r) => ['OPEN', 'RESPONDED', 'IN_REPAIR'].includes(r.status)).length,
    critical_active: allRows.filter((r) => r.priority === 'CRITICAL' && !['RESOLVED', 'CLOSED'].includes(r.status)).length,
    avg_response_minutes: avgResponseMin,
  };

  const items = status && status !== 'ALL' ? allRows.filter((r) => r.status === status) : allRows;
  res.json({ items, summary });
});

// POST /api/operations/tickets
router.post('/tickets', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.title || !b.description || !b.reported_by) {
    return res.status(400).json({ error: 'Pelapor (ATC/Unit), judul gangguan, dan deskripsi wajib diisi.' });
  }
  let targetBranchId = resolveTargetBranchId(req, b.branch_id);
  let eqId = b.equipment_id ? Number(b.equipment_id) : null;
  let eqCode = '';
  if (eqId) {
    const eq = db.prepare('SELECT id, branch_id, code FROM equipment WHERE id = ?').get(eqId);
    if (eq) {
      if (!hasBranchAccess(req, eq.branch_id)) return res.status(403).json({ error: 'Tidak dapat membuat tiket pada alat cabang lain.' });
      targetBranchId = eq.branch_id;
      eqCode = eq.code;
    }
  }
  if (!targetBranchId) targetBranchId = db.prepare('SELECT id FROM branches ORDER BY id ASC LIMIT 1').get()?.id || null;
  const brCode = targetBranchId ? db.prepare('SELECT code FROM branches WHERE id = ?').get(targetBranchId)?.code || 'HQ' : 'HQ';
  const nextSeq = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM trouble_tickets').get().n;
  const ticketNo = `TT-${brCode}-${new Date().getFullYear()}-${String(nextSeq).padStart(3, '0')}`;
  const reportedAt = b.reported_at || new Date().toISOString().slice(0, 16);
  const priority = ['CRITICAL', 'HIGH', 'NORMAL'].includes(b.priority) ? b.priority : 'HIGH';

  const info = db
    .prepare(`
      INSERT INTO trouble_tickets (
        branch_id, equipment_id, ticket_no, reported_by, reporter_unit, priority,
        title, description, reported_at, assigned_to, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
    `)
    .run(
      targetBranchId,
      eqId,
      ticketNo,
      String(b.reported_by).trim(),
      String(b.reporter_unit || 'ATC Tower / APP').trim(),
      priority,
      String(b.title).trim(),
      String(b.description).trim(),
      reportedAt,
      String(b.assigned_to || '').trim(),
      req.user.id
    );

  const created = db.prepare('SELECT * FROM trouble_tickets WHERE id = ?').get(info.lastInsertRowid);

  logAudit(req, {
    branchId: targetBranchId,
    branchCode: brCode,
    action: 'CREATE',
    entityType: 'trouble_ticket',
    entityId: created.id,
    entityCode: ticketNo,
    summary: `Tiket Gangguan ${ticketNo} [${priority}] dari ${created.reported_by} (${created.reporter_unit}): ${created.title}`,
  });

  dispatchAlertAsync({
    event: 'TICKET',
    severity: priority === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
    branchCode: brCode,
    title: `Tiket Gangguan ${priority}: ${ticketNo}${eqCode ? ` (${eqCode})` : ''}`,
    detail: `Pelapor: ${created.reported_by} (${created.reporter_unit})\nKeluhan: ${created.title}`,
  });

  res.status(201).json(created);
});

// POST /api/operations/tickets/:id/respond (Record technician response SLA & backup switchover)
router.post('/tickets/:id/respond', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM trouble_tickets WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Tiket gangguan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) return res.status(403).json({ error: 'Akses ditolak.' });

  const nowIso = new Date().toISOString().slice(0, 16);
  const respMin = diffMinutes(existing.reported_at, nowIso);
  const switchover = req.body?.switchover_done ? 1 : existing.switchover_done;
  const assigned = String(req.body?.assigned_to || req.user.full_name).trim();

  db.prepare(`
    UPDATE trouble_tickets
    SET status = 'RESPONDED', responded_at = COALESCE(responded_at, ?),
        response_minutes = COALESCE(response_minutes, ?),
        switchover_done = ?, assigned_to = ?
    WHERE id = ?
  `).run(nowIso, respMin, switchover, assigned, id);

  res.json({ message: `Tiket ${existing.ticket_no} direspons (Response Time: ${respMin ?? 0} menit).`, ticket: db.prepare('SELECT * FROM trouble_tickets WHERE id = ?').get(id) });
});

// POST /api/operations/tickets/:id/escalate-wo (Auto-create Corrective Work Order from Ticket!)
router.post('/tickets/:id/escalate-wo', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const t = db.prepare('SELECT * FROM trouble_tickets WHERE id = ?').get(id);
  if (!t) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
  if (!hasBranchAccess(req, t.branch_id)) return res.status(403).json({ error: 'Akses ditolak.' });
  if (!t.equipment_id) {
    return res.status(400).json({ error: 'Tiket belum terhubung ke peralatan tertentu. Pilih peralatan terlebih dahulu.' });
  }
  if (t.linked_maintenance_id) {
    return res.status(409).json({ error: 'Tiket ini sudah terhubung dengan Work Order perbaikan.' });
  }

  const woNo = `WO-${t.ticket_no.replace(/^TT-/, '')}`;
  const nowIso = new Date().toISOString().slice(0, 16);
  const respMin = t.response_minutes ?? diffMinutes(t.reported_at, nowIso);

  db.exec('BEGIN');
  try {
    const info = db
      .prepare(`
        INSERT INTO maintenance_logs (
          equipment_id, work_order_no, type, title, start_date, symptoms, actions_taken,
          condition_before, condition_after, technician_name, created_by, amo_status,
          technician_user_id, technician_license_no, is_locked
        ) VALUES (?, ?, 'CORRECTIVE', ?, ?, ?, ?, 'FAULT', 'MAINTENANCE', ?, ?, 'OPEN', ?, ?, 0)
      `)
      .run(
        t.equipment_id,
        woNo,
        `[Tiket ${t.ticket_no}] ${t.title}`,
        nowIso,
        `Dilaporkan ${t.reported_by} (${t.reporter_unit}): ${t.description}`,
        String(req.body?.initial_action || 'Sedang dilakukan diagnosa & perbaikan sesuai tiket gangguan ATC.').trim(),
        req.user.full_name,
        req.user.id,
        req.user.id,
        req.user.atsep_license_no || ''
      );

    db.prepare(`
      UPDATE trouble_tickets
      SET status = 'IN_REPAIR', linked_maintenance_id = ?, responded_at = COALESCE(responded_at, ?),
          response_minutes = COALESCE(response_minutes, ?), assigned_to = COALESCE(NULLIF(assigned_to, ''), ?)
      WHERE id = ?
    `).run(info.lastInsertRowid, nowIso, respMin, req.user.full_name, id);

    db.exec('COMMIT');
    res.status(201).json({
      message: `Work Order ${woNo} berhasil dibuat & ditautkan ke tiket ${t.ticket_no}.`,
      work_order_id: info.lastInsertRowid,
      work_order_no: woNo,
    });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// POST /api/operations/tickets/:id/resolve (Resolve & confirm back to ATC)
router.post('/tickets/:id/resolve', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM trouble_tickets WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) return res.status(403).json({ error: 'Akses ditolak.' });

  const notes = String(req.body?.resolution_notes || '').trim();
  if (!notes) return res.status(400).json({ error: 'Catatan penyelesaian & konfirmasi ke ATC wajib diisi.' });
  const nowIso = new Date().toISOString().slice(0, 16);
  const respMin = existing.response_minutes ?? diffMinutes(existing.reported_at, nowIso);
  const resMin = diffMinutes(existing.reported_at, nowIso);
  const nextStatus = req.body?.close_ticket ? 'CLOSED' : 'RESOLVED';

  db.prepare(`
    UPDATE trouble_tickets
    SET status = ?, responded_at = COALESCE(responded_at, ?), resolved_at = ?,
        response_minutes = ?, resolution_minutes = ?, resolution_notes = ?
    WHERE id = ?
  `).run(nextStatus, nowIso, nowIso, respMin, resMin, notes, id);

  logAudit(req, {
    branchId: existing.branch_id,
    action: 'TICKET_RESOLVE',
    entityType: 'trouble_ticket',
    entityId: id,
    entityCode: existing.ticket_no,
    summary: `Menyelesaikan tiket ${existing.ticket_no} (${nextStatus}, MTTR: ${resMin ?? 0} mnt): "${notes}"`,
  });

  res.json({ message: `Tiket ${existing.ticket_no} ditandai ${nextStatus}.`, ticket: db.prepare('SELECT * FROM trouble_tickets WHERE id = ?').get(id) });
});

export default router;

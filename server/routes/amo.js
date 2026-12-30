import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { hasBranchAccess, resolveBranchScope, resolveTargetBranchId } from '../tenant.js';
import { logAudit } from '../audit.js';

const router = express.Router();

const ICAO_SLA_TARGET = 99.9;

function canVerifyQa(user) {
  if (!user) return false;
  return ['hq_admin', 'branch_admin', 'branch_lead'].includes(user.role) || Number(user.inspector_auth) === 1;
}

function daysFromToday(dateStr) {
  if (!dateStr) return null;
  const d = new Date(String(dateStr).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function enrichFlightCal(row) {
  const days = daysFromToday(row.next_due_date);
  let due_status = 'ON_TRACK';
  if (days !== null) {
    if (days < 0) due_status = 'OVERDUE';
    else if (days <= 30) due_status = 'DUE_SOON';
  }
  return { ...row, days_remaining: days, due_status };
}

function enrichNcr(row) {
  const days = daysFromToday(row.due_date);
  const is_overdue = row.status !== 'CLOSED' && days !== null && days < 0;
  return { ...row, days_remaining: days, is_overdue };
}

// ==================== 1. ICAO ANNEX 10 RELIABILITY (AVAILABILITY, MTBF, MTTR, NOTAM) ====================

// GET /api/amo/reliability?days=90
router.get('/reliability', requireAuth, (req, res) => {
  const periodDays = Math.min(730, Math.max(7, Number(req.query.days) || 90));
  const branchScope = resolveBranchScope(req);
  const sinceDate = new Date(Date.now() - periodDays * 86400000).toISOString().slice(0, 10);
  const periodMinutesPerEq = periodDays * 24 * 60;

  const eqWhere = branchScope ? "WHERE e.status != 'DECOMMISSIONED' AND e.branch_id = ?" : "WHERE e.status != 'DECOMMISSIONED'";
  const eqParams = branchScope ? [branchScope] : [];

  const equipmentRows = db
    .prepare(`
      SELECT e.id, e.code, e.name, e.category, e.status, e.branch_id, e.location,
             b.code AS branch_code, b.name AS branch_name
      FROM equipment e
      LEFT JOIN branches b ON b.id = e.branch_id
      ${eqWhere}
      ORDER BY e.code ASC
    `)
    .all(...eqParams);

  const maintWhere = branchScope
    ? 'WHERE substr(m.start_date, 1, 10) >= ? AND e.branch_id = ?'
    : 'WHERE substr(m.start_date, 1, 10) >= ?';
  const maintParams = branchScope ? [sinceDate, branchScope] : [sinceDate];

  const logs = db
    .prepare(`
      SELECT m.id, m.equipment_id, m.work_order_no, m.type, m.title, m.start_date, m.end_date,
             m.downtime_minutes, m.condition_after, m.notam_number, m.amo_status, m.technician_name,
             e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category,
             e.branch_id, b.code AS branch_code, b.name AS branch_name
      FROM maintenance_logs m
      JOIN equipment e ON e.id = m.equipment_id
      LEFT JOIN branches b ON b.id = e.branch_id
      ${maintWhere}
      ORDER BY m.start_date DESC
    `)
    .all(...maintParams);

  // Aggregate per equipment
  const statsByEq = new Map();
  for (const l of logs) {
    const cur = statsByEq.get(l.equipment_id) || { downtime: 0, failures: 0, totalLogs: 0, notams: 0 };
    const dt = Math.max(0, Number(l.downtime_minutes) || 0);
    cur.downtime += dt;
    cur.totalLogs += 1;
    if (l.type === 'CORRECTIVE' || dt > 0) cur.failures += 1;
    if (l.notam_number && String(l.notam_number).trim()) cur.notams += 1;
    statsByEq.set(l.equipment_id, cur);
  }

  let totalDowntimeMin = 0;
  let totalFailures = 0;

  const perEquipment = equipmentRows.map((eq) => {
    const st = statsByEq.get(eq.id) || { downtime: 0, failures: 0, totalLogs: 0, notams: 0 };
    totalDowntimeMin += st.downtime;
    totalFailures += st.failures;

    const availPct = Math.max(0, ((periodMinutesPerEq - st.downtime) / periodMinutesPerEq) * 100);
    const operatingHours = Math.max(0, (periodMinutesPerEq - st.downtime) / 60);
    const mtbfHours = st.failures > 0 ? Math.round((operatingHours / st.failures) * 10) / 10 : null;
    const mttrMinutes = st.failures > 0 ? Math.round((st.downtime / st.failures) * 10) / 10 : 0;

    return {
      ...eq,
      downtime_minutes: st.downtime,
      failure_count: st.failures,
      log_count: st.totalLogs,
      notam_count: st.notams,
      availability_pct: Number(availPct.toFixed(3)),
      meets_sla: availPct >= ICAO_SLA_TARGET,
      mtbf_hours: mtbfHours,
      mttr_minutes: mttrMinutes,
    };
  });

  // Sort worst availability / highest downtime first
  perEquipment.sort((a, b) => a.availability_pct - b.availability_pct || b.failure_count - a.failure_count);

  // Aggregate per category
  const catMap = new Map();
  for (const eq of perEquipment) {
    const cur = catMap.get(eq.category) || { category: eq.category, eq_count: 0, downtime: 0, failures: 0 };
    cur.eq_count += 1;
    cur.downtime += eq.downtime_minutes;
    cur.failures += eq.failure_count;
    catMap.set(eq.category, cur);
  }
  const byCategory = Array.from(catMap.values()).map((c) => {
    const totalMin = c.eq_count * periodMinutesPerEq || 1;
    const avail = Math.max(0, ((totalMin - c.downtime) / totalMin) * 100);
    const opHrs = Math.max(0, (totalMin - c.downtime) / 60);
    return {
      category: c.category,
      equipment_count: c.eq_count,
      downtime_minutes: c.downtime,
      failure_count: c.failures,
      availability_pct: Number(avail.toFixed(3)),
      meets_sla: avail >= ICAO_SLA_TARGET,
      mtbf_hours: c.failures > 0 ? Number((opHrs / c.failures).toFixed(1)) : null,
      mttr_minutes: c.failures > 0 ? Number((c.downtime / c.failures).toFixed(1)) : 0,
    };
  });

  // Aggregate per branch
  const brMap = new Map();
  for (const eq of perEquipment) {
    const key = eq.branch_code || 'HQ';
    const cur = brMap.get(key) || {
      branch_id: eq.branch_id,
      branch_code: key,
      branch_name: eq.branch_name || 'Kantor Pusat',
      eq_count: 0,
      downtime: 0,
      failures: 0,
    };
    cur.eq_count += 1;
    cur.downtime += eq.downtime_minutes;
    cur.failures += eq.failure_count;
    brMap.set(key, cur);
  }
  const byBranch = Array.from(brMap.values())
    .map((b) => {
      const totalMin = b.eq_count * periodMinutesPerEq || 1;
      const avail = Math.max(0, ((totalMin - b.downtime) / totalMin) * 100);
      const opHrs = Math.max(0, (totalMin - b.downtime) / 60);
      return {
        ...b,
        equipment_count: b.eq_count,
        downtime_minutes: b.downtime,
        failure_count: b.failures,
        availability_pct: Number(avail.toFixed(3)),
        meets_sla: avail >= ICAO_SLA_TARGET,
        mtbf_hours: b.failures > 0 ? Number((opHrs / b.failures).toFixed(1)) : null,
        mttr_minutes: b.failures > 0 ? Number((b.downtime / b.failures).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => a.availability_pct - b.availability_pct);

  const fleetTotalMinutes = Math.max(1, perEquipment.length * periodMinutesPerEq);
  const fleetAvail = Math.max(0, ((fleetTotalMinutes - totalDowntimeMin) / fleetTotalMinutes) * 100);
  const fleetOpHours = Math.max(0, (fleetTotalMinutes - totalDowntimeMin) / 60);

  const notamAndOutages = logs
    .filter((l) => (l.notam_number && String(l.notam_number).trim()) || Number(l.downtime_minutes) > 0)
    .slice(0, 20);

  res.json({
    period_days: periodDays,
    since_date: sinceDate,
    sla_target_pct: ICAO_SLA_TARGET,
    summary: {
      equipment_count: perEquipment.length,
      fleet_availability_pct: Number(fleetAvail.toFixed(3)),
      meets_sla: fleetAvail >= ICAO_SLA_TARGET,
      below_sla_equipment: perEquipment.filter((e) => !e.meets_sla).length,
      total_downtime_minutes: totalDowntimeMin,
      total_failures: totalFailures,
      avg_mtbf_hours: totalFailures > 0 ? Number((fleetOpHours / totalFailures).toFixed(1)) : null,
      avg_mttr_minutes: totalFailures > 0 ? Number((totalDowntimeMin / totalFailures).toFixed(1)) : 0,
      notam_count: logs.filter((l) => l.notam_number && String(l.notam_number).trim()).length,
    },
    by_branch: byBranch,
    by_category: byCategory,
    per_equipment: perEquipment,
    notam_outages: notamAndOutages,
  });
});

// ==================== 2. FLIGHT CALIBRATION & GROUND CHECK (ICAO DOC 8071) ====================

// GET /api/amo/flight-calibrations
router.get('/flight-calibrations', requireAuth, (req, res) => {
  const { search = '', result = '', due_status = '' } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('fc.branch_id = ?');
    params.push(branchScope);
  }
  if (search) {
    conditions.push('(e.code LIKE ? OR e.name LIKE ? OR fc.report_number LIKE ? OR fc.aircraft_reg LIKE ? OR fc.key_parameters LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q);
  }
  if (result && result !== 'ALL') {
    conditions.push('fc.result = ?');
    params.push(result);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const allRows = db
    .prepare(`
      SELECT fc.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category,
             e.location AS equipment_location, b.code AS branch_code, b.name AS branch_name
      FROM flight_calibrations fc
      JOIN equipment e ON e.id = fc.equipment_id
      LEFT JOIN branches b ON b.id = fc.branch_id
      ${where}
      ORDER BY fc.next_due_date ASC, fc.cal_date DESC
    `)
    .all(...params)
    .map(enrichFlightCal);

  const summary = {
    total: allRows.length,
    unrestricted: allRows.filter((r) => r.result === 'UNRESTRICTED').length,
    restricted: allRows.filter((r) => r.result === 'RESTRICTED' || r.result === 'UNUSABLE').length,
    due_soon: allRows.filter((r) => r.due_status === 'DUE_SOON').length,
    overdue: allRows.filter((r) => r.due_status === 'OVERDUE').length,
  };

  const items = due_status && due_status !== 'ALL' ? allRows.filter((r) => r.due_status === due_status) : allRows;
  res.json({ items, summary });
});

// POST /api/amo/flight-calibrations
router.post('/flight-calibrations', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.equipment_id || !b.cal_date || !b.next_due_date) {
    return res.status(400).json({ error: 'Peralatan, tanggal kalibrasi, dan jadwal jatuh tempo berikutnya wajib diisi.' });
  }
  const eq = db.prepare('SELECT id, branch_id, code, name FROM equipment WHERE id = ?').get(Number(b.equipment_id));
  if (!eq) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  if (!hasBranchAccess(req, eq.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mencatat kalibrasi pada peralatan milik cabang lain.' });
  }

  const info = db
    .prepare(`
      INSERT INTO flight_calibrations (
        branch_id, equipment_id, cal_type, cal_date, next_due_date, interval_days,
        aircraft_reg, inspector_agency, report_number, result, key_parameters, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      eq.branch_id,
      eq.id,
      b.cal_type || 'FLIGHT_CHECK',
      b.cal_date,
      b.next_due_date,
      Math.max(1, Number(b.interval_days) || 180),
      String(b.aircraft_reg || '').trim(),
      String(b.inspector_agency || 'Balai Kalibrasi Fasilitas Penerbangan (BKFP)').trim(),
      String(b.report_number || '').trim(),
      b.result || 'UNRESTRICTED',
      String(b.key_parameters || '').trim(),
      String(b.notes || '').trim(),
      req.user.id
    );

  const created = enrichFlightCal(
    db
      .prepare(`
        SELECT fc.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category
        FROM flight_calibrations fc JOIN equipment e ON e.id = fc.equipment_id WHERE fc.id = ?
      `)
      .get(info.lastInsertRowid)
  );

  logAudit(req, {
    branchId: eq.branch_id,
    action: 'CREATE',
    entityType: 'flight_calibration',
    entityId: created.id,
    entityCode: created.report_number || eq.code,
    summary: `Mencatat ${created.cal_type} pada ${eq.code} (${created.result}) — Berlaku s/d ${created.next_due_date}.`,
    after: { equipment_code: eq.code, cal_type: created.cal_type, result: created.result, report_number: created.report_number, next_due_date: created.next_due_date },
  });

  res.status(201).json(created);
});

// PUT /api/amo/flight-calibrations/:id
router.put('/flight-calibrations/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM flight_calibrations WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Data kalibrasi penerbangan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengubah data cabang lain.' });
  }
  const b = req.body || {};
  db.prepare(`
    UPDATE flight_calibrations SET
      cal_type = ?, cal_date = ?, next_due_date = ?, interval_days = ?,
      aircraft_reg = ?, inspector_agency = ?, report_number = ?, result = ?,
      key_parameters = ?, notes = ?
    WHERE id = ?
  `).run(
    b.cal_type ?? existing.cal_type,
    b.cal_date ?? existing.cal_date,
    b.next_due_date ?? existing.next_due_date,
    b.interval_days !== undefined ? Math.max(1, Number(b.interval_days) || 180) : existing.interval_days,
    b.aircraft_reg ?? existing.aircraft_reg,
    b.inspector_agency ?? existing.inspector_agency,
    b.report_number ?? existing.report_number,
    b.result ?? existing.result,
    b.key_parameters ?? existing.key_parameters,
    b.notes ?? existing.notes,
    id
  );
  const updated = enrichFlightCal(db.prepare('SELECT * FROM flight_calibrations WHERE id = ?').get(id));
  res.json(updated);
});

// DELETE /api/amo/flight-calibrations/:id
router.delete('/flight-calibrations/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM flight_calibrations WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Data kalibrasi tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menghapus data cabang lain.' });
  }
  db.prepare('DELETE FROM flight_calibrations WHERE id = ?').run(id);
  res.json({ message: 'Data kalibrasi berhasil dihapus.' });
});

// ==================== 3. QUALITY ASSURANCE: NCR & CAPA ====================

// GET /api/amo/ncr
router.get('/ncr', requireAuth, (req, res) => {
  const { search = '', status = '', severity = '' } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('n.branch_id = ?');
    params.push(branchScope);
  }
  if (search) {
    conditions.push('(n.ncr_no LIKE ? OR n.title LIKE ? OR n.finding_description LIKE ? OR n.pic_name LIKE ? OR n.regulatory_ref LIKE ? OR e.code LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q);
  }
  if (severity && severity !== 'ALL') {
    conditions.push('n.severity = ?');
    params.push(severity);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const allRows = db
    .prepare(`
      SELECT n.*, e.code AS equipment_code, e.name AS equipment_name,
             b.code AS branch_code, b.name AS branch_name
      FROM ncr_capa n
      LEFT JOIN equipment e ON e.id = n.equipment_id
      LEFT JOIN branches b ON b.id = n.branch_id
      ${where}
      ORDER BY (CASE n.status WHEN 'OPEN' THEN 0 WHEN 'IN_PROGRESS' THEN 1 WHEN 'VERIFICATION' THEN 2 ELSE 3 END), n.id DESC
    `)
    .all(...params)
    .map(enrichNcr);

  const summary = {
    total: allRows.length,
    open: allRows.filter((r) => r.status === 'OPEN').length,
    in_progress: allRows.filter((r) => r.status === 'IN_PROGRESS').length,
    verification: allRows.filter((r) => r.status === 'VERIFICATION').length,
    closed: allRows.filter((r) => r.status === 'CLOSED').length,
    major_active: allRows.filter((r) => r.severity === 'MAJOR' && r.status !== 'CLOSED').length,
    overdue: allRows.filter((r) => r.is_overdue).length,
  };

  const items = status && status !== 'ALL' ? allRows.filter((r) => r.status === status) : allRows;
  res.json({ items, summary });
});

// POST /api/amo/ncr
router.post('/ncr', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.title || !b.finding_description) {
    return res.status(400).json({ error: 'Judul temuan dan deskripsi ketidaksesuaian (NCR) wajib diisi.' });
  }
  let targetBranchId = resolveTargetBranchId(req, b.branch_id);
  let eqId = b.equipment_id ? Number(b.equipment_id) : null;
  if (eqId) {
    const eq = db.prepare('SELECT id, branch_id FROM equipment WHERE id = ?').get(eqId);
    if (eq) {
      if (!hasBranchAccess(req, eq.branch_id)) {
        return res.status(403).json({ error: 'Tidak dapat membuat NCR pada peralatan cabang lain.' });
      }
      targetBranchId = eq.branch_id;
    }
  }
  if (!targetBranchId) {
    targetBranchId = db.prepare('SELECT id FROM branches ORDER BY id ASC LIMIT 1').get()?.id || null;
  }
  const brCode = targetBranchId ? db.prepare('SELECT code FROM branches WHERE id = ?').get(targetBranchId)?.code || 'HQ' : 'HQ';
  const year = new Date().getFullYear();
  const nextSeq = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM ncr_capa').get().n;
  const ncrNo = String(b.ncr_no || '').trim() || `NCR-${brCode}-${year}-${String(nextSeq).padStart(3, '0')}`;

  try {
    const info = db
      .prepare(`
        INSERT INTO ncr_capa (
          branch_id, equipment_id, ncr_no, source, severity, title, finding_description,
          regulatory_ref, root_cause, corrective_action, preventive_action,
          pic_name, due_date, status, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        targetBranchId,
        eqId,
        ncrNo,
        b.source || 'INTERNAL_AUDIT',
        b.severity || 'MINOR',
        String(b.title).trim(),
        String(b.finding_description).trim(),
        String(b.regulatory_ref || '').trim(),
        String(b.root_cause || '').trim(),
        String(b.corrective_action || '').trim(),
        String(b.preventive_action || '').trim(),
        String(b.pic_name || '').trim(),
        b.due_date || null,
        ['OPEN', 'IN_PROGRESS', 'VERIFICATION'].includes(b.status) ? b.status : 'OPEN',
        req.user.id
      );

    const created = enrichNcr(db.prepare('SELECT * FROM ncr_capa WHERE id = ?').get(info.lastInsertRowid));
    logAudit(req, {
      branchId: targetBranchId,
      branchCode: brCode,
      action: 'CREATE',
      entityType: 'ncr_capa',
      entityId: created.id,
      entityCode: created.ncr_no,
      summary: `Menerbitkan temuan QA ${created.ncr_no} [${created.severity}]: ${created.title}`,
      after: { ncr_no: created.ncr_no, severity: created.severity, source: created.source, status: created.status },
    });
    res.status(201).json(created);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Nomor NCR "${ncrNo}" sudah digunakan.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/amo/ncr/:id (Update CAPA progress / root cause / submit for QA verification)
router.put('/ncr/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM ncr_capa WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Temuan NCR tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengubah NCR milik cabang lain.' });
  }
  if (existing.status === 'CLOSED') {
    return res.status(423).json({ error: `NCR ${existing.ncr_no} sudah berstatus CLOSED dan terkunci untuk audit.` });
  }
  const b = req.body || {};
  const nextStatus = ['OPEN', 'IN_PROGRESS', 'VERIFICATION'].includes(b.status) ? b.status : existing.status;

  db.prepare(`
    UPDATE ncr_capa SET
      source = ?, severity = ?, title = ?, finding_description = ?, regulatory_ref = ?,
      root_cause = ?, corrective_action = ?, preventive_action = ?, pic_name = ?,
      due_date = ?, status = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    b.source ?? existing.source,
    b.severity ?? existing.severity,
    b.title !== undefined ? String(b.title).trim() : existing.title,
    b.finding_description !== undefined ? String(b.finding_description).trim() : existing.finding_description,
    b.regulatory_ref ?? existing.regulatory_ref,
    b.root_cause ?? existing.root_cause,
    b.corrective_action ?? existing.corrective_action,
    b.preventive_action ?? existing.preventive_action,
    b.pic_name ?? existing.pic_name,
    b.due_date !== undefined ? (b.due_date || null) : existing.due_date,
    nextStatus,
    id
  );
  const updated = enrichNcr(db.prepare('SELECT * FROM ncr_capa WHERE id = ?').get(id));
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'UPDATE',
    entityType: 'ncr_capa',
    entityId: id,
    entityCode: updated.ncr_no,
    summary: `Memperbarui CAPA ${updated.ncr_no} — status: ${existing.status} → ${updated.status}.`,
    before: { status: existing.status, corrective_action: existing.corrective_action },
    after: { status: updated.status, corrective_action: updated.corrective_action, preventive_action: updated.preventive_action },
  });
  res.json(updated);
});

// POST /api/amo/ncr/:id/close (QA / Certifying Inspector verifies CAPA & closes NCR permanently)
router.post('/ncr/:id/close', requireAuth, (req, res) => {
  if (!canVerifyQa(req.user)) {
    return res.status(403).json({ error: 'Hanya QA / Certifying Inspector / Pimpinan / Admin yang dapat menutup NCR.' });
  }
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM ncr_capa WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Temuan NCR tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat memverifikasi NCR milik cabang lain.' });
  }
  if (existing.status === 'CLOSED') {
    return res.status(409).json({ error: `NCR ${existing.ncr_no} sudah ditutup.` });
  }
  const verificationNotes = String(req.body?.verification_notes || '').trim();
  if (!verificationNotes) {
    return res.status(400).json({ error: 'Catatan hasil verifikasi efektivitas CAPA wajib diisi sebelum menutup NCR.' });
  }

  const nowIso = new Date().toISOString().slice(0, 19).replace('T', ' ');
  db.prepare(`
    UPDATE ncr_capa
    SET status = 'CLOSED', closed_by = ?, closed_at = ?, verification_notes = ?,
        updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(req.user.full_name, nowIso, verificationNotes, id);

  const closed = enrichNcr(db.prepare('SELECT * FROM ncr_capa WHERE id = ?').get(id));
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'NCR_CLOSE',
    entityType: 'ncr_capa',
    entityId: id,
    entityCode: closed.ncr_no,
    summary: `Menutup temuan QA ${closed.ncr_no} (${closed.severity}) oleh ${req.user.full_name}: "${verificationNotes}"`,
    before: { status: existing.status },
    after: { status: 'CLOSED', closed_by: req.user.full_name, verification_notes: verificationNotes },
  });
  res.json({ message: `Temuan ${closed.ncr_no} berhasil diverifikasi & ditutup (CLOSED).`, ncr: closed });
});

// DELETE /api/amo/ncr/:id
router.delete('/ncr/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM ncr_capa WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Temuan NCR tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menghapus NCR milik cabang lain.' });
  }
  if (existing.status === 'CLOSED') {
    return res.status(423).json({ error: 'NCR yang sudah CLOSED terkunci untuk keperluan audit dan tidak dapat dihapus.' });
  }
  db.prepare('DELETE FROM ncr_capa WHERE id = ?').run(id);
  res.json({ message: 'Temuan NCR dihapus.' });
});

export default router;

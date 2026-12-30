import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { calcNextServiceDue } from '../durability.js';
import { hasBranchAccess, resolveBranchScope } from '../tenant.js';
import { logAudit } from '../audit.js';
import { enrichToolCalibration } from './tools.js';
import { dispatchAlertAsync } from '../notify.js';

const router = express.Router();

function safeParseJsonArr(str) {
  try {
    const v = JSON.parse(str || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function resolveAndValidateToolsUsed(toolIds) {
  if (!Array.isArray(toolIds) || toolIds.length === 0) return { snapshots: [], error: null };
  const cleanIds = [...new Set(toolIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0))];
  const snapshots = [];
  for (const tid of cleanIds) {
    const raw = db.prepare('SELECT * FROM test_equipment WHERE id = ?').get(tid);
    if (!raw) continue;
    const tool = enrichToolCalibration(raw);
    if (tool.cal_status === 'EXPIRED') {
      return {
        snapshots: [],
        error: `Standar AMO: Alat ukur "${tool.tool_code} — ${tool.name}" telah EXPIRED kalibrasi (${tool.next_cal_due}) dan dilarang digunakan! Lakukan kalibrasi ulang terlebih dahulu.`,
      };
    }
    if (tool.cal_status === 'OUT_OF_SERVICE' || tool.cal_status === 'IN_CALIBRATION') {
      return {
        snapshots: [],
        error: `Standar AMO: Alat ukur "${tool.tool_code} — ${tool.name}" sedang berstatus ${tool.cal_status} dan tidak dapat digunakan.`,
      };
    }
    snapshots.push({
      id: tool.id,
      tool_code: tool.tool_code,
      name: tool.name,
      serial_number: tool.serial_number || '',
      cert_number: tool.cert_number || '',
      next_cal_due: tool.next_cal_due || '',
    });
  }
  return { snapshots, error: null };
}

function sanitizeTaskMeasurements(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r && String(r.param || '').trim())
    .map((r) => ({
      param: String(r.param || '').trim(),
      unit: String(r.unit || '').trim(),
      tolerance: String(r.tolerance || '').trim(),
      as_found: String(r.as_found ?? '').trim(),
      as_left: String(r.as_left ?? '').trim(),
      result: ['PASS', 'FAIL', 'NA'].includes(String(r.result || '').toUpperCase())
        ? String(r.result).toUpperCase()
        : 'PASS',
    }));
}

function canInspectAmo(user) {
  if (!user) return false;
  return (
    ['hq_admin', 'branch_admin', 'branch_lead'].includes(user.role) ||
    Number(user.inspector_auth) === 1
  );
}

function checkAtsepWarnings(user, equipmentCategory) {
  const warnings = [];
  if (!user) return warnings;
  if (!user.atsep_license_no) {
    warnings.push(`Teknisi (${user.full_name}) belum memiliki Nomor Lisensi ATSEP di profilnya.`);
    return warnings;
  }
  if (user.atsep_valid_until) {
    const exp = new Date(String(user.atsep_valid_until).slice(0, 10) + 'T00:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (!Number.isNaN(exp.getTime()) && exp < today) {
      warnings.push(`Lisensi ATSEP (${user.atsep_license_no}) telah kedaluwarsa sejak ${user.atsep_valid_until}.`);
    }
  }
  const ratings = String(user.atsep_ratings || '')
    .split(',')
    .map((r) => r.trim().toUpperCase())
    .filter(Boolean);
  if (ratings.length > 0 && equipmentCategory && !ratings.includes(String(equipmentCategory).toUpperCase())) {
    warnings.push(`Rating ATSEP teknisi (${ratings.join(', ')}) belum mencakup kategori alat ${equipmentCategory}.`);
  }
  return warnings;
}

function addDaysStr(dateStr, days) {
  const d = new Date(dateStr.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + Number(days || 30));
  return d.toISOString().slice(0, 10);
}

// GET /api/maintenance (Tenant-scoped + server-side pagination + AMO status filter)
router.get('/', requireAuth, (req, res) => {
  const { search = '', type = '', category = '', amo_status = '', equipment_id = '', date_from = '', date_to = '', page, limit } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('e.branch_id = ?');
    params.push(branchScope);
  }

  if (search) {
    conditions.push('(m.title LIKE ? OR m.work_order_no LIKE ? OR m.rts_cert_no LIKE ? OR m.actions_taken LIKE ? OR m.technician_name LIKE ? OR e.code LIKE ? OR e.name LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q, q);
  }
  if (type && type !== 'ALL') {
    conditions.push('m.type = ?');
    params.push(type);
  }
  if (category && category !== 'ALL') {
    conditions.push('e.category = ?');
    params.push(category);
  }
  if (amo_status && amo_status !== 'ALL') {
    conditions.push('m.amo_status = ?');
    params.push(amo_status);
  }
  if (equipment_id) {
    conditions.push('m.equipment_id = ?');
    params.push(Number(equipment_id));
  }
  if (date_from) {
    conditions.push('substr(m.start_date, 1, 10) >= ?');
    params.push(date_from);
  }
  if (date_to) {
    conditions.push('substr(m.start_date, 1, 10) <= ?');
    params.push(date_to);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const isPaginated = page !== undefined || limit !== undefined;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(200, Math.max(5, Number(limit) || 25));
  const offset = (pageNum - 1) * limitNum;

  const total = db.prepare(`
    SELECT COUNT(*) AS c
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    ${where}
  `).get(...params).c;

  const baseSelect = `
    SELECT
      m.*,
      e.code AS equipment_code,
      e.name AS equipment_name,
      e.category AS equipment_category,
      e.location AS equipment_location,
      b.code AS branch_code,
      b.name AS branch_name
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    ${where}
    ORDER BY m.start_date DESC, m.id DESC
  `;

  const rows = isPaginated
    ? db.prepare(`${baseSelect} LIMIT ? OFFSET ?`).all(...params, limitNum, offset)
    : db.prepare(baseSelect).all(...params);

  // Batch-load replaced parts ONLY for the visible rows
  const partsByMaint = new Map();
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(',');
    const reps = db.prepare(`
      SELECT id, maintenance_id, part_name, part_brand, part_number, quantity, unit,
             old_serial_number, new_serial_number, reason, old_part_disposition
      FROM part_replacements
      WHERE maintenance_id IN (${placeholders})
      ORDER BY id ASC
    `).all(...ids);
    for (const rp of reps) {
      if (!partsByMaint.has(rp.maintenance_id)) partsByMaint.set(rp.maintenance_id, []);
      partsByMaint.get(rp.maintenance_id).push(rp);
    }
  }

  const enriched = rows.map((r) => {
    const rpList = partsByMaint.get(r.id) || [];
    return {
      ...r,
      replaced_parts: rpList,
      parts_replaced_count: rpList.length,
      tools_used: safeParseJsonArr(r.tools_used_json),
      task_measurements: safeParseJsonArr(r.task_measurements_json),
    };
  });

  if (isPaginated) {
    const scopeWhere = branchScope ? 'WHERE e.branch_id = ?' : '';
    const scopeParams = branchScope ? [branchScope] : [];
    const amoCounts = db.prepare(`
      SELECT
        SUM(CASE WHEN m.amo_status = 'OPEN' THEN 1 ELSE 0 END) AS open_count,
        SUM(CASE WHEN m.amo_status = 'PENDING_INSPECTION' THEN 1 ELSE 0 END) AS pending_inspection_count,
        SUM(CASE WHEN m.amo_status = 'RELEASED' THEN 1 ELSE 0 END) AS released_count,
        SUM(CASE WHEN m.amo_status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_count
      FROM maintenance_logs m
      JOIN equipment e ON e.id = m.equipment_id
      ${scopeWhere}
    `).get(...scopeParams);

    return res.json({
      items: enriched,
      total,
      page: pageNum,
      limit: limitNum,
      total_pages: Math.max(1, Math.ceil(total / limitNum)),
      amo_counts: {
        open: Number(amoCounts?.open_count || 0),
        pending_inspection: Number(amoCounts?.pending_inspection_count || 0),
        released: Number(amoCounts?.released_count || 0),
        rejected: Number(amoCounts?.rejected_count || 0),
      },
    });
  }
  res.json(enriched);
});

// POST /api/maintenance
router.post('/', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.equipment_id || !b.type || !b.title || !b.start_date || !b.actions_taken) {
    return res.status(400).json({ error: 'Alat, jenis, judul, tanggal mulai, dan tindakan pemeliharaan wajib diisi.' });
  }

  const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(Number(b.equipment_id));
  if (!eq) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  if (!hasBranchAccess(req, eq.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mencatat pemeliharaan pada peralatan milik cabang lain.' });
  }

  const workOrderNo = b.work_order_no?.trim() || `WO-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
  const technicianName = b.technician_name?.trim() || req.user.full_name;
  const conditionBefore = b.condition_before || eq.status;
  const conditionAfter = b.condition_after || 'NORMAL';
  const requestedAmoStatus = ['OPEN', 'PENDING_INSPECTION'].includes(b.amo_status)
    ? b.amo_status
    : (!b.end_date && conditionAfter === 'FAULT' ? 'OPEN' : 'PENDING_INSPECTION');
  const techLicenseNo = String(b.technician_license_no || req.user.atsep_license_no || '').trim();
  const amoWarnings = checkAtsepWarnings(req.user, eq.category);

  // AMO Phase 2: Validate calibrated test equipment (blocks EXPIRED / OUT_OF_SERVICE tools!)
  const { snapshots: toolsUsed, error: toolErr } = resolveAndValidateToolsUsed(b.tools_used_ids);
  if (toolErr) {
    return res.status(400).json({ error: toolErr });
  }
  const taskMeasurements = sanitizeTaskMeasurements(b.task_measurements);
  const docReference = String(b.doc_reference || '').trim();

  // AMO Phase 2: Check that inline spare parts from inventory are SERVICEABLE (not QUARANTINE / UNSERVICEABLE)
  if (Array.isArray(b.part_replacements)) {
    for (const pr of b.part_replacements) {
      if (pr.spare_part_id) {
        const spCheck = db.prepare('SELECT part_code, name, amo_condition FROM spare_parts WHERE id = ?').get(Number(pr.spare_part_id));
        if (spCheck && spCheck.amo_condition && spCheck.amo_condition !== 'SERVICEABLE') {
          return res.status(400).json({
            error: `Standar AMO: Suku cadang "${spCheck.part_code} — ${spCheck.name}" masih berstatus ${spCheck.amo_condition} (bukan Tag Hijau / SERVICEABLE). Selesaikan Incoming Inspection di menu Spare Part terlebih dahulu.`,
          });
        }
      }
    }
  }

  try {
    db.exec('BEGIN');

    const info = db.prepare(`
      INSERT INTO maintenance_logs (
        equipment_id, schedule_id, work_order_no, type, title, start_date, end_date,
        downtime_minutes, symptoms, root_cause, actions_taken, measurements,
        condition_before, condition_after, technician_name, supervisor_name, cost, notes, created_by,
        amo_status, technician_user_id, technician_license_no, is_locked,
        doc_reference, tools_used_json, task_measurements_json, notam_number
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(
      Number(b.equipment_id),
      b.schedule_id ? Number(b.schedule_id) : null,
      workOrderNo,
      b.type,
      String(b.title).trim(),
      b.start_date,
      b.end_date || null,
      Number(b.downtime_minutes) || 0,
      b.symptoms || '',
      b.root_cause || '',
      String(b.actions_taken).trim(),
      b.measurements || '',
      conditionBefore,
      conditionAfter,
      technicianName,
      b.supervisor_name || '',
      Number(b.cost) || 0,
      b.notes || '',
      req.user.id,
      requestedAmoStatus,
      req.user.id,
      techLicenseNo,
      docReference,
      JSON.stringify(toolsUsed),
      JSON.stringify(taskMeasurements),
      String(b.notam_number || '').trim()
    );

    const maintId = info.lastInsertRowid;

    // Optionally update equipment status
    if (b.update_equipment_status !== false && ['NORMAL', 'DEGRADED', 'MAINTENANCE', 'FAULT'].includes(conditionAfter)) {
      db.prepare("UPDATE equipment SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
        .run(conditionAfter, Number(b.equipment_id));
    }

    // Optionally advance linked PM schedule
    if (b.schedule_id) {
      const sched = db.prepare('SELECT * FROM pm_schedules WHERE id = ?').get(Number(b.schedule_id));
      if (sched) {
        const doneDate = String(b.start_date).slice(0, 10);
        const nextDue = addDaysStr(doneDate, sched.interval_days);
        db.prepare('UPDATE pm_schedules SET last_done_date = ?, next_due_date = ? WHERE id = ?')
          .run(doneDate, nextDue, sched.id);
      }
    }

    // Optionally insert inline part replacements
    if (Array.isArray(b.part_replacements) && b.part_replacements.length > 0) {
      const repStmt = db.prepare(`
        INSERT INTO part_replacements (
          equipment_id, maintenance_id, spare_part_id, replacement_date, part_name, part_brand, part_number,
          quantity, unit, old_serial_number, new_serial_number, reason, old_part_disposition,
          unit_cost, expected_life_days, reminder_before_days, durability_notes, next_service_due,
          is_active_installed, technician_name, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      `);
      const moveStmt = db.prepare(`
        INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, reference_id, notes, created_by)
        VALUES (?, 'OUT', ?, 'REPLACEMENT', ?, ?, ?)
      `);

      for (const pr of b.part_replacements) {
        if (!pr.part_name && !pr.spare_part_id) continue;
        let partName = pr.part_name || '';
        let partBrand = pr.part_brand || '';
        let partNumber = pr.part_number || '';
        let unit = pr.unit || 'Unit';
        let unitCost = Number(pr.unit_cost) || 0;
        let expectedLifeDays = pr.expected_life_days !== undefined && pr.expected_life_days !== '' ? Math.max(0, Number(pr.expected_life_days) || 0) : null;
        let reminderBeforeDays = pr.reminder_before_days !== undefined && pr.reminder_before_days !== '' ? Math.max(1, Number(pr.reminder_before_days) || 30) : null;
        let durabilityNotes = pr.durability_notes || '';
        const qty = Math.max(1, Number(pr.quantity) || 1);
        const sparePartId = pr.spare_part_id ? Number(pr.spare_part_id) : null;

        if (sparePartId) {
          const sp = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(sparePartId);
          if (sp) {
            if (!partName) partName = sp.name;
            if (!partBrand) partBrand = sp.brand || '';
            if (!partNumber) partNumber = sp.part_number;
            if (!pr.unit) unit = sp.unit;
            if (!pr.unit_cost) unitCost = sp.unit_price;
            if (expectedLifeDays === null) expectedLifeDays = sp.expected_life_days || 0;
            if (reminderBeforeDays === null) reminderBeforeDays = sp.reminder_before_days || 30;
            if (!durabilityNotes) durabilityNotes = sp.durability_notes || '';
            const newQty = Math.max(0, sp.stock_qty - qty);
            db.prepare("UPDATE spare_parts SET stock_qty = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
              .run(newQty, sparePartId);
          }
        }

        const repDate = String(b.start_date).slice(0, 10);
        expectedLifeDays = expectedLifeDays ?? 0;
        reminderBeforeDays = reminderBeforeDays ?? 30;
        const nextDue = calcNextServiceDue(repDate, expectedLifeDays);

        const repInfo = repStmt.run(
          Number(b.equipment_id),
          maintId,
          sparePartId,
          repDate,
          partName,
          partBrand,
          partNumber,
          qty,
          unit,
          pr.old_serial_number || '',
          pr.new_serial_number || '',
          pr.reason || 'RUSAK',
          pr.old_part_disposition || 'DISIMPAN',
          unitCost,
          expectedLifeDays,
          reminderBeforeDays,
          durabilityNotes,
          nextDue,
          technicianName,
          pr.notes || '',
          req.user.id
        );

        if (sparePartId) {
          moveStmt.run(sparePartId, qty, repInfo.lastInsertRowid, `Pergantian part pada ${eq.code} (${workOrderNo})`, req.user.id);
        }
      }
    }

    db.exec('COMMIT');

    const created = db.prepare(`
      SELECT m.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category,
             b.code AS branch_code, b.name AS branch_name
      FROM maintenance_logs m
      JOIN equipment e ON e.id = m.equipment_id
      LEFT JOIN branches b ON b.id = e.branch_id
      WHERE m.id = ?
    `).get(maintId);

    logAudit(req, {
      branchId: eq.branch_id,
      action: 'CREATE',
      entityType: 'maintenance',
      entityId: maintId,
      entityCode: workOrderNo,
      summary: `Mencatat ${b.type} pada ${eq.code} (${workOrderNo}) — status AMO: ${requestedAmoStatus}.${amoWarnings.length ? ` [Catatan ATSEP: ${amoWarnings.join(' ')}]` : ''}`,
      after: { work_order_no: workOrderNo, equipment_code: eq.code, type: b.type, amo_status: requestedAmoStatus, technician_license_no: techLicenseNo },
    });

    if (conditionAfter === 'FAULT' || String(b.notam_number || '').trim()) {
      dispatchAlertAsync({
        event: String(b.notam_number || '').trim() ? 'NOTAM' : 'FAULT',
        severity: 'CRITICAL',
        branchCode: created.branch_code || 'HQ',
        title: `${conditionAfter === 'FAULT' ? 'GANGGUAN ALAT (FAULT)' : 'NOTAM DITERBITKAN'}: ${eq.code} — ${eq.name}`,
        detail: `WO: ${workOrderNo}${b.notam_number ? ` | NOTAM: ${b.notam_number}` : ''}\nPekerjaan: ${b.title}\nTeknisi: ${technicianName}`,
      });
    }

    res.status(201).json({
      ...created,
      tools_used: toolsUsed,
      task_measurements: taskMeasurements,
      amo_warnings: amoWarnings,
    });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/maintenance/:id (Blocked if RELEASED / locked per AMO standard!)
router.put('/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`
    SELECT m.*, e.branch_id, e.code AS equipment_code FROM maintenance_logs m JOIN equipment e ON e.id = m.equipment_id WHERE m.id = ?
  `).get(id);
  if (!existing) return res.status(404).json({ error: 'Log pemeliharaan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengubah log milik cabang lain.' });
  }
  if (Number(existing.is_locked) === 1 || existing.amo_status === 'RELEASED') {
    return res.status(423).json({
      error: `Work Order ${existing.work_order_no} sudah berstatus Return to Service (${existing.rts_cert_no || 'RTS'}) dan terkunci permanen sesuai standar AMO.`,
    });
  }

  const b = req.body || {};
  const nextAmoStatus =
    b.amo_status && ['OPEN', 'PENDING_INSPECTION'].includes(b.amo_status)
      ? b.amo_status
      : existing.amo_status === 'REJECTED'
        ? 'PENDING_INSPECTION'
        : existing.amo_status;

  db.prepare(`
    UPDATE maintenance_logs SET
      work_order_no = ?, type = ?, title = ?, start_date = ?, end_date = ?,
      downtime_minutes = ?, symptoms = ?, root_cause = ?, actions_taken = ?, measurements = ?,
      condition_before = ?, condition_after = ?, technician_name = ?, supervisor_name = ?,
      cost = ?, notes = ?, amo_status = ?, notam_number = ?
    WHERE id = ?
  `).run(
    b.work_order_no ?? existing.work_order_no,
    b.type ?? existing.type,
    b.title ?? existing.title,
    b.start_date ?? existing.start_date,
    b.end_date !== undefined ? (b.end_date || null) : existing.end_date,
    b.downtime_minutes !== undefined ? Number(b.downtime_minutes) || 0 : existing.downtime_minutes,
    b.symptoms ?? existing.symptoms,
    b.root_cause ?? existing.root_cause,
    b.actions_taken ?? existing.actions_taken,
    b.measurements ?? existing.measurements,
    b.condition_before ?? existing.condition_before,
    b.condition_after ?? existing.condition_after,
    b.technician_name ?? existing.technician_name,
    b.supervisor_name ?? existing.supervisor_name,
    b.cost !== undefined ? Number(b.cost) || 0 : existing.cost,
    b.notes ?? existing.notes,
    nextAmoStatus,
    b.notam_number !== undefined ? String(b.notam_number || '').trim() : (existing.notam_number || ''),
    id
  );

  if (b.update_equipment_status && b.condition_after && ['NORMAL', 'DEGRADED', 'MAINTENANCE', 'FAULT'].includes(b.condition_after)) {
    db.prepare("UPDATE equipment SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
      .run(b.condition_after, existing.equipment_id);
  }

  const updated = db.prepare(`
    SELECT m.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category,
           b.code AS branch_code, b.name AS branch_name
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE m.id = ?
  `).get(id);

  logAudit(req, {
    branchId: existing.branch_id,
    action: 'UPDATE',
    entityType: 'maintenance',
    entityId: id,
    entityCode: updated.work_order_no,
    summary: `Memperbarui log pemeliharaan ${updated.work_order_no} (${existing.equipment_code}) — status AMO: ${nextAmoStatus}.`,
    before: { title: existing.title, amo_status: existing.amo_status, condition_after: existing.condition_after, actions_taken: existing.actions_taken },
    after: { title: updated.title, amo_status: updated.amo_status, condition_after: updated.condition_after, actions_taken: updated.actions_taken },
  });

  res.json(updated);
});

// POST /api/maintenance/:id/release (AMO Dual Sign-Off — Return to Service & Permanent Lock)
router.post('/:id/release', requireAuth, (req, res) => {
  if (!canInspectAmo(req.user)) {
    return res.status(403).json({ error: 'Hanya Supervisor, Pimpinan Cabang, Admin, atau personel berkewenangan Inspector (Certifying Staff) yang dapat menerbitkan Return to Service (RTS).' });
  }
  const id = Number(req.params.id);
  const existing = db.prepare(`
    SELECT m.*, e.branch_id, e.code AS equipment_code, e.name AS equipment_name, b.code AS branch_code
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE m.id = ?
  `).get(id);
  if (!existing) return res.status(404).json({ error: 'Log pemeliharaan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat memverifikasi Work Order milik cabang lain.' });
  }
  if (Number(existing.is_locked) === 1 || existing.amo_status === 'RELEASED') {
    return res.status(409).json({ error: `Work Order ini sudah di-Release (${existing.rts_cert_no}).` });
  }
  // Separation of duties: technician who authored the WO cannot self-certify (except HQ Super Admin override)
  if (existing.created_by && Number(existing.created_by) === Number(req.user.id) && req.user.role !== 'hq_admin') {
    return res.status(403).json({
      error: 'Aturan Dual Sign-Off AMO: Pembuat log pemeliharaan tidak boleh mensertifikasi (RTS) pekerjaannya sendiri. Minta Supervisor/Inspektor lain untuk verifikasi.',
    });
  }

  const inspectionNotes = String(req.body?.inspection_notes || '').trim() || 'Diverifikasi & layak operasional (Return to Service) sesuai standar CASR 171 / ICAO Annex 10.';
  const brCode = existing.branch_code || 'HQ';
  const year = String(existing.start_date || '').slice(0, 4) || String(new Date().getFullYear());
  const rtsCertNo = `RTS-${brCode}-${year}-${String(id).padStart(4, '0')}`;
  const nowIso = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const inspectorLic = String(req.user.atsep_license_no || '').trim();

  db.prepare(`
    UPDATE maintenance_logs
    SET amo_status = 'RELEASED',
        rts_cert_no = ?,
        inspector_user_id = ?,
        inspector_name = ?,
        inspector_license_no = ?,
        supervisor_name = CASE WHEN supervisor_name = '' THEN ? ELSE supervisor_name END,
        inspected_at = ?,
        inspection_notes = ?,
        is_locked = 1
    WHERE id = ?
  `).run(rtsCertNo, req.user.id, req.user.full_name, inspectorLic, req.user.full_name, nowIso, inspectionNotes, id);

  if (req.body?.update_equipment_status !== false && ['NORMAL', 'DEGRADED', 'MAINTENANCE', 'FAULT'].includes(existing.condition_after)) {
    db.prepare("UPDATE equipment SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
      .run(existing.condition_after, existing.equipment_id);
  }

  const released = db.prepare(`
    SELECT m.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category,
           b.code AS branch_code, b.name AS branch_name
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE m.id = ?
  `).get(id);

  logAudit(req, {
    branchId: existing.branch_id,
    branchCode: brCode,
    action: 'RTS_RELEASE',
    entityType: 'maintenance',
    entityId: id,
    entityCode: rtsCertNo,
    summary: `Menerbitkan Return to Service (${rtsCertNo}) untuk ${existing.work_order_no} pada ${existing.equipment_code} oleh ${req.user.full_name}${inspectorLic ? ` (${inspectorLic})` : ''}. Log dikunci permanen.`,
    before: { amo_status: existing.amo_status, is_locked: existing.is_locked },
    after: { amo_status: 'RELEASED', rts_cert_no: rtsCertNo, inspector_name: req.user.full_name, inspector_license_no: inspectorLic, is_locked: 1 },
  });

  dispatchAlertAsync({
    event: 'RTS',
    severity: 'INFO',
    branchCode: brCode,
    title: `Return to Service (${rtsCertNo}): ${existing.equipment_code}`,
    detail: `WO: ${existing.work_order_no} | Disertifikasi oleh ${req.user.full_name}${inspectorLic ? ` (${inspectorLic})` : ''}`,
  });

  res.json({ message: `Sertifikat Return to Service (${rtsCertNo}) berhasil diterbitkan & log dikunci permanen.`, log: released });
});

// POST /api/maintenance/:id/reject (AMO Inspector returns WO for technician revision)
router.post('/:id/reject', requireAuth, (req, res) => {
  if (!canInspectAmo(req.user)) {
    return res.status(403).json({ error: 'Hanya Supervisor / Inspektor yang dapat mengembalikan Work Order untuk revisi.' });
  }
  const id = Number(req.params.id);
  const existing = db.prepare(`
    SELECT m.*, e.branch_id, e.code AS equipment_code, b.code AS branch_code
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE m.id = ?
  `).get(id);
  if (!existing) return res.status(404).json({ error: 'Log pemeliharaan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat memverifikasi Work Order milik cabang lain.' });
  }
  if (Number(existing.is_locked) === 1 || existing.amo_status === 'RELEASED') {
    return res.status(423).json({ error: 'Work Order yang sudah di-Release (RTS) terkunci permanen.' });
  }
  const inspectionNotes = String(req.body?.inspection_notes || '').trim();
  if (!inspectionNotes) {
    return res.status(400).json({ error: 'Alasan penolakan / catatan revisi wajib diisi.' });
  }

  const nowIso = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const inspectorLic = String(req.user.atsep_license_no || '').trim();

  db.prepare(`
    UPDATE maintenance_logs
    SET amo_status = 'REJECTED',
        inspector_user_id = ?,
        inspector_name = ?,
        inspector_license_no = ?,
        inspected_at = ?,
        inspection_notes = ?,
        is_locked = 0
    WHERE id = ?
  `).run(req.user.id, req.user.full_name, inspectorLic, nowIso, inspectionNotes, id);

  logAudit(req, {
    branchId: existing.branch_id,
    branchCode: existing.branch_code || '',
    action: 'RTS_REJECT',
    entityType: 'maintenance',
    entityId: id,
    entityCode: existing.work_order_no,
    summary: `Mengembalikan ${existing.work_order_no} (${existing.equipment_code}) untuk revisi oleh ${req.user.full_name}: "${inspectionNotes}"`,
    before: { amo_status: existing.amo_status },
    after: { amo_status: 'REJECTED', inspection_notes: inspectionNotes },
  });

  const updated = db.prepare(`
    SELECT m.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category,
           b.code AS branch_code, b.name AS branch_name
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE m.id = ?
  `).get(id);
  res.json({ message: 'Work Order dikembalikan ke teknisi untuk revisi.', log: updated });
});

// DELETE /api/maintenance/:id (Blocked if RELEASED / locked per AMO standard!)
router.delete('/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`
    SELECT m.*, e.branch_id, e.code AS equipment_code FROM maintenance_logs m JOIN equipment e ON e.id = m.equipment_id WHERE m.id = ?
  `).get(id);
  if (!existing) return res.status(404).json({ error: 'Log pemeliharaan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menghapus log milik cabang lain.' });
  }
  if (Number(existing.is_locked) === 1 || existing.amo_status === 'RELEASED') {
    return res.status(423).json({
      error: `Work Order ${existing.work_order_no} sudah berstatus Return to Service (${existing.rts_cert_no || 'RTS'}) dan tidak boleh dihapus sesuai standar audit AMO.`,
    });
  }
  db.prepare('DELETE FROM maintenance_logs WHERE id = ?').run(id);
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'DELETE',
    entityType: 'maintenance',
    entityId: id,
    entityCode: existing.work_order_no,
    summary: `Menghapus log pemeliharaan ${existing.work_order_no} (${existing.equipment_code}).`,
    before: { work_order_no: existing.work_order_no, title: existing.title, amo_status: existing.amo_status },
  });
  res.json({ message: 'Log pemeliharaan berhasil dihapus.' });
});

export default router;

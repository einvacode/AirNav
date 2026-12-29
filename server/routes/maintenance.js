import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { calcNextServiceDue } from '../durability.js';
import { hasBranchAccess, resolveBranchScope } from '../tenant.js';

const router = express.Router();

function addDaysStr(dateStr, days) {
  const d = new Date(dateStr.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + Number(days || 30));
  return d.toISOString().slice(0, 10);
}

// GET /api/maintenance (Tenant-scoped + server-side pagination)
router.get('/', requireAuth, (req, res) => {
  const { search = '', type = '', category = '', equipment_id = '', date_from = '', date_to = '', page, limit } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('e.branch_id = ?');
    params.push(branchScope);
  }

  if (search) {
    conditions.push('(m.title LIKE ? OR m.work_order_no LIKE ? OR m.actions_taken LIKE ? OR m.technician_name LIKE ? OR e.code LIKE ? OR e.name LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q);
  }
  if (type && type !== 'ALL') {
    conditions.push('m.type = ?');
    params.push(type);
  }
  if (category && category !== 'ALL') {
    conditions.push('e.category = ?');
    params.push(category);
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
    return { ...r, replaced_parts: rpList, parts_replaced_count: rpList.length };
  });

  if (isPaginated) {
    return res.json({
      items: enriched,
      total,
      page: pageNum,
      limit: limitNum,
      total_pages: Math.max(1, Math.ceil(total / limitNum)),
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

  try {
    db.exec('BEGIN');

    const info = db.prepare(`
      INSERT INTO maintenance_logs (
        equipment_id, schedule_id, work_order_no, type, title, start_date, end_date,
        downtime_minutes, symptoms, root_cause, actions_taken, measurements,
        condition_before, condition_after, technician_name, supervisor_name, cost, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      req.user.id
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
      SELECT m.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category
      FROM maintenance_logs m
      JOIN equipment e ON e.id = m.equipment_id
      WHERE m.id = ?
    `).get(maintId);
    res.status(201).json(created);
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/maintenance/:id
router.put('/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`
    SELECT m.*, e.branch_id FROM maintenance_logs m JOIN equipment e ON e.id = m.equipment_id WHERE m.id = ?
  `).get(id);
  if (!existing) return res.status(404).json({ error: 'Log pemeliharaan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengubah log milik cabang lain.' });
  }

  const b = req.body || {};
  db.prepare(`
    UPDATE maintenance_logs SET
      work_order_no = ?, type = ?, title = ?, start_date = ?, end_date = ?,
      downtime_minutes = ?, symptoms = ?, root_cause = ?, actions_taken = ?, measurements = ?,
      condition_before = ?, condition_after = ?, technician_name = ?, supervisor_name = ?,
      cost = ?, notes = ?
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
    id
  );

  if (b.update_equipment_status && b.condition_after && ['NORMAL', 'DEGRADED', 'MAINTENANCE', 'FAULT'].includes(b.condition_after)) {
    db.prepare("UPDATE equipment SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
      .run(b.condition_after, existing.equipment_id);
  }

  const updated = db.prepare(`
    SELECT m.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    WHERE m.id = ?
  `).get(id);
  res.json(updated);
});

// DELETE /api/maintenance/:id
router.delete('/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`
    SELECT m.id, e.branch_id FROM maintenance_logs m JOIN equipment e ON e.id = m.equipment_id WHERE m.id = ?
  `).get(id);
  if (!existing) return res.status(404).json({ error: 'Log pemeliharaan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menghapus log milik cabang lain.' });
  }
  db.prepare('DELETE FROM maintenance_logs WHERE id = ?').run(id);
  res.json({ message: 'Log pemeliharaan berhasil dihapus.' });
});

export default router;

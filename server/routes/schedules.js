import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { calcNextServiceDue } from '../durability.js';
import { hasBranchAccess, resolveBranchScope } from '../tenant.js';

const router = express.Router();

const FREQ_INTERVALS = {
  DAILY: 1,
  WEEKLY: 7,
  MONTHLY: 30,
  QUARTERLY: 90,
  SEMIANNUAL: 180,
  ANNUAL: 365,
};

function addDaysStr(dateStr, days) {
  const d = new Date(dateStr.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + Number(days || 30));
  return d.toISOString().slice(0, 10);
}

function safeParseJson(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

// GET /api/schedules (Tenant-scoped + server-side paginated + summary counts)
router.get('/', requireAuth, (req, res) => {
  const { category = '', status = '', equipment_id = '', search = '', page, limit } = req.query;
  const branchScope = resolveBranchScope(req);
  const today = new Date().toISOString().slice(0, 10);
  const in7Days = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('e.branch_id = ?');
    params.push(branchScope);
  }

  if (category && category !== 'ALL') {
    conditions.push('e.category = ?');
    params.push(category);
  }
  if (equipment_id) {
    conditions.push('p.equipment_id = ?');
    params.push(Number(equipment_id));
  }
  if (search) {
    conditions.push('(p.title LIKE ? OR e.code LIKE ? OR e.name LIKE ? OR e.location LIKE ? OR p.assigned_to LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q);
  }
  if (status === 'OVERDUE') {
    conditions.push('p.is_active = 1 AND p.next_due_date < ?');
    params.push(today);
  } else if (status === 'DUE_SOON') {
    conditions.push('p.is_active = 1 AND p.next_due_date >= ? AND p.next_due_date <= ?');
    params.push(today, in7Days);
  } else if (status === 'ON_TRACK') {
    conditions.push('p.is_active = 1 AND p.next_due_date > ?');
    params.push(in7Days);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const isPaginated = page !== undefined || limit !== undefined;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(200, Math.max(5, Number(limit) || 25));
  const offset = (pageNum - 1) * limitNum;

  const total = db.prepare(`
    SELECT COUNT(*) AS c
    FROM pm_schedules p
    JOIN equipment e ON e.id = p.equipment_id
    ${where}
  `).get(...params).c;

  const baseSql = `
    SELECT
      p.*,
      e.code AS equipment_code,
      e.name AS equipment_name,
      e.category AS equipment_category,
      e.location AS equipment_location,
      e.status AS equipment_status,
      b.code AS branch_code,
      b.name AS branch_name
    FROM pm_schedules p
    JOIN equipment e ON e.id = p.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    ${where}
    ORDER BY p.is_active DESC, p.next_due_date ASC
  `;

  const rows = (isPaginated
    ? db.prepare(`${baseSql} LIMIT ? OFFSET ?`).all(...params, limitNum, offset)
    : db.prepare(baseSql).all(...params)
  ).map((r) => {
    let due_status = 'ON_TRACK';
    if (!r.is_active) due_status = 'INACTIVE';
    else if (r.next_due_date < today) due_status = 'OVERDUE';
    else if (r.next_due_date <= in7Days) due_status = 'DUE_SOON';

    return {
      ...r,
      checklist: safeParseJson(r.checklist, []),
      due_status,
    };
  });

  if (isPaginated) {
    const cntWhere = branchScope ? 'WHERE e.branch_id = ?' : '';
    const cntParams = branchScope ? [today, today, in7Days, in7Days, branchScope] : [today, today, in7Days, in7Days];
    const counts = db.prepare(`
      SELECT
        COUNT(*) AS all_count,
        SUM(CASE WHEN p.is_active = 1 AND p.next_due_date < ? THEN 1 ELSE 0 END) AS overdue,
        SUM(CASE WHEN p.is_active = 1 AND p.next_due_date >= ? AND p.next_due_date <= ? THEN 1 ELSE 0 END) AS due_soon,
        SUM(CASE WHEN p.is_active = 1 AND p.next_due_date > ? THEN 1 ELSE 0 END) AS on_track
      FROM pm_schedules p
      JOIN equipment e ON e.id = p.equipment_id
      ${cntWhere}
    `).get(...cntParams);

    return res.json({
      items: rows,
      total,
      counts: {
        all: counts.all_count || 0,
        overdue: counts.overdue || 0,
        due_soon: counts.due_soon || 0,
        on_track: counts.on_track || 0,
      },
      page: pageNum,
      limit: limitNum,
      total_pages: Math.max(1, Math.ceil(total / limitNum)),
    });
  }

  res.json(rows);
});

// POST /api/schedules
router.post('/', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.equipment_id || !b.title || !b.frequency_type || !b.next_due_date) {
    return res.status(400).json({ error: 'Alat, judul jadwal, frekuensi, dan tanggal jatuh tempo wajib diisi.' });
  }
  const eq = db.prepare('SELECT branch_id FROM equipment WHERE id = ?').get(Number(b.equipment_id));
  if (!eq) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  if (!hasBranchAccess(req, eq.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat membuat jadwal PM untuk peralatan cabang lain.' });
  }
  const intervalDays = b.frequency_type === 'CUSTOM'
    ? Math.max(1, Number(b.interval_days) || 30)
    : (FREQ_INTERVALS[b.frequency_type] || Number(b.interval_days) || 30);

  const checklistArr = Array.isArray(b.checklist)
    ? b.checklist.map((s) => String(s).trim()).filter(Boolean)
    : String(b.checklist || '').split('\n').map((s) => s.trim()).filter(Boolean);

  const info = db.prepare(`
    INSERT INTO pm_schedules (
      equipment_id, title, frequency_type, interval_days, checklist,
      last_done_date, next_due_date, assigned_to, is_active, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(b.equipment_id),
    String(b.title).trim(),
    b.frequency_type,
    intervalDays,
    JSON.stringify(checklistArr),
    b.last_done_date || null,
    b.next_due_date,
    b.assigned_to || req.user.full_name,
    b.is_active === 0 ? 0 : 1,
    b.notes || ''
  );

  const created = db.prepare('SELECT * FROM pm_schedules WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ...created, checklist: checklistArr });
});

// PUT /api/schedules/:id
router.put('/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT p.*, e.branch_id FROM pm_schedules p JOIN equipment e ON e.id = p.equipment_id WHERE p.id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Jadwal PM tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengubah jadwal PM milik cabang lain.' });
  }

  const b = req.body || {};
  const freq = b.frequency_type ?? existing.frequency_type;
  const intervalDays = b.interval_days !== undefined
    ? Math.max(1, Number(b.interval_days) || 30)
    : (FREQ_INTERVALS[freq] || existing.interval_days);

  let checklistJson = existing.checklist;
  if (b.checklist !== undefined) {
    const arr = Array.isArray(b.checklist)
      ? b.checklist.map((s) => String(s).trim()).filter(Boolean)
      : String(b.checklist).split('\n').map((s) => s.trim()).filter(Boolean);
    checklistJson = JSON.stringify(arr);
  }

  db.prepare(`
    UPDATE pm_schedules SET
      title = ?, frequency_type = ?, interval_days = ?, checklist = ?,
      last_done_date = ?, next_due_date = ?, assigned_to = ?, is_active = ?, notes = ?
    WHERE id = ?
  `).run(
    b.title ?? existing.title,
    freq,
    intervalDays,
    checklistJson,
    b.last_done_date !== undefined ? (b.last_done_date || null) : existing.last_done_date,
    b.next_due_date ?? existing.next_due_date,
    b.assigned_to ?? existing.assigned_to,
    b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
    b.notes ?? existing.notes,
    id
  );

  const updated = db.prepare('SELECT * FROM pm_schedules WHERE id = ?').get(id);
  res.json({ ...updated, checklist: safeParseJson(updated.checklist, []) });
});

// POST /api/schedules/:id/complete
router.post('/:id/complete', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const sched = db.prepare('SELECT p.*, e.branch_id FROM pm_schedules p JOIN equipment e ON e.id = p.equipment_id WHERE p.id = ?').get(id);
  if (!sched) return res.status(404).json({ error: 'Jadwal PM tidak ditemukan.' });
  if (!hasBranchAccess(req, sched.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengeksekusi jadwal PM milik cabang lain.' });
  }

  const b = req.body || {};
  const doneDate = (b.done_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const nextDue = addDaysStr(doneDate, sched.interval_days);
  const woNo = b.work_order_no?.trim() || `PM-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;

  db.exec('BEGIN');
  try {
    const logInfo = db.prepare(`
      INSERT INTO maintenance_logs (
        equipment_id, schedule_id, work_order_no, type, title, start_date, end_date,
        downtime_minutes, symptoms, root_cause, actions_taken, measurements,
        condition_before, condition_after, technician_name, supervisor_name, cost, notes, created_by
      ) VALUES (?, ?, ?, 'PREVENTIVE', ?, ?, ?, ?, ?, '-', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      sched.equipment_id,
      sched.id,
      woNo,
      b.title || sched.title,
      doneDate + 'T08:00',
      doneDate + 'T09:30',
      Number(b.downtime_minutes) || 0,
      'Pelaksanaan jadwal pemeliharaan berkala (Preventive Maintenance).',
      b.actions_taken || 'Seluruh item checklist pemeliharaan berkala telah dilaksanakan.',
      b.measurements || '',
      b.condition_before || 'NORMAL',
      b.condition_after || 'NORMAL',
      b.technician_name?.trim() || req.user.full_name,
      b.supervisor_name || '',
      Number(b.cost) || 0,
      b.notes || '',
      req.user.id
    );

    db.prepare('UPDATE pm_schedules SET last_done_date = ?, next_due_date = ? WHERE id = ?')
      .run(doneDate, nextDue, sched.id);

    if (b.condition_after && ['NORMAL', 'DEGRADED', 'MAINTENANCE', 'FAULT'].includes(b.condition_after)) {
      db.prepare("UPDATE equipment SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
        .run(b.condition_after, sched.equipment_id);
    }

    // Optional multiple part replacements during PM execution
    if (Array.isArray(b.part_replacements) && b.part_replacements.length > 0) {
      const eq = db.prepare('SELECT code FROM equipment WHERE id = ?').get(sched.equipment_id);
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
      const techName = b.technician_name?.trim() || req.user.full_name;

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

        expectedLifeDays = expectedLifeDays ?? 0;
        reminderBeforeDays = reminderBeforeDays ?? 30;
        const nextDue = calcNextServiceDue(doneDate, expectedLifeDays);

        const repInfo = repStmt.run(
          sched.equipment_id,
          logInfo.lastInsertRowid,
          sparePartId,
          doneDate,
          partName,
          partBrand,
          partNumber,
          qty,
          unit,
          pr.old_serial_number || '',
          pr.new_serial_number || '',
          pr.reason || 'PREVENTIVE',
          pr.old_part_disposition || 'DISIMPAN',
          unitCost,
          expectedLifeDays,
          reminderBeforeDays,
          durabilityNotes,
          nextDue,
          techName,
          pr.notes || '',
          req.user.id
        );

        if (sparePartId) {
          moveStmt.run(sparePartId, qty, repInfo.lastInsertRowid, `Pergantian part saat PM ${eq?.code || ''} (${woNo})`, req.user.id);
        }
      }
    }

    db.exec('COMMIT');
    res.json({
      message: 'Pemeliharaan berkala tercatat dan jadwal berikutnya diperbarui.',
      maintenance_id: logInfo.lastInsertRowid,
      next_due_date: nextDue,
    });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/schedules/:id
router.delete('/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT p.id, e.branch_id FROM pm_schedules p JOIN equipment e ON e.id = p.equipment_id WHERE p.id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Jadwal PM tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menghapus jadwal PM milik cabang lain.' });
  }
  db.prepare('DELETE FROM pm_schedules WHERE id = ?').run(id);
  res.json({ message: 'Jadwal PM berhasil dihapus.' });
});

export default router;

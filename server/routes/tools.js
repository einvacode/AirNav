import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { hasBranchAccess, resolveBranchScope, resolveTargetBranchId } from '../tenant.js';
import { logAudit } from '../audit.js';

const router = express.Router();

export function enrichToolCalibration(tool) {
  if (!tool) return tool;
  if (tool.status === 'OUT_OF_SERVICE') {
    return { ...tool, cal_status: 'OUT_OF_SERVICE', cal_days_remaining: null };
  }
  if (tool.status === 'IN_CALIBRATION') {
    return { ...tool, cal_status: 'IN_CALIBRATION', cal_days_remaining: null };
  }
  if (!tool.next_cal_due) {
    return { ...tool, cal_status: 'VALID', cal_days_remaining: null };
  }
  const due = new Date(String(tool.next_cal_due).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(due.getTime())) {
    return { ...tool, cal_status: 'VALID', cal_days_remaining: null };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  let cal_status = 'VALID';
  if (days < 0) cal_status = 'EXPIRED';
  else if (days <= 30) cal_status = 'DUE_SOON';
  return { ...tool, cal_status, cal_days_remaining: days };
}

// GET /api/tools/options (Lightweight picker for Maintenance WO modal — tenant-scoped)
router.get('/options', requireAuth, (req, res) => {
  const branchScope = resolveBranchScope(req);
  const where = branchScope ? 'WHERE t.branch_id = ?' : '';
  const params = branchScope ? [branchScope] : [];
  const rows = db
    .prepare(`
      SELECT t.id, t.branch_id, t.tool_code, t.name, t.category, t.brand, t.model,
             t.serial_number, t.cert_number, t.next_cal_due, t.status, b.code AS branch_code
      FROM test_equipment t
      LEFT JOIN branches b ON b.id = t.branch_id
      ${where}
      ORDER BY t.tool_code ASC
    `)
    .all(...params)
    .map(enrichToolCalibration);
  res.json(rows);
});

// GET /api/tools (Tenant-scoped list + summary KPIs)
router.get('/', requireAuth, (req, res) => {
  const { search = '', category = '', cal_status = '' } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('t.branch_id = ?');
    params.push(branchScope);
  }
  if (search) {
    conditions.push('(t.tool_code LIKE ? OR t.name LIKE ? OR t.brand LIKE ? OR t.model LIKE ? OR t.serial_number LIKE ? OR t.cert_number LIKE ? OR t.location LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q, q);
  }
  if (category && category !== 'ALL') {
    conditions.push('t.category = ?');
    params.push(category);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const allRows = db
    .prepare(`
      SELECT t.*, b.code AS branch_code, b.name AS branch_name
      FROM test_equipment t
      LEFT JOIN branches b ON b.id = t.branch_id
      ${where}
      ORDER BY t.next_cal_due ASC, t.tool_code ASC
    `)
    .all(...params)
    .map(enrichToolCalibration);

  const summary = {
    total: allRows.length,
    valid: allRows.filter((r) => r.cal_status === 'VALID').length,
    due_soon: allRows.filter((r) => r.cal_status === 'DUE_SOON').length,
    expired: allRows.filter((r) => r.cal_status === 'EXPIRED').length,
    unavailable: allRows.filter((r) => r.cal_status === 'OUT_OF_SERVICE' || r.cal_status === 'IN_CALIBRATION').length,
  };

  const items =
    cal_status && cal_status !== 'ALL'
      ? allRows.filter((r) => r.cal_status === cal_status)
      : allRows;

  res.json({ items, summary });
});

// POST /api/tools (Register new calibrated test equipment)
router.post('/', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.tool_code || !b.name) {
    return res.status(400).json({ error: 'Kode alat ukur dan nama alat ukur wajib diisi.' });
  }
  let targetBranchId = resolveTargetBranchId(req, b.branch_id);
  if (!targetBranchId) {
    const first = db.prepare('SELECT id FROM branches ORDER BY id ASC LIMIT 1').get();
    targetBranchId = first ? first.id : null;
  }

  try {
    const info = db
      .prepare(`
        INSERT INTO test_equipment (
          branch_id, tool_code, name, category, brand, model, serial_number, location,
          calibration_lab, cert_number, last_cal_date, next_cal_due, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        targetBranchId,
        String(b.tool_code).trim().toUpperCase(),
        String(b.name).trim(),
        b.category || 'RF',
        b.brand || '',
        b.model || '',
        b.serial_number || '',
        b.location || '',
        b.calibration_lab || '',
        b.cert_number || '',
        b.last_cal_date || null,
        b.next_cal_due || null,
        b.status || 'ACTIVE',
        b.notes || ''
      );

    const created = enrichToolCalibration(db.prepare('SELECT * FROM test_equipment WHERE id = ?').get(info.lastInsertRowid));
    logAudit(req, {
      branchId: targetBranchId,
      action: 'CREATE',
      entityType: 'test_equipment',
      entityId: created.id,
      entityCode: created.tool_code,
      summary: `Mendaftarkan alat ukur ${created.tool_code} — ${created.name} (S/N: ${created.serial_number || '-'}, Kalibrasi s/d: ${created.next_cal_due || '-'}).`,
      after: { tool_code: created.tool_code, name: created.name, cert_number: created.cert_number, next_cal_due: created.next_cal_due },
    });
    res.status(201).json(created);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Kode alat ukur "${b.tool_code}" sudah terdaftar.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/tools/:id
router.put('/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM test_equipment WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Alat ukur tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengubah alat ukur milik cabang lain.' });
  }

  const b = req.body || {};
  try {
    db.prepare(`
      UPDATE test_equipment SET
        tool_code = ?, name = ?, category = ?, brand = ?, model = ?, serial_number = ?,
        location = ?, calibration_lab = ?, cert_number = ?, last_cal_date = ?, next_cal_due = ?,
        status = ?, notes = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(
      b.tool_code ? String(b.tool_code).trim().toUpperCase() : existing.tool_code,
      b.name !== undefined ? String(b.name).trim() : existing.name,
      b.category ?? existing.category,
      b.brand ?? existing.brand,
      b.model ?? existing.model,
      b.serial_number ?? existing.serial_number,
      b.location ?? existing.location,
      b.calibration_lab ?? existing.calibration_lab,
      b.cert_number ?? existing.cert_number,
      b.last_cal_date !== undefined ? (b.last_cal_date || null) : existing.last_cal_date,
      b.next_cal_due !== undefined ? (b.next_cal_due || null) : existing.next_cal_due,
      b.status ?? existing.status,
      b.notes ?? existing.notes,
      id
    );

    const updated = enrichToolCalibration(db.prepare('SELECT * FROM test_equipment WHERE id = ?').get(id));
    logAudit(req, {
      branchId: existing.branch_id,
      action: 'UPDATE',
      entityType: 'test_equipment',
      entityId: id,
      entityCode: updated.tool_code,
      summary: `Memperbarui alat ukur ${updated.tool_code} (${updated.name}) — Kalibrasi s/d: ${updated.next_cal_due || '-'}, Status: ${updated.status}.`,
      before: { cert_number: existing.cert_number, next_cal_due: existing.next_cal_due, status: existing.status },
      after: { cert_number: updated.cert_number, next_cal_due: updated.next_cal_due, status: updated.status },
    });
    res.json(updated);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Kode alat ukur "${b.tool_code}" sudah digunakan.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// POST /api/tools/:id/calibrate (Record new calibration certificate quickly)
router.post('/:id/calibrate', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM test_equipment WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Alat ukur tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat memperbarui kalibrasi alat milik cabang lain.' });
  }

  const { cert_number, calibration_lab, last_cal_date, next_cal_due, notes } = req.body || {};
  if (!cert_number || !last_cal_date || !next_cal_due) {
    return res.status(400).json({ error: 'No. Sertifikat Kalibrasi, Tanggal Kalibrasi, dan Berlaku s/d wajib diisi.' });
  }

  db.prepare(`
    UPDATE test_equipment
    SET cert_number = ?, calibration_lab = ?, last_cal_date = ?, next_cal_due = ?,
        status = 'ACTIVE', notes = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    String(cert_number).trim(),
    String(calibration_lab || existing.calibration_lab || '').trim(),
    last_cal_date,
    next_cal_due,
    notes !== undefined ? String(notes) : existing.notes,
    id
  );

  const updated = enrichToolCalibration(db.prepare('SELECT * FROM test_equipment WHERE id = ?').get(id));
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'CALIBRATE',
    entityType: 'test_equipment',
    entityId: id,
    entityCode: updated.tool_code,
    summary: `Pembaruan sertifikat kalibrasi ${updated.tool_code} (${updated.name}): ${updated.cert_number}, berlaku s/d ${updated.next_cal_due}.`,
    before: { cert_number: existing.cert_number, last_cal_date: existing.last_cal_date, next_cal_due: existing.next_cal_due },
    after: { cert_number: updated.cert_number, last_cal_date: updated.last_cal_date, next_cal_due: updated.next_cal_due },
  });
  res.json({ message: `Sertifikat kalibrasi ${updated.cert_number} berhasil dicatat.`, tool: updated });
});

// DELETE /api/tools/:id
router.delete('/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM test_equipment WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Alat ukur tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menghapus alat ukur milik cabang lain.' });
  }
  db.prepare('DELETE FROM test_equipment WHERE id = ?').run(id);
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'DELETE',
    entityType: 'test_equipment',
    entityId: id,
    entityCode: existing.tool_code,
    summary: `Menghapus alat ukur ${existing.tool_code} — ${existing.name}.`,
    before: { tool_code: existing.tool_code, name: existing.name, serial_number: existing.serial_number },
  });
  res.json({ message: 'Alat ukur berhasil dihapus.' });
});

export default router;

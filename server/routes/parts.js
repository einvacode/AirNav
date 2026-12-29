import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { calcNextServiceDue, enrichDurability } from '../durability.js';

const router = express.Router();

// GET /api/parts (Spare part inventory)
router.get('/', requireAuth, (req, res) => {
  const { search = '', category = '', low_stock = '' } = req.query;
  const conditions = [];
  const params = [];

  if (search) {
    conditions.push('(part_code LIKE ? OR part_number LIKE ? OR name LIKE ? OR brand LIKE ? OR compatible_equipment LIKE ? OR storage_location LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q);
  }
  if (category && category !== 'ALL') {
    conditions.push('category = ?');
    params.push(category);
  }
  if (low_stock === '1' || low_stock === 'true') {
    conditions.push('stock_qty <= min_stock');
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT
      sp.*,
      (SELECT COUNT(*) FROM part_replacements r WHERE r.spare_part_id = sp.id) AS usage_count
    FROM spare_parts sp
    ${where}
    ORDER BY (CASE WHEN stock_qty <= min_stock THEN 0 ELSE 1 END), sp.category ASC, sp.part_code ASC
  `).all(...params);

  res.json(rows);
});

// POST /api/parts (Create spare part)
router.post('/', requireAuth, requireRole('admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.part_code || !b.part_number || !b.name) {
    return res.status(400).json({ error: 'Kode part, Part Number, dan nama suku cadang wajib diisi.' });
  }
  try {
    db.exec('BEGIN');
    const stockQty = Math.max(0, Number(b.stock_qty) || 0);
    const info = db.prepare(`
      INSERT INTO spare_parts (
        part_code, part_number, name, category, brand, compatible_equipment,
        storage_location, stock_qty, min_stock, unit, unit_price,
        expected_life_days, reminder_before_days, durability_notes, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(b.part_code).trim().toUpperCase(),
      String(b.part_number).trim(),
      String(b.name).trim(),
      b.category || 'GENERAL',
      b.brand || '',
      b.compatible_equipment || '',
      b.storage_location || '',
      stockQty,
      Math.max(0, Number(b.min_stock) || 1),
      b.unit || 'Unit',
      Number(b.unit_price) || 0,
      Math.max(0, Number(b.expected_life_days) || 0),
      Math.max(1, Number(b.reminder_before_days) || 30),
      b.durability_notes || '',
      b.notes || ''
    );
    if (stockQty > 0) {
      db.prepare(`
        INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, notes, created_by)
        VALUES (?, 'IN', ?, 'INITIAL', 'Stok awal pendaftaran spare part', ?)
      `).run(info.lastInsertRowid, stockQty, req.user.id);
    }
    db.exec('COMMIT');
    const created = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(created);
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Kode spare part "${b.part_code}" sudah terdaftar.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/parts/:id
router.put('/:id', requireAuth, requireRole('admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Spare part tidak ditemukan.' });

  const b = req.body || {};
  try {
    db.prepare(`
      UPDATE spare_parts SET
        part_code = ?, part_number = ?, name = ?, category = ?, brand = ?,
        compatible_equipment = ?, storage_location = ?, min_stock = ?, unit = ?,
        unit_price = ?, expected_life_days = ?, reminder_before_days = ?, durability_notes = ?,
        notes = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(
      b.part_code ? String(b.part_code).trim().toUpperCase() : existing.part_code,
      b.part_number ?? existing.part_number,
      b.name ?? existing.name,
      b.category ?? existing.category,
      b.brand ?? existing.brand,
      b.compatible_equipment ?? existing.compatible_equipment,
      b.storage_location ?? existing.storage_location,
      b.min_stock !== undefined ? Number(b.min_stock) : existing.min_stock,
      b.unit ?? existing.unit,
      b.unit_price !== undefined ? Number(b.unit_price) : existing.unit_price,
      b.expected_life_days !== undefined ? Math.max(0, Number(b.expected_life_days) || 0) : (existing.expected_life_days || 0),
      b.reminder_before_days !== undefined ? Math.max(1, Number(b.reminder_before_days) || 30) : (existing.reminder_before_days || 30),
      b.durability_notes !== undefined ? b.durability_notes : (existing.durability_notes || ''),
      b.notes ?? existing.notes,
      id
    );
    const updated = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(id);
    res.json(updated);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Kode spare part "${b.part_code}" sudah digunakan.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// POST /api/parts/:id/stock (Restock / Adjust stock)
router.post('/:id/stock', requireAuth, requireRole('admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const sp = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(id);
  if (!sp) return res.status(404).json({ error: 'Spare part tidak ditemukan.' });

  const { movement_type = 'IN', quantity, notes = '' } = req.body || {};
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return res.status(400).json({ error: 'Jumlah stok harus lebih dari 0.' });
  }

  let newQty = sp.stock_qty;
  if (movement_type === 'IN') newQty = sp.stock_qty + qty;
  else if (movement_type === 'OUT') newQty = Math.max(0, sp.stock_qty - qty);
  else if (movement_type === 'ADJUST') newQty = qty;
  else return res.status(400).json({ error: 'Jenis mutasi tidak valid.' });

  db.exec('BEGIN');
  try {
    db.prepare("UPDATE spare_parts SET stock_qty = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
      .run(newQty, id);
    db.prepare(`
      INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, notes, created_by)
      VALUES (?, ?, ?, 'MANUAL', ?, ?)
    `).run(id, movement_type, qty, notes || (movement_type === 'IN' ? 'Penambahan stok gudang' : 'Penyesuaian stok'), req.user.id);
    db.exec('COMMIT');
    res.json(db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(id));
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// GET /api/parts/:id/movements
router.get('/:id/movements', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT sm.*, u.full_name AS user_name
    FROM stock_movements sm
    LEFT JOIN users u ON u.id = sm.created_by
    WHERE sm.spare_part_id = ?
    ORDER BY sm.created_at DESC, sm.id DESC
    LIMIT 50
  `).all(Number(req.params.id));
  res.json(rows);
});

// DELETE /api/parts/:id
router.delete('/:id', requireAuth, requireRole('admin'), (req, res) => {
  const info = db.prepare('DELETE FROM spare_parts WHERE id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Spare part tidak ditemukan.' });
  res.json({ message: 'Spare part berhasil dihapus.' });
});

// ================= PART REPLACEMENTS =================

// GET /api/parts/replacements/list
router.get('/replacements/list', requireAuth, (req, res) => {
  const { search = '', equipment_id = '', reason = '', date_from = '', date_to = '' } = req.query;
  const conditions = [];
  const params = [];

  if (search) {
    conditions.push('(r.part_name LIKE ? OR r.part_number LIKE ? OR r.old_serial_number LIKE ? OR r.new_serial_number LIKE ? OR e.code LIKE ? OR e.name LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q);
  }
  if (equipment_id) {
    conditions.push('r.equipment_id = ?');
    params.push(Number(equipment_id));
  }
  if (reason && reason !== 'ALL') {
    conditions.push('r.reason = ?');
    params.push(reason);
  }
  if (date_from) {
    conditions.push('r.replacement_date >= ?');
    params.push(date_from);
  }
  if (date_to) {
    conditions.push('r.replacement_date <= ?');
    params.push(date_to);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT
      r.*,
      e.code AS equipment_code,
      e.name AS equipment_name,
      e.category AS equipment_category,
      sp.part_code AS spare_part_code,
      m.work_order_no AS maintenance_wo
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    LEFT JOIN spare_parts sp ON sp.id = r.spare_part_id
    LEFT JOIN maintenance_logs m ON m.id = r.maintenance_id
    ${where}
    ORDER BY r.replacement_date DESC, r.id DESC
  `).all(...params).map(enrichDurability);

  res.json(rows);
});

// GET /api/parts/durability/reminders
router.get('/durability/reminders', requireAuth, (req, res) => {
  const { status = 'ALL', equipment_id = '' } = req.query;
  const conditions = ['r.is_active_installed = 1', 'r.expected_life_days > 0'];
  const params = [];

  if (equipment_id) {
    conditions.push('r.equipment_id = ?');
    params.push(Number(equipment_id));
  }

  let rows = db.prepare(`
    SELECT
      r.*,
      e.code AS equipment_code,
      e.name AS equipment_name,
      e.category AS equipment_category,
      e.location AS equipment_location,
      sp.part_code AS spare_part_code
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    LEFT JOIN spare_parts sp ON sp.id = r.spare_part_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY r.next_service_due ASC
  `).all(...params).map(enrichDurability);

  if (status && status !== 'ALL') {
    if (status === 'ALERT') {
      rows = rows.filter((r) => r.durability_status === 'EXPIRED' || r.durability_status === 'REMINDER');
    } else {
      rows = rows.filter((r) => r.durability_status === status);
    }
  }

  rows.sort((a, b) => (a.days_remaining ?? 99999) - (b.days_remaining ?? 99999));
  res.json(rows);
});

// POST /api/parts/replacements
router.post('/replacements', requireAuth, requireRole('admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.equipment_id || !b.replacement_date || (!b.part_name && !b.spare_part_id)) {
    return res.status(400).json({ error: 'Alat, tanggal ganti, dan nama part/suku cadang wajib diisi.' });
  }

  const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(Number(b.equipment_id));
  if (!eq) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });

  const qty = Math.max(1, Number(b.quantity) || 1);
  const sparePartId = b.spare_part_id ? Number(b.spare_part_id) : null;
  let partName = b.part_name || '';
  let partBrand = b.part_brand || '';
  let partNumber = b.part_number || '';
  let unit = b.unit || 'Unit';
  let unitCost = Number(b.unit_cost) || 0;
  let expectedLifeDays = b.expected_life_days !== undefined && b.expected_life_days !== '' ? Math.max(0, Number(b.expected_life_days) || 0) : null;
  let reminderBeforeDays = b.reminder_before_days !== undefined && b.reminder_before_days !== '' ? Math.max(1, Number(b.reminder_before_days) || 30) : null;
  let durabilityNotes = b.durability_notes || '';

  db.exec('BEGIN');
  try {
    let sp = null;
    if (sparePartId) {
      sp = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(sparePartId);
      if (sp) {
        if (!partName) partName = sp.name;
        if (!partBrand) partBrand = sp.brand || '';
        if (!partNumber) partNumber = sp.part_number;
        if (!b.unit) unit = sp.unit;
        if (!b.unit_cost) unitCost = sp.unit_price;
        if (expectedLifeDays === null) expectedLifeDays = sp.expected_life_days || 0;
        if (reminderBeforeDays === null) reminderBeforeDays = sp.reminder_before_days || 30;
        if (!durabilityNotes) durabilityNotes = sp.durability_notes || '';
        const deduct = b.deduct_stock !== false;
        if (deduct) {
          const newQty = Math.max(0, sp.stock_qty - qty);
          db.prepare("UPDATE spare_parts SET stock_qty = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
            .run(newQty, sparePartId);
        }
      }
    }

    expectedLifeDays = expectedLifeDays ?? 0;
    reminderBeforeDays = reminderBeforeDays ?? 30;
    const nextServiceDue = calcNextServiceDue(b.replacement_date, expectedLifeDays);

    // If replacing a previously tracked installed part, mark the old record inactive so its reminder closes
    if (b.supersedes_replacement_id) {
      db.prepare('UPDATE part_replacements SET is_active_installed = 0 WHERE id = ?')
        .run(Number(b.supersedes_replacement_id));
    }

    const info = db.prepare(`
      INSERT INTO part_replacements (
        equipment_id, maintenance_id, spare_part_id, replacement_date, part_name, part_brand, part_number,
        quantity, unit, old_serial_number, new_serial_number, reason, old_part_disposition,
        unit_cost, expected_life_days, reminder_before_days, durability_notes, next_service_due,
        is_active_installed, technician_name, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(
      Number(b.equipment_id),
      b.maintenance_id ? Number(b.maintenance_id) : null,
      sparePartId,
      b.replacement_date,
      String(partName).trim(),
      String(partBrand).trim(),
      String(partNumber).trim(),
      qty,
      unit,
      b.old_serial_number || '',
      b.new_serial_number || '',
      b.reason || 'RUSAK',
      b.old_part_disposition || 'DISIMPAN',
      unitCost,
      expectedLifeDays,
      reminderBeforeDays,
      durabilityNotes,
      nextServiceDue,
      b.technician_name?.trim() || req.user.full_name,
      b.notes || '',
      req.user.id
    );

    if (sp && b.deduct_stock !== false) {
      db.prepare(`
        INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, reference_id, notes, created_by)
        VALUES (?, 'OUT', ?, 'REPLACEMENT', ?, ?, ?)
      `).run(sparePartId, qty, info.lastInsertRowid, `Pergantian part pada ${eq.code}`, req.user.id);
    }

    db.exec('COMMIT');

    const created = db.prepare(`
      SELECT r.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category
      FROM part_replacements r
      JOIN equipment e ON e.id = r.equipment_id
      WHERE r.id = ?
    `).get(info.lastInsertRowid);
    res.status(201).json(enrichDurability(created));
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/parts/replacements/:id (Update durability settings or mark retired/replaced)
router.put('/replacements/:id', requireAuth, requireRole('admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM part_replacements WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Catatan part tidak ditemukan.' });

  const b = req.body || {};
  const expectedLife = b.expected_life_days !== undefined ? Math.max(0, Number(b.expected_life_days) || 0) : (existing.expected_life_days || 0);
  const reminderBefore = b.reminder_before_days !== undefined ? Math.max(1, Number(b.reminder_before_days) || 30) : (existing.reminder_before_days || 30);
  const repDate = b.replacement_date ?? existing.replacement_date;
  const nextDue = calcNextServiceDue(repDate, expectedLife);

  db.prepare(`
    UPDATE part_replacements SET
      part_brand = ?,
      expected_life_days = ?,
      reminder_before_days = ?,
      durability_notes = ?,
      next_service_due = ?,
      is_active_installed = ?,
      notes = ?
    WHERE id = ?
  `).run(
    b.part_brand ?? existing.part_brand,
    expectedLife,
    reminderBefore,
    b.durability_notes ?? existing.durability_notes,
    nextDue,
    b.is_active_installed !== undefined ? (b.is_active_installed ? 1 : 0) : existing.is_active_installed,
    b.notes ?? existing.notes,
    id
  );

  const updated = db.prepare('SELECT * FROM part_replacements WHERE id = ?').get(id);
  res.json(enrichDurability(updated));
});

// DELETE /api/parts/replacements/:id
router.delete('/replacements/:id', requireAuth, requireRole('admin'), (req, res) => {
  const info = db.prepare('DELETE FROM part_replacements WHERE id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Riwayat pergantian part tidak ditemukan.' });
  res.json({ message: 'Riwayat pergantian part berhasil dihapus.' });
});

export default router;

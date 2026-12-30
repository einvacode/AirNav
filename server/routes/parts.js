import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { calcNextServiceDue, enrichDurability } from '../durability.js';
import { hasBranchAccess, resolveBranchScope, resolveTargetBranchId } from '../tenant.js';
import { logAudit } from '../audit.js';

const router = express.Router();

function enrichSparePartAmo(sp) {
  if (!sp) return sp;
  const shelf = sp.shelf_life_until ? String(sp.shelf_life_until).slice(0, 10) : '';
  let shelf_life_status = 'NONE';
  let shelf_life_days_remaining = null;
  if (shelf) {
    const dt = new Date(shelf + 'T00:00:00');
    if (!Number.isNaN(dt.getTime())) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const days = Math.round((dt.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      shelf_life_days_remaining = days;
      if (days < 0) shelf_life_status = 'EXPIRED';
      else if (days <= 60) shelf_life_status = 'EXPIRING_SOON';
      else shelf_life_status = 'VALID';
    }
  }
  return {
    ...sp,
    amo_condition: sp.amo_condition || 'SERVICEABLE',
    shelf_life_status,
    shelf_life_days_remaining,
  };
}

// GET /api/parts/hq-stock (Read-only catalog of Central Warehouse HQ buffer stock visible to ALL branches & HQ)
router.get('/hq-stock', requireAuth, (req, res) => {
  const { search = '', category = '', only_serviceable = '' } = req.query;
  const hqBranch = db
    .prepare("SELECT id, code, name, region, manager_name, address, phone FROM branches WHERE is_central_warehouse = 1 OR code = 'HQ' ORDER BY is_central_warehouse DESC, id ASC LIMIT 1")
    .get();
  if (!hqBranch) {
    return res.json({ hq_branch: null, items: [], summary: { total_items: 0, total_units: 0, serviceable: 0, quarantine: 0, low_stock: 0 } });
  }

  const conds = ['sp.branch_id = ?'];
  const params = [hqBranch.id];
  if (search) {
    conds.push('(sp.part_code LIKE ? OR sp.part_number LIKE ? OR sp.name LIKE ? OR sp.brand LIKE ? OR sp.compatible_equipment LIKE ? OR sp.storage_location LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q);
  }
  if (category && category !== 'ALL') {
    conds.push('sp.category = ?');
    params.push(category);
  }
  if (only_serviceable === '1' || only_serviceable === 'true') {
    conds.push("sp.amo_condition = 'SERVICEABLE' AND sp.stock_qty > 0");
  }

  const rows = db
    .prepare(`
      SELECT sp.*, b.code AS branch_code, b.name AS branch_name
      FROM spare_parts sp
      LEFT JOIN branches b ON b.id = sp.branch_id
      WHERE ${conds.join(' AND ')}
      ORDER BY (CASE WHEN sp.amo_condition = 'SERVICEABLE' AND sp.stock_qty > 0 THEN 0 WHEN sp.amo_condition = 'QUARANTINE' THEN 1 ELSE 2 END), sp.category ASC, sp.part_code ASC
    `)
    .all(...params)
    .map(enrichSparePartAmo);

  const allHq = db.prepare('SELECT stock_qty, min_stock, amo_condition FROM spare_parts WHERE branch_id = ?').all(hqBranch.id);
  const summary = {
    total_items: allHq.length,
    total_units: allHq.reduce((acc, r) => acc + Number(r.stock_qty || 0), 0),
    serviceable: allHq.filter((r) => r.amo_condition === 'SERVICEABLE' && Number(r.stock_qty) > 0).length,
    quarantine: allHq.filter((r) => r.amo_condition === 'QUARANTINE').length,
    low_stock: allHq.filter((r) => Number(r.stock_qty) <= Number(r.min_stock)).length,
  };

  res.json({ hq_branch: hqBranch, items: rows, summary });
});

// GET /api/parts (Tenant-scoped spare part inventory with AMO condition & shelf-life)
router.get('/', requireAuth, (req, res) => {
  const { search = '', category = '', low_stock = '', amo_condition = '', page, limit } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('sp.branch_id = ?');
    params.push(branchScope);
  }
  if (search) {
    conditions.push('(sp.part_code LIKE ? OR sp.part_number LIKE ? OR sp.name LIKE ? OR sp.brand LIKE ? OR sp.compatible_equipment LIKE ? OR sp.storage_location LIKE ? OR sp.coc_number LIKE ? OR sp.batch_lot_no LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q, q, q);
  }
  if (category && category !== 'ALL') {
    conditions.push('sp.category = ?');
    params.push(category);
  }
  if (low_stock === '1' || low_stock === 'true') {
    conditions.push('sp.stock_qty <= sp.min_stock');
  }
  if (amo_condition && amo_condition !== 'ALL') {
    if (amo_condition === 'SHELF_ALERT') {
      conditions.push("sp.shelf_life_until != '' AND date(sp.shelf_life_until, '-60 days') <= date('now', 'localtime')");
    } else {
      conditions.push('sp.amo_condition = ?');
      params.push(amo_condition);
    }
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const isPaginated = page !== undefined || limit !== undefined;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(200, Math.max(5, Number(limit) || 25));
  const offset = (pageNum - 1) * limitNum;

  const total = db.prepare(`SELECT COUNT(*) AS c FROM spare_parts sp ${where}`).get(...params).c;
  const lowTotal = branchScope
    ? db.prepare('SELECT COUNT(*) AS c FROM spare_parts WHERE branch_id = ? AND stock_qty <= min_stock').get(branchScope).c
    : db.prepare('SELECT COUNT(*) AS c FROM spare_parts WHERE stock_qty <= min_stock').get().c;

  const baseSql = `
    SELECT sp.*, b.code AS branch_code, b.name AS branch_name
    FROM spare_parts sp
    LEFT JOIN branches b ON b.id = sp.branch_id
    ${where}
    ORDER BY (CASE WHEN sp.amo_condition = 'QUARANTINE' THEN 0 WHEN sp.stock_qty <= sp.min_stock THEN 1 ELSE 2 END), sp.category ASC, sp.part_code ASC
  `;
  const rows = (isPaginated
    ? db.prepare(`${baseSql} LIMIT ? OFFSET ?`).all(...params, limitNum, offset)
    : db.prepare(baseSql).all(...params)
  ).map(enrichSparePartAmo);

  if (isPaginated) {
    const scopeWhere = branchScope ? 'WHERE branch_id = ?' : '';
    const scopeParams = branchScope ? [branchScope] : [];
    const amoSum = db.prepare(`
      SELECT
        SUM(CASE WHEN amo_condition = 'SERVICEABLE' THEN 1 ELSE 0 END) AS serviceable,
        SUM(CASE WHEN amo_condition = 'QUARANTINE' THEN 1 ELSE 0 END) AS quarantine,
        SUM(CASE WHEN amo_condition = 'UNSERVICEABLE' THEN 1 ELSE 0 END) AS unserviceable,
        SUM(CASE WHEN shelf_life_until != '' AND date(shelf_life_until, '-60 days') <= date('now', 'localtime') THEN 1 ELSE 0 END) AS shelf_alert
      FROM spare_parts ${scopeWhere}
    `).get(...scopeParams);

    return res.json({
      items: rows,
      total,
      low_total: lowTotal,
      amo_summary: {
        serviceable: Number(amoSum?.serviceable || 0),
        quarantine: Number(amoSum?.quarantine || 0),
        unserviceable: Number(amoSum?.unserviceable || 0),
        shelf_alert: Number(amoSum?.shelf_alert || 0),
      },
      page: pageNum,
      limit: limitNum,
      total_pages: Math.max(1, Math.ceil(total / limitNum)),
    });
  }
  res.json(rows);
});

// POST /api/parts (Create spare part)
router.post('/', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.part_code || !b.part_number || !b.name) {
    return res.status(400).json({ error: 'Kode part, Part Number, dan nama suku cadang wajib diisi.' });
  }
  let targetBranchId = resolveTargetBranchId(req, b.branch_id);
  if (!targetBranchId) {
    const central = db.prepare("SELECT id FROM branches WHERE is_central_warehouse = 1 OR code = 'HQ' ORDER BY is_central_warehouse DESC, id ASC LIMIT 1").get();
    const first = central || db.prepare('SELECT id FROM branches ORDER BY id ASC LIMIT 1').get();
    targetBranchId = first ? first.id : null;
  }
  try {
    db.exec('BEGIN');
    const stockQty = Math.max(0, Number(b.stock_qty) || 0);
    const amoCond = ['SERVICEABLE', 'QUARANTINE', 'UNSERVICEABLE'].includes(b.amo_condition) ? b.amo_condition : 'SERVICEABLE';
    const info = db.prepare(`
      INSERT INTO spare_parts (
        branch_id, part_code, part_number, name, category, brand, compatible_equipment,
        storage_location, stock_qty, min_stock, unit, unit_price,
        expected_life_days, reminder_before_days, durability_notes, notes,
        amo_condition, batch_lot_no, coc_number, shelf_life_until
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      targetBranchId,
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
      b.notes || '',
      amoCond,
      String(b.batch_lot_no || '').trim(),
      String(b.coc_number || '').trim(),
      String(b.shelf_life_until || '').trim()
    );
    if (stockQty > 0) {
      db.prepare(`
        INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, notes, created_by)
        VALUES (?, 'IN', ?, 'INITIAL', 'Stok awal pendaftaran spare part', ?)
      `).run(info.lastInsertRowid, stockQty, req.user.id);
    }
    db.exec('COMMIT');
    const created = enrichSparePartAmo(db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(info.lastInsertRowid));
    logAudit(req, {
      branchId: targetBranchId,
      action: 'CREATE',
      entityType: 'spare_part',
      entityId: created.id,
      entityCode: created.part_code,
      summary: `Mendaftarkan spare part ${created.part_code} — ${created.name} (Tag AMO: ${created.amo_condition}, CoC: ${created.coc_number || '-'}).`,
      after: { part_code: created.part_code, amo_condition: created.amo_condition, coc_number: created.coc_number, shelf_life_until: created.shelf_life_until },
    });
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
router.put('/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Spare part tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengubah stok milik cabang lain.' });
  }

  const b = req.body || {};
  const nextAmoCond = ['SERVICEABLE', 'QUARANTINE', 'UNSERVICEABLE'].includes(b.amo_condition)
    ? b.amo_condition
    : (existing.amo_condition || 'SERVICEABLE');

  try {
    db.prepare(`
      UPDATE spare_parts SET
        part_code = ?, part_number = ?, name = ?, category = ?, brand = ?,
        compatible_equipment = ?, storage_location = ?, min_stock = ?, unit = ?,
        unit_price = ?, expected_life_days = ?, reminder_before_days = ?, durability_notes = ?,
        notes = ?, amo_condition = ?, batch_lot_no = ?, coc_number = ?, shelf_life_until = ?,
        updated_at = datetime('now', 'localtime')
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
      nextAmoCond,
      b.batch_lot_no !== undefined ? String(b.batch_lot_no).trim() : (existing.batch_lot_no || ''),
      b.coc_number !== undefined ? String(b.coc_number).trim() : (existing.coc_number || ''),
      b.shelf_life_until !== undefined ? String(b.shelf_life_until).trim() : (existing.shelf_life_until || ''),
      id
    );
    const updated = enrichSparePartAmo(db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(id));
    res.json(updated);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Kode spare part "${b.part_code}" sudah digunakan.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// POST /api/parts/:id/incoming-inspect (AMO Incoming Inspection — Release QUARANTINE -> SERVICEABLE Tag Hijau)
router.post('/:id/incoming-inspect', requireAuth, (req, res) => {
  const canInspect =
    ['hq_admin', 'branch_admin', 'branch_lead'].includes(req.user.role) || Number(req.user.inspector_auth) === 1;
  if (!canInspect) {
    return res.status(403).json({ error: 'Hanya Inspector / Admin / Pimpinan Cabang yang dapat meloloskan Incoming Inspection.' });
  }
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Spare part tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menginspeksi spare part milik cabang lain.' });
  }

  const { coc_number, batch_lot_no, shelf_life_until, amo_condition = 'SERVICEABLE', notes } = req.body || {};
  const nextCond = ['SERVICEABLE', 'UNSERVICEABLE', 'QUARANTINE'].includes(amo_condition) ? amo_condition : 'SERVICEABLE';
  if (nextCond === 'SERVICEABLE' && !String(coc_number || existing.coc_number || '').trim()) {
    return res.status(400).json({ error: 'Nomor CoC / Form 1 wajib diisi untuk meloloskan part ke Tag Hijau (SERVICEABLE).' });
  }
  const nowIso = new Date().toISOString().slice(0, 19).replace('T', ' ');
  db.prepare(`
    UPDATE spare_parts
    SET amo_condition = ?, coc_number = ?, batch_lot_no = ?, shelf_life_until = ?,
        incoming_inspected_by = ?, incoming_inspected_at = ?,
        notes = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    nextCond,
    String(coc_number ?? existing.coc_number ?? '').trim(),
    String(batch_lot_no ?? existing.batch_lot_no ?? '').trim(),
    String(shelf_life_until ?? existing.shelf_life_until ?? '').trim(),
    req.user.full_name,
    nowIso,
    notes !== undefined ? String(notes) : existing.notes,
    id
  );
  const updated = enrichSparePartAmo(db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(id));
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'INCOMING_INSPECT',
    entityType: 'spare_part',
    entityId: id,
    entityCode: updated.part_code,
    summary: `Incoming Inspection ${updated.part_code} (${updated.name}): ${existing.amo_condition} → ${updated.amo_condition} (CoC: ${updated.coc_number || '-'}) oleh ${req.user.full_name}.`,
    before: { amo_condition: existing.amo_condition, coc_number: existing.coc_number },
    after: { amo_condition: updated.amo_condition, coc_number: updated.coc_number, incoming_inspected_by: updated.incoming_inspected_by },
  });
  res.json({ message: `Status AMO spare part diperbarui menjadi ${updated.amo_condition}.`, part: updated });
});

// POST /api/parts/:id/stock (Restock / Adjust stock)
router.post('/:id/stock', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const sp = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(id);
  if (!sp) return res.status(404).json({ error: 'Spare part tidak ditemukan.' });
  if (!hasBranchAccess(req, sp.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengubah stok milik cabang lain.' });
  }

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
router.delete('/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT branch_id FROM spare_parts WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Spare part tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menghapus spare part milik cabang lain.' });
  }
  db.prepare('DELETE FROM spare_parts WHERE id = ?').run(id);
  res.json({ message: 'Spare part berhasil dihapus.' });
});

// ================= PART REPLACEMENTS =================

// GET /api/parts/replacements/list (Tenant-scoped + server-side pagination)
router.get('/replacements/list', requireAuth, (req, res) => {
  const { search = '', equipment_id = '', reason = '', date_from = '', date_to = '', page, limit } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('e.branch_id = ?');
    params.push(branchScope);
  }

  if (search) {
    conditions.push('(r.part_name LIKE ? OR r.part_brand LIKE ? OR r.part_number LIKE ? OR r.old_serial_number LIKE ? OR r.new_serial_number LIKE ? OR e.code LIKE ? OR e.name LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q, q);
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
  const isPaginated = page !== undefined || limit !== undefined;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(200, Math.max(5, Number(limit) || 25));
  const offset = (pageNum - 1) * limitNum;

  const total = db.prepare(`
    SELECT COUNT(*) AS c
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    ${where}
  `).get(...params).c;

  const baseSql = `
    SELECT
      r.*,
      e.code AS equipment_code,
      e.name AS equipment_name,
      e.category AS equipment_category,
      b.code AS branch_code,
      b.name AS branch_name,
      sp.part_code AS spare_part_code,
      m.work_order_no AS maintenance_wo
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    LEFT JOIN spare_parts sp ON sp.id = r.spare_part_id
    LEFT JOIN maintenance_logs m ON m.id = r.maintenance_id
    ${where}
    ORDER BY r.replacement_date DESC, r.id DESC
  `;

  const rows = (isPaginated
    ? db.prepare(`${baseSql} LIMIT ? OFFSET ?`).all(...params, limitNum, offset)
    : db.prepare(baseSql).all(...params)
  ).map(enrichDurability);

  if (isPaginated) {
    return res.json({
      items: rows,
      total,
      page: pageNum,
      limit: limitNum,
      total_pages: Math.max(1, Math.ceil(total / limitNum)),
    });
  }
  res.json(rows);
});

// GET /api/parts/durability/reminders (Tenant-scoped + SQL-filtered + paginated)
router.get('/durability/reminders', requireAuth, (req, res) => {
  const { status = 'ALL', equipment_id = '', search = '', page, limit } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = ['r.is_active_installed = 1', 'r.expected_life_days > 0', 'r.next_service_due IS NOT NULL'];
  const params = [];

  if (branchScope) {
    conditions.push('e.branch_id = ?');
    params.push(branchScope);
  }
  if (equipment_id) {
    conditions.push('r.equipment_id = ?');
    params.push(Number(equipment_id));
  }
  if (search) {
    conditions.push('(r.part_name LIKE ? OR r.part_brand LIKE ? OR r.part_number LIKE ? OR e.code LIKE ? OR e.name LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q);
  }
  if (status === 'ALERT') {
    conditions.push("date(r.next_service_due, '-' || COALESCE(r.reminder_before_days, 30) || ' days') <= date('now', 'localtime')");
  } else if (status === 'HEALTHY') {
    conditions.push("date(r.next_service_due, '-' || COALESCE(r.reminder_before_days, 30) || ' days') > date('now', 'localtime')");
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const isPaginated = page !== undefined || limit !== undefined;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(200, Math.max(5, Number(limit) || 25));
  const offset = (pageNum - 1) * limitNum;

  const total = db.prepare(`
    SELECT COUNT(*) AS c
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    ${where}
  `).get(...params).c;

  const alertTotal = branchScope
    ? db.prepare(`
        SELECT COUNT(*) AS c
        FROM part_replacements r
        JOIN equipment e ON e.id = r.equipment_id
        WHERE e.branch_id = ? AND r.is_active_installed = 1 AND r.expected_life_days > 0 AND r.next_service_due IS NOT NULL
          AND date(r.next_service_due, '-' || COALESCE(r.reminder_before_days, 30) || ' days') <= date('now', 'localtime')
      `).get(branchScope).c
    : db.prepare(`
        SELECT COUNT(*) AS c
        FROM part_replacements r
        WHERE r.is_active_installed = 1 AND r.expected_life_days > 0 AND r.next_service_due IS NOT NULL
          AND date(r.next_service_due, '-' || COALESCE(r.reminder_before_days, 30) || ' days') <= date('now', 'localtime')
      `).get().c;

  const baseSql = `
    SELECT
      r.*,
      e.code AS equipment_code,
      e.name AS equipment_name,
      e.category AS equipment_category,
      e.location AS equipment_location,
      b.code AS branch_code,
      b.name AS branch_name,
      sp.part_code AS spare_part_code
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    LEFT JOIN spare_parts sp ON sp.id = r.spare_part_id
    ${where}
    ORDER BY r.next_service_due ASC
  `;

  const rows = (isPaginated
    ? db.prepare(`${baseSql} LIMIT ? OFFSET ?`).all(...params, limitNum, offset)
    : db.prepare(baseSql).all(...params)
  ).map(enrichDurability);

  if (isPaginated) {
    return res.json({
      items: rows,
      total,
      alert_total: alertTotal,
      page: pageNum,
      limit: limitNum,
      total_pages: Math.max(1, Math.ceil(total / limitNum)),
    });
  }
  res.json(rows);
});

// POST /api/parts/replacements
router.post('/replacements', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.equipment_id || !b.replacement_date || (!b.part_name && !b.spare_part_id)) {
    return res.status(400).json({ error: 'Alat, tanggal ganti, dan nama part/suku cadang wajib diisi.' });
  }

  const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(Number(b.equipment_id));
  if (!eq) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  if (!hasBranchAccess(req, eq.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mencatat pergantian part pada peralatan milik cabang lain.' });
  }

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
        if (sp.amo_condition && sp.amo_condition !== 'SERVICEABLE') {
          try { db.exec('ROLLBACK'); } catch {}
          return res.status(400).json({
            error: `Standar AMO: Suku cadang "${sp.part_code} — ${sp.name}" berstatus ${sp.amo_condition} (bukan Tag Hijau / SERVICEABLE) dan tidak boleh dipasang sebelum lulus Incoming Inspection.`,
          });
        }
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

// PUT /api/parts/replacements/:id
router.put('/replacements/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT r.*, e.branch_id FROM part_replacements r JOIN equipment e ON e.id = r.equipment_id WHERE r.id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Catatan part tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat mengubah catatan milik cabang lain.' });
  }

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
router.delete('/replacements/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT r.id, e.branch_id FROM part_replacements r JOIN equipment e ON e.id = r.equipment_id WHERE r.id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Riwayat pergantian part tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menghapus riwayat milik cabang lain.' });
  }
  db.prepare('DELETE FROM part_replacements WHERE id = ?').run(id);
  res.json({ message: 'Riwayat pergantian part berhasil dihapus.' });
});

export default router;

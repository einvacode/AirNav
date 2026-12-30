import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { enrichDurability } from '../durability.js';
import { hasBranchAccess, resolveBranchScope, resolveTargetBranchId } from '../tenant.js';
import { logAudit } from '../audit.js';

const router = express.Router();

// GET /api/equipment/options?search=...&limit=30 (Tenant-scoped lightweight picker)
router.get('/options', requireAuth, (req, res) => {
  const search = String(req.query.search || '').trim();
  const limit = Math.min(100, Math.max(5, Number(req.query.limit) || 30));
  const branchScope = resolveBranchScope(req);
  const conds = [];
  const params = [];

  if (branchScope) {
    conds.push('e.branch_id = ?');
    params.push(branchScope);
  }
  if (search) {
    const q = `%${search}%`;
    conds.push('(e.code LIKE ? OR e.name LIKE ? OR e.serial_number LIKE ? OR e.location LIKE ?)');
    params.push(q, q, q, q);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const order = search
    ? 'ORDER BY CASE WHEN UPPER(e.code) LIKE UPPER(?) THEN 0 ELSE 1 END, e.code ASC'
    : 'ORDER BY e.category ASC, e.code ASC';
  if (search) params.push(`${search}%`);

  const rows = db.prepare(`
    SELECT e.id, e.code, e.name, e.category, e.location, e.status, e.branch_id, b.code AS branch_code
    FROM equipment e
    LEFT JOIN branches b ON b.id = e.branch_id
    ${where}
    ${order}
    LIMIT ?
  `).all(...params, limit);
  res.json(rows);
});

// GET /api/equipment (Tenant-scoped + server-side pagination)
router.get('/', requireAuth, (req, res) => {
  const { search = '', category = '', status = '', page, limit } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('e.branch_id = ?');
    params.push(branchScope);
  }
  if (search) {
    conditions.push('(e.code LIKE ? OR e.name LIKE ? OR e.serial_number LIKE ? OR e.brand LIKE ? OR e.model LIKE ? OR e.location LIKE ? OR e.asset_number LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q, q, q);
  }
  if (category && category !== 'ALL') {
    conditions.push('e.category = ?');
    params.push(category);
  }
  if (status && status !== 'ALL') {
    conditions.push('e.status = ?');
    params.push(status);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const isPaginated = page !== undefined || limit !== undefined;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(200, Math.max(5, Number(limit) || 25));
  const offset = (pageNum - 1) * limitNum;

  const total = db.prepare(`SELECT COUNT(*) AS c FROM equipment e ${where}`).get(...params).c;

  const baseSql = `
    SELECT e.*, b.code AS branch_code, b.name AS branch_name
    FROM equipment e
    LEFT JOIN branches b ON b.id = e.branch_id
    ${where}
    ORDER BY e.category ASC, e.code ASC
  `;
  const rows = isPaginated
    ? db.prepare(`${baseSql} LIMIT ? OFFSET ?`).all(...params, limitNum, offset)
    : db.prepare(baseSql).all(...params);

  // Batch-load aggregated stats ONLY for the visible rows (eliminates N+1 subqueries!)
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const ph = ids.map(() => '?').join(',');

    const maintStats = new Map(
      db.prepare(`SELECT equipment_id, COUNT(*) AS cnt, MAX(start_date) AS last_dt FROM maintenance_logs WHERE equipment_id IN (${ph}) GROUP BY equipment_id`)
        .all(...ids)
        .map((x) => [x.equipment_id, x])
    );
    const repStats = new Map(
      db.prepare(`SELECT equipment_id, COUNT(*) AS cnt FROM part_replacements WHERE equipment_id IN (${ph}) GROUP BY equipment_id`)
        .all(...ids)
        .map((x) => [x.equipment_id, x.cnt])
    );
    const pmStats = new Map(
      db.prepare(`SELECT equipment_id, MIN(next_due_date) AS next_dt FROM pm_schedules WHERE equipment_id IN (${ph}) AND is_active = 1 GROUP BY equipment_id`)
        .all(...ids)
        .map((x) => [x.equipment_id, x.next_dt])
    );

    for (const r of rows) {
      const ms = maintStats.get(r.id);
      r.maintenance_count = ms ? ms.cnt : 0;
      r.last_maintenance_date = ms ? ms.last_dt : null;
      r.replacement_count = repStats.get(r.id) || 0;
      r.next_pm_date = pmStats.get(r.id) || null;
    }
  }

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

// GET /api/equipment/lookup?q=... (Tenant-scoped QR/code lookup)
router.get('/lookup', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'Parameter pencarian kosong.' });

  let eq = null;
  const idMatch = q.match(/\/equipment\/(\d+)/);
  if (idMatch) {
    eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(Number(idMatch[1]));
  }
  if (!eq) {
    eq = db
      .prepare('SELECT * FROM equipment WHERE UPPER(code) = UPPER(?) OR UPPER(serial_number) = UPPER(?) OR UPPER(asset_number) = UPPER(?)')
      .get(q, q, q);
  }
  if (!eq) return res.status(404).json({ error: `Alat dengan kode/SN "${q}" tidak ditemukan.` });
  if (!hasBranchAccess(req, eq.branch_id)) {
    return res.status(403).json({ error: 'Peralatan ini milik cabang/lokasi lain.' });
  }
  res.json(eq);
});

// GET /api/equipment/:id (Tenant-checked full history card)
router.get('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const equipment = db.prepare(`
    SELECT e.*, b.code AS branch_code, b.name AS branch_name
    FROM equipment e
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE e.id = ?
  `).get(id);
  if (!equipment) {
    return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  }
  if (!hasBranchAccess(req, equipment.branch_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki akses ke peralatan milik cabang lain.' });
  }

  const maintenanceRaw = db.prepare(`
    SELECT * FROM maintenance_logs
    WHERE equipment_id = ?
    ORDER BY start_date DESC, id DESC
  `).all(id);

  const replacements = db.prepare(`
    SELECT r.*, sp.part_code AS spare_part_code
    FROM part_replacements r
    LEFT JOIN spare_parts sp ON sp.id = r.spare_part_id
    WHERE r.equipment_id = ?
    ORDER BY r.replacement_date DESC, r.id DESC
  `).all(id).map(enrichDurability);

  const partsByMaint = new Map();
  for (const rp of replacements) {
    if (!rp.maintenance_id) continue;
    if (!partsByMaint.has(rp.maintenance_id)) partsByMaint.set(rp.maintenance_id, []);
    partsByMaint.get(rp.maintenance_id).push(rp);
  }
  const maintenance = maintenanceRaw.map((m) => ({
    ...m,
    replaced_parts: partsByMaint.get(m.id) || [],
    parts_replaced_count: (partsByMaint.get(m.id) || []).length,
  }));

  const today = new Date().toISOString().slice(0, 10);
  const in7Days = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const schedules = db.prepare(`
    SELECT * FROM pm_schedules
    WHERE equipment_id = ?
    ORDER BY is_active DESC, next_due_date ASC
  `).all(id).map((s) => {
    let due_status = 'ON_TRACK';
    if (!s.is_active) due_status = 'INACTIVE';
    else if (s.next_due_date < today) due_status = 'OVERDUE';
    else if (s.next_due_date <= in7Days) due_status = 'DUE_SOON';
    return {
      ...s,
      checklist: safeParseJson(s.checklist, []),
      due_status,
    };
  });

  const attachments = db.prepare(`
    SELECT a.*, u.full_name AS uploaded_by_name
    FROM attachments a
    LEFT JOIN users u ON u.id = a.uploaded_by
    WHERE a.equipment_id = ?
    ORDER BY a.uploaded_at DESC, a.id DESC
  `).all(id);

  const config_changes = db.prepare(`
    SELECT * FROM config_changes
    WHERE equipment_id = ?
    ORDER BY change_date DESC, id DESC
  `).all(id);

  // Build unified chronological lifecycle timeline
  const timeline = [];
  if (equipment.purchase_date) {
    timeline.push({
      id: `purchase-${equipment.id}`,
      date: equipment.purchase_date,
      kind: 'PURCHASE',
      title: 'Pengadaan / Pembelian Peralatan',
      subtitle: equipment.vendor ? `Vendor: ${equipment.vendor}` : 'Pengadaan Aset',
      details: [
        equipment.po_number ? `No. PO/Kontrak: ${equipment.po_number}` : null,
        equipment.purchase_price ? `Nilai: Rp ${Number(equipment.purchase_price).toLocaleString('id-ID')}` : null,
        equipment.warranty_until ? `Garansi s/d: ${equipment.warranty_until}` : null,
      ].filter(Boolean).join(' • '),
    });
  }
  if (equipment.install_date) {
    timeline.push({
      id: `install-${equipment.id}`,
      date: equipment.install_date,
      kind: 'INSTALL',
      title: 'Pemasangan / Instalasi di Lokasi',
      subtitle: equipment.location,
      details: equipment.ba_install_number ? `No. Berita Acara: ${equipment.ba_install_number}` : 'Instalasi fisik & integrasi sistem',
    });
  }
  if (equipment.commissioning_date) {
    timeline.push({
      id: `comm-${equipment.id}`,
      date: equipment.commissioning_date,
      kind: 'COMMISSIONING',
      title: 'Commissioning & Mulai Operasi (Serviceable)',
      subtitle: equipment.ba_install_number || 'Uji Fungsi / SAT',
      details: 'Peralatan dinyatakan laik operasi dan masuk layanan navigasi penerbangan.',
    });
  }
  for (const m of maintenance) {
    timeline.push({
      id: `maint-${m.id}`,
      date: m.start_date,
      kind: 'MAINTENANCE',
      subkind: m.type,
      title: m.title,
      subtitle: `${m.work_order_no ? m.work_order_no + ' • ' : ''}Teknisi: ${m.technician_name}`,
      details: m.actions_taken,
      meta: {
        condition_before: m.condition_before,
        condition_after: m.condition_after,
        downtime_minutes: m.downtime_minutes,
        measurements: m.measurements,
      },
      ref_id: m.id,
    });
  }
  for (const r of replacements) {
    timeline.push({
      id: `part-${r.id}`,
      date: r.replacement_date,
      kind: 'PART_REPLACEMENT',
      subkind: r.reason,
      title: `Pergantian Part: ${r.part_name} (${r.quantity} ${r.unit})`,
      subtitle: `P/N: ${r.part_number || '-'} • Teknisi: ${r.technician_name}`,
      details: [
        r.old_serial_number ? `S/N Lama: ${r.old_serial_number}` : null,
        r.new_serial_number ? `S/N Baru: ${r.new_serial_number}` : null,
        r.notes || null,
      ].filter(Boolean).join(' • '),
      ref_id: r.id,
    });
  }

  timeline.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const totalCost =
    maintenance.reduce((acc, m) => acc + (Number(m.cost) || 0), 0) +
    replacements.reduce((acc, r) => acc + (Number(r.unit_cost) || 0) * (Number(r.quantity) || 1), 0);

  const totalDowntimeMinutes = maintenance.reduce((acc, m) => acc + (Number(m.downtime_minutes) || 0), 0);

  res.json({
    equipment,
    maintenance,
    replacements,
    schedules,
    attachments,
    config_changes,
    timeline,
    summary: {
      maintenance_count: maintenance.length,
      replacement_count: replacements.length,
      attachment_count: attachments.length,
      total_downtime_minutes: totalDowntimeMinutes,
      total_maintenance_cost: totalCost,
    },
  });
});

// POST /api/equipment
router.post('/', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.code || !b.name || !b.category || !b.location) {
    return res.status(400).json({ error: 'Kode alat, nama alat, kategori, dan lokasi wajib diisi.' });
  }
  let targetBranchId = resolveTargetBranchId(req, b.branch_id);
  if (!targetBranchId) {
    const first = db.prepare('SELECT id FROM branches ORDER BY id ASC LIMIT 1').get();
    targetBranchId = first ? first.id : null;
  }
  const branchRow = targetBranchId ? db.prepare('SELECT name FROM branches WHERE id = ?').get(targetBranchId) : null;

  try {
    const info = db.prepare(`
      INSERT INTO equipment (
        branch_id, code, name, category, sub_category, brand, model, serial_number, asset_number,
        location, unit_branch, status, purchase_date, purchase_price, vendor, po_number,
        warranty_until, install_date, commissioning_date, ba_install_number, expected_life_years,
        frequency, power_rating, specs_notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      targetBranchId,
      String(b.code).trim().toUpperCase(),
      String(b.name).trim(),
      b.category,
      b.sub_category || '',
      b.brand || '',
      b.model || '',
      b.serial_number || '',
      b.asset_number || '',
      String(b.location).trim(),
      b.unit_branch || branchRow?.name || 'Cabang Utama',
      b.status || 'NORMAL',
      b.purchase_date || null,
      Number(b.purchase_price) || 0,
      b.vendor || '',
      b.po_number || '',
      b.warranty_until || null,
      b.install_date || null,
      b.commissioning_date || null,
      b.ba_install_number || '',
      Number(b.expected_life_years) || 10,
      b.frequency || '',
      b.power_rating || '',
      b.specs_notes || '',
      req.user.id
    );
    const created = db.prepare('SELECT * FROM equipment WHERE id = ?').get(info.lastInsertRowid);
    logAudit(req, {
      branchId: created.branch_id,
      action: 'CREATE',
      entityType: 'equipment',
      entityId: created.id,
      entityCode: created.code,
      summary: `Mendaftarkan peralatan baru ${created.code} — ${created.name} (${created.category}).`,
      after: { code: created.code, name: created.name, category: created.category, status: created.status, location: created.location },
    });
    res.status(201).json(created);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Kode alat "${b.code}" sudah terdaftar.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/equipment/:id
router.put('/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki akses untuk mengubah peralatan milik cabang lain.' });
  }

  const b = req.body || {};
  const nextBranchId = req.user.role === 'hq_admin' && b.branch_id ? Number(b.branch_id) : existing.branch_id;
  try {
    db.prepare(`
      UPDATE equipment SET
        branch_id = ?, code = ?, name = ?, category = ?, sub_category = ?, brand = ?, model = ?,
        serial_number = ?, asset_number = ?, location = ?, unit_branch = ?, status = ?,
        purchase_date = ?, purchase_price = ?, vendor = ?, po_number = ?, warranty_until = ?,
        install_date = ?, commissioning_date = ?, ba_install_number = ?, expected_life_years = ?,
        frequency = ?, power_rating = ?, specs_notes = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(
      nextBranchId,
      b.code ? String(b.code).trim().toUpperCase() : existing.code,
      b.name !== undefined ? String(b.name).trim() : existing.name,
      b.category ?? existing.category,
      b.sub_category ?? existing.sub_category,
      b.brand ?? existing.brand,
      b.model ?? existing.model,
      b.serial_number ?? existing.serial_number,
      b.asset_number ?? existing.asset_number,
      b.location !== undefined ? String(b.location).trim() : existing.location,
      b.unit_branch ?? existing.unit_branch,
      b.status ?? existing.status,
      b.purchase_date !== undefined ? (b.purchase_date || null) : existing.purchase_date,
      b.purchase_price !== undefined ? Number(b.purchase_price) || 0 : existing.purchase_price,
      b.vendor ?? existing.vendor,
      b.po_number ?? existing.po_number,
      b.warranty_until !== undefined ? (b.warranty_until || null) : existing.warranty_until,
      b.install_date !== undefined ? (b.install_date || null) : existing.install_date,
      b.commissioning_date !== undefined ? (b.commissioning_date || null) : existing.commissioning_date,
      b.ba_install_number ?? existing.ba_install_number,
      b.expected_life_years !== undefined ? Number(b.expected_life_years) || 10 : existing.expected_life_years,
      b.frequency ?? existing.frequency,
      b.power_rating ?? existing.power_rating,
      b.specs_notes ?? existing.specs_notes,
      id
    );
    const updated = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id);
    logAudit(req, {
      branchId: updated.branch_id,
      action: 'UPDATE',
      entityType: 'equipment',
      entityId: id,
      entityCode: updated.code,
      summary: `Memperbarui data peralatan ${updated.code} (${updated.name}) — status: ${existing.status} → ${updated.status}.`,
      before: { name: existing.name, status: existing.status, location: existing.location, serial_number: existing.serial_number },
      after: { name: updated.name, status: updated.status, location: updated.location, serial_number: updated.serial_number },
    });
    res.json(updated);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Kode alat "${b.code}" sudah terdaftar.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/equipment/:id/redundancy (Quick update Channel A/B, Active Channel & Firmware)
router.put('/:id/redundancy', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) return res.status(403).json({ error: 'Akses ditolak.' });

  const b = req.body || {};
  db.prepare(`
    UPDATE equipment
    SET redundancy_mode = ?, channel_a_status = ?, channel_b_status = ?,
        active_channel = ?, firmware_version = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    b.redundancy_mode ?? existing.redundancy_mode,
    b.channel_a_status ?? existing.channel_a_status,
    b.channel_b_status ?? existing.channel_b_status,
    b.active_channel ?? existing.active_channel,
    b.firmware_version !== undefined ? String(b.firmware_version).trim() : (existing.firmware_version || ''),
    id
  );
  const updated = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id);
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'UPDATE',
    entityType: 'equipment',
    entityId: id,
    entityCode: existing.code,
    summary: `Update Redundansi ${existing.code}: Ch-A=${updated.channel_a_status}, Ch-B=${updated.channel_b_status}, Aktif=${updated.active_channel}.`,
    before: { channel_a_status: existing.channel_a_status, channel_b_status: existing.channel_b_status, active_channel: existing.active_channel },
    after: { channel_a_status: updated.channel_a_status, channel_b_status: updated.channel_b_status, active_channel: updated.active_channel },
  });
  res.json(updated);
});

// POST /api/equipment/:id/config-changes (Log Firmware / Software / Parameter Change Management)
router.post('/:id/config-changes', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) return res.status(403).json({ error: 'Akses ditolak.' });

  const b = req.body || {};
  if (!b.version_after || !b.change_reason) {
    return res.status(400).json({ error: 'Versi baru dan alasan perubahan konfigurasi wajib diisi.' });
  }
  const info = db
    .prepare(`
      INSERT INTO config_changes (
        branch_id, equipment_id, change_date, change_type, version_before, version_after,
        change_reason, rollback_plan, performed_by, approved_by, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      existing.branch_id,
      id,
      b.change_date || new Date().toISOString().slice(0, 10),
      b.change_type || 'FIRMWARE',
      String(b.version_before || existing.firmware_version || '').trim(),
      String(b.version_after).trim(),
      String(b.change_reason).trim(),
      String(b.rollback_plan || '').trim(),
      String(b.performed_by || req.user.full_name).trim(),
      String(b.approved_by || '').trim(),
      String(b.notes || '').trim(),
      req.user.id
    );

  // Sync latest firmware/software version onto equipment card automatically
  if (['FIRMWARE', 'SOFTWARE'].includes(b.change_type || 'FIRMWARE')) {
    db.prepare("UPDATE equipment SET firmware_version = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
      .run(String(b.version_after).trim(), id);
  }

  const created = db.prepare('SELECT * FROM config_changes WHERE id = ?').get(info.lastInsertRowid);
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'CONFIG_CHANGE',
    entityType: 'equipment',
    entityId: id,
    entityCode: existing.code,
    summary: `Perubahan ${created.change_type} pada ${existing.code}: ${created.version_before || '-'} → ${created.version_after} (${created.change_reason}).`,
  });
  res.status(201).json(created);
});

// DELETE /api/equipment/:id (HQ Admin or Branch Admin for own branch)
router.delete('/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT branch_id, code, name, category FROM equipment WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) {
    return res.status(403).json({ error: 'Tidak dapat menghapus peralatan milik cabang lain.' });
  }
  db.prepare('DELETE FROM equipment WHERE id = ?').run(id);
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'DELETE',
    entityType: 'equipment',
    entityId: id,
    entityCode: existing.code,
    summary: `Menghapus peralatan ${existing.code} — ${existing.name}.`,
    before: existing,
  });
  res.json({ message: 'Peralatan berhasil dihapus.' });
});

function safeParseJson(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export default router;

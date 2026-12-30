import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { hasBranchAccess, resolveBranchScope, resolveTargetBranchId } from '../tenant.js';
import { logAudit } from '../audit.js';

const router = express.Router();

// ==================== 1. RMA MODULE REPAIR TRACKING (WORKSHOP YIA / VENDOR OEM) ====================

// GET /api/logistics/rma
router.get('/rma', requireAuth, (req, res) => {
  const { status = '' } = req.query;
  const branchScope = resolveBranchScope(req);
  const where = branchScope ? 'WHERE r.branch_id = ?' : '';
  const params = branchScope ? [branchScope] : [];

  const allRows = db
    .prepare(`
      SELECT r.*, e.code AS equipment_code, e.name AS equipment_name,
             b.code AS branch_code, b.name AS branch_name
      FROM rma_repairs r
      LEFT JOIN equipment e ON e.id = r.equipment_id
      LEFT JOIN branches b ON b.id = r.branch_id
      ${where}
      ORDER BY (CASE WHEN r.status IN ('COMPLETED_SERVICEABLE','BER_SCRAP') THEN 1 ELSE 0 END), r.id DESC
    `)
    .all(...params);

  const summary = {
    total: allRows.length,
    in_transit_or_repair: allRows.filter((r) => ['SENT', 'RECEIVED_AT_VENDOR', 'IN_REPAIR'].includes(r.status)).length,
    returned: allRows.filter((r) => r.status === 'RETURNED').length,
    completed: allRows.filter((r) => r.status === 'COMPLETED_SERVICEABLE').length,
    total_cost: allRows.reduce((acc, r) => acc + (Number(r.repair_cost) || 0), 0),
  };
  const items = status && status !== 'ALL' ? allRows.filter((r) => r.status === status) : allRows;
  res.json({ items, summary });
});

// POST /api/logistics/rma
router.post('/rma', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.part_name || !b.destination_name || !b.sent_date) {
    return res.status(400).json({ error: 'Nama modul/part, tujuan workshop/vendor, dan tanggal kirim wajib diisi.' });
  }
  let targetBranchId = resolveTargetBranchId(req, b.branch_id);
  const eqId = b.equipment_id ? Number(b.equipment_id) : null;
  if (eqId) {
    const eq = db.prepare('SELECT id, branch_id FROM equipment WHERE id = ?').get(eqId);
    if (eq) {
      if (!hasBranchAccess(req, eq.branch_id)) return res.status(403).json({ error: 'Akses ditolak.' });
      targetBranchId = eq.branch_id;
    }
  }
  if (!targetBranchId) targetBranchId = db.prepare('SELECT id FROM branches ORDER BY id ASC LIMIT 1').get()?.id || null;
  const brCode = targetBranchId ? db.prepare('SELECT code FROM branches WHERE id = ?').get(targetBranchId)?.code || 'HQ' : 'HQ';
  const nextSeq = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM rma_repairs').get().n;
  const rmaNo = String(b.rma_no || '').trim() || `RMA-${brCode}-${new Date().getFullYear()}-${String(nextSeq).padStart(3, '0')}`;

  const info = db
    .prepare(`
      INSERT INTO rma_repairs (
        branch_id, equipment_id, rma_no, part_name, part_number, serial_number,
        destination_type, destination_name, shipment_no, sent_date, estimated_return_date,
        repair_cost, status, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      targetBranchId,
      eqId,
      rmaNo,
      String(b.part_name).trim(),
      String(b.part_number || '').trim(),
      String(b.serial_number || '').trim(),
      b.destination_type || 'WORKSHOP_YIA',
      String(b.destination_name).trim(),
      String(b.shipment_no || '').trim(),
      b.sent_date,
      b.estimated_return_date || null,
      Number(b.repair_cost) || 0,
      b.status || 'SENT',
      String(b.notes || '').trim(),
      req.user.id
    );

  const created = db.prepare('SELECT * FROM rma_repairs WHERE id = ?').get(info.lastInsertRowid);
  logAudit(req, {
    branchId: targetBranchId,
    branchCode: brCode,
    action: 'CREATE',
    entityType: 'rma_repair',
    entityId: created.id,
    entityCode: rmaNo,
    summary: `Mengirim modul ${created.part_name} (S/N: ${created.serial_number || '-'}) ke ${created.destination_name} (${rmaNo}).`,
  });
  res.status(201).json(created);
});

// PUT /api/logistics/rma/:id
router.put('/rma/:id', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM rma_repairs WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Data RMA tidak ditemukan.' });
  if (!hasBranchAccess(req, existing.branch_id)) return res.status(403).json({ error: 'Akses ditolak.' });

  const b = req.body || {};
  const nextStatus = b.status ?? existing.status;
  const returnedDate =
    b.returned_date !== undefined
      ? (b.returned_date || null)
      : (['RETURNED', 'COMPLETED_SERVICEABLE'].includes(nextStatus) && !existing.returned_date
          ? new Date().toISOString().slice(0, 10)
          : existing.returned_date);

  db.prepare(`
    UPDATE rma_repairs SET
      part_name = ?, part_number = ?, serial_number = ?, destination_type = ?, destination_name = ?,
      shipment_no = ?, sent_date = ?, estimated_return_date = ?, returned_date = ?,
      repair_cost = ?, status = ?, notes = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    b.part_name ?? existing.part_name,
    b.part_number ?? existing.part_number,
    b.serial_number ?? existing.serial_number,
    b.destination_type ?? existing.destination_type,
    b.destination_name ?? existing.destination_name,
    b.shipment_no ?? existing.shipment_no,
    b.sent_date ?? existing.sent_date,
    b.estimated_return_date !== undefined ? (b.estimated_return_date || null) : existing.estimated_return_date,
    returnedDate,
    b.repair_cost !== undefined ? Number(b.repair_cost) || 0 : existing.repair_cost,
    nextStatus,
    b.notes ?? existing.notes,
    id
  );

  const updated = db.prepare('SELECT * FROM rma_repairs WHERE id = ?').get(id);
  logAudit(req, {
    branchId: existing.branch_id,
    action: 'UPDATE',
    entityType: 'rma_repair',
    entityId: id,
    entityCode: updated.rma_no,
    summary: `Update status RMA ${updated.rma_no} (${updated.part_name}): ${existing.status} → ${updated.status}.`,
  });
  res.json(updated);
});

// ==================== 2. MUTASI & PINJAM-PAKAI SPARE PART ANTAR CABANG ====================

// GET /api/logistics/transfers
router.get('/transfers', requireAuth, (req, res) => {
  const branchScope = resolveBranchScope(req);
  const where = branchScope ? 'WHERE (t.from_branch_id = ? OR t.to_branch_id = ?)' : '';
  const params = branchScope ? [branchScope, branchScope] : [];

  const rows = db
    .prepare(`
      SELECT t.*,
             fb.code AS from_branch_code, fb.name AS from_branch_name,
             tb.code AS to_branch_code, tb.name AS to_branch_name,
             sp.part_code AS spare_part_code
      FROM part_transfers t
      JOIN branches fb ON fb.id = t.from_branch_id
      JOIN branches tb ON tb.id = t.to_branch_id
      LEFT JOIN spare_parts sp ON sp.id = t.spare_part_id
      ${where}
      ORDER BY t.id DESC
    `)
    .all(...params);

  const summary = {
    total: rows.length,
    requested: rows.filter((r) => r.status === 'REQUESTED').length,
    in_transit: rows.filter((r) => r.status === 'APPROVED_SHIPPED').length,
    active_loans: rows.filter((r) => r.transfer_type === 'PINJAM_PAKAI' && r.status === 'RECEIVED').length,
  };
  res.json({ items: rows, summary });
});

// POST /api/logistics/transfers
router.post('/transfers', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead', 'technician'), (req, res) => {
  const b = req.body || {};
  const fromBranchId = Number(b.from_branch_id);
  const toBranchId = Number(b.to_branch_id || req.user.branch_id);
  if (!fromBranchId || !toBranchId || fromBranchId === toBranchId) {
    return res.status(400).json({ error: 'Cabang asal dan cabang tujuan wajib dipilih dan tidak boleh sama.' });
  }
  const spId = b.spare_part_id ? Number(b.spare_part_id) : null;
  let partName = String(b.part_name || '').trim();
  let partNumber = String(b.part_number || '').trim();
  let unit = String(b.unit || 'Unit').trim();
  if (spId) {
    const sp = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(spId);
    if (sp) {
      if (!partName) partName = sp.name;
      if (!partNumber) partNumber = sp.part_number;
      if (!b.unit) unit = sp.unit;
    }
  }
  if (!partName) return res.status(400).json({ error: 'Nama suku cadang wajib diisi.' });

  const nextSeq = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM part_transfers').get().n;
  const trfNo = `TRF-${new Date().getFullYear()}-${String(nextSeq).padStart(3, '0')}`;

  const info = db
    .prepare(`
      INSERT INTO part_transfers (
        transfer_no, from_branch_id, to_branch_id, spare_part_id, part_name, part_number,
        quantity, unit, transfer_type, urgency, shipment_no, requested_by, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?)
    `)
    .run(
      trfNo,
      fromBranchId,
      toBranchId,
      spId,
      partName,
      partNumber,
      Math.max(1, Number(b.quantity) || 1),
      unit,
      b.transfer_type === 'MUTASI_PERMANEN' ? 'MUTASI_PERMANEN' : 'PINJAM_PAKAI',
      b.urgency === 'EMERGENCY' ? 'EMERGENCY' : 'NORMAL',
      String(b.shipment_no || '').trim(),
      String(b.requested_by || req.user.full_name).trim(),
      String(b.notes || '').trim()
    );

  const created = db.prepare('SELECT * FROM part_transfers WHERE id = ?').get(info.lastInsertRowid);
  logAudit(req, {
    branchId: toBranchId,
    action: 'CREATE',
    entityType: 'part_transfer',
    entityId: created.id,
    entityCode: trfNo,
    summary: `Pengajuan ${created.transfer_type} (${created.urgency}) ${created.part_name} x${created.quantity} (${trfNo}).`,
  });
  res.status(201).json(created);
});

// POST /api/logistics/transfers/:id/approve-ship (Source branch / HQ approves & ships — deducts source stock!)
router.post('/transfers/:id/approve-ship', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead'), (req, res) => {
  const id = Number(req.params.id);
  const trf = db.prepare('SELECT * FROM part_transfers WHERE id = ?').get(id);
  if (!trf) return res.status(404).json({ error: 'Mutasi tidak ditemukan.' });
  if (req.user.role !== 'hq_admin' && Number(req.user.branch_id) !== Number(trf.from_branch_id)) {
    return res.status(403).json({ error: 'Hanya Admin/Pimpinan Cabang Asal atau Super Admin Pusat yang dapat menyetujui pengiriman.' });
  }
  if (trf.status !== 'REQUESTED') {
    return res.status(409).json({ error: `Status mutasi saat ini ${trf.status}.` });
  }

  db.exec('BEGIN');
  try {
    if (trf.spare_part_id) {
      const sp = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(trf.spare_part_id);
      if (sp) {
        const nextQty = Math.max(0, sp.stock_qty - trf.quantity);
        db.prepare("UPDATE spare_parts SET stock_qty = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
          .run(nextQty, sp.id);
        db.prepare(`
          INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, reference_id, notes, created_by)
          VALUES (?, 'OUT', ?, 'TRANSFER', ?, ?, ?)
        `).run(sp.id, trf.quantity, id, `Pengiriman ${trf.transfer_type} ${trf.transfer_no}`, req.user.id);
      }
    }
    db.prepare(`
      UPDATE part_transfers
      SET status = 'APPROVED_SHIPPED', approved_by = ?, shipment_no = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(req.user.full_name, String(req.body?.shipment_no || trf.shipment_no || '').trim(), id);
    db.exec('COMMIT');
    res.json({ message: `Mutasi ${trf.transfer_no} disetujui & dikirim.`, transfer: db.prepare('SELECT * FROM part_transfers WHERE id = ?').get(id) });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// POST /api/logistics/transfers/:id/receive (Destination branch confirms receipt — adds stock to destination!)
router.post('/transfers/:id/receive', requireAuth, requireRole('hq_admin', 'branch_admin', 'branch_lead', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const trf = db.prepare('SELECT * FROM part_transfers WHERE id = ?').get(id);
  if (!trf) return res.status(404).json({ error: 'Mutasi tidak ditemukan.' });
  if (req.user.role !== 'hq_admin' && Number(req.user.branch_id) !== Number(trf.to_branch_id)) {
    return res.status(403).json({ error: 'Hanya cabang tujuan atau Super Admin Pusat yang dapat mengonfirmasi penerimaan.' });
  }
  if (trf.status !== 'APPROVED_SHIPPED') {
    return res.status(409).json({ error: `Mutasi belum berstatus dikirim (status: ${trf.status}).` });
  }

  db.exec('BEGIN');
  try {
    // Credit destination branch stock if matching part_number exists, otherwise create new stock record in QUARANTINE/SERVICEABLE
    const existingDest = trf.part_number
      ? db.prepare('SELECT * FROM spare_parts WHERE branch_id = ? AND part_number = ? LIMIT 1').get(trf.to_branch_id, trf.part_number)
      : null;

    if (existingDest) {
      db.prepare("UPDATE spare_parts SET stock_qty = stock_qty + ?, amo_condition = 'SERVICEABLE', updated_at = datetime('now', 'localtime') WHERE id = ?")
        .run(trf.quantity, existingDest.id);
      db.prepare(`
        INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, reference_id, notes, created_by)
        VALUES (?, 'IN', ?, 'TRANSFER', ?, ?, ?)
      `).run(existingDest.id, trf.quantity, id, `Penerimaan ${trf.transfer_type} ${trf.transfer_no}`, req.user.id);
    }

    db.prepare(`
      UPDATE part_transfers
      SET status = 'RECEIVED', received_by = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(req.user.full_name, id);
    db.exec('COMMIT');
    res.json({ message: `Mutasi ${trf.transfer_no} diterima di cabang tujuan.`, transfer: db.prepare('SELECT * FROM part_transfers WHERE id = ?').get(id) });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// ==================== 3. HOUR METER (JAM OPERASI) & LOG BBM GENSET ====================

// GET /api/logistics/hour-meters
router.get('/hour-meters', requireAuth, (req, res) => {
  const branchScope = resolveBranchScope(req);
  const eqWhere = branchScope
    ? "WHERE e.branch_id = ? AND (e.service_interval_hours > 0 OR e.current_running_hours > 0 OR e.category = 'SUP')"
    : "WHERE (e.service_interval_hours > 0 OR e.current_running_hours > 0 OR e.category = 'SUP')";
  const eqParams = branchScope ? [branchScope] : [];

  const trackedEquipment = db
    .prepare(`
      SELECT e.id, e.code, e.name, e.category, e.location, e.status,
             e.current_running_hours, e.service_interval_hours, e.next_service_hours,
             b.code AS branch_code, b.name AS branch_name
      FROM equipment e
      LEFT JOIN branches b ON b.id = e.branch_id
      ${eqWhere}
      ORDER BY (CASE WHEN e.service_interval_hours > 0 THEN 0 ELSE 1 END), e.code ASC
    `)
    .all(...eqParams)
    .map((e) => {
      const cur = Number(e.current_running_hours || 0);
      const next = Number(e.next_service_hours || 0);
      const interval = Number(e.service_interval_hours || 0);
      const hours_remaining = interval > 0 && next > 0 ? Number((next - cur).toFixed(1)) : null;
      let hm_status = 'UNTRACKED';
      if (hours_remaining !== null) {
        if (hours_remaining <= 0) hm_status = 'OVERDUE';
        else if (hours_remaining <= 25) hm_status = 'DUE_SOON';
        else hm_status = 'ON_TRACK';
      }
      return { ...e, hours_remaining, hm_status };
    });

  const logWhere = branchScope ? 'WHERE h.branch_id = ?' : '';
  const logParams = branchScope ? [branchScope] : [];
  const logs = db
    .prepare(`
      SELECT h.*, e.code AS equipment_code, e.name AS equipment_name, b.code AS branch_code
      FROM hour_meter_logs h
      JOIN equipment e ON e.id = h.equipment_id
      LEFT JOIN branches b ON b.id = h.branch_id
      ${logWhere}
      ORDER BY h.recorded_at DESC, h.id DESC
      LIMIT 60
    `)
    .all(...logParams);

  const summary = {
    tracked_count: trackedEquipment.filter((e) => e.service_interval_hours > 0).length,
    due_or_overdue: trackedEquipment.filter((e) => e.hm_status === 'OVERDUE' || e.hm_status === 'DUE_SOON').length,
    total_fuel_liters: logs.reduce((s, l) => s + (Number(l.fuel_added_liters) || 0), 0),
  };

  res.json({ equipment: trackedEquipment, logs, summary });
});

// POST /api/logistics/hour-meters
router.post('/hour-meters', requireAuth, requireRole('hq_admin', 'branch_admin', 'technician'), (req, res) => {
  const b = req.body || {};
  if (!b.equipment_id || b.running_hours === undefined || b.running_hours === '') {
    return res.status(400).json({ error: 'Peralatan dan pembacaan Hour Meter (jam) wajib diisi.' });
  }
  const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(Number(b.equipment_id));
  if (!eq) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
  if (!hasBranchAccess(req, eq.branch_id)) return res.status(403).json({ error: 'Akses ditolak.' });

  const newHours = Math.max(0, Number(b.running_hours) || 0);
  const prevHours = Number(eq.current_running_hours || 0);
  const delta = prevHours > 0 && newHours >= prevHours ? Number((newHours - prevHours).toFixed(1)) : 0;
  const interval = b.service_interval_hours !== undefined && b.service_interval_hours !== ''
    ? Math.max(0, Number(b.service_interval_hours) || 0)
    : Number(eq.service_interval_hours || 250);
  let nextService = Number(eq.next_service_hours || 0);
  if (b.service_completed && interval > 0) {
    nextService = newHours + interval;
  } else if (nextService <= 0 && interval > 0) {
    nextService = Math.ceil((newHours + 1) / interval) * interval;
  }

  db.exec('BEGIN');
  try {
    const info = db
      .prepare(`
        INSERT INTO hour_meter_logs (
          branch_id, equipment_id, recorded_at, running_hours, hours_delta,
          fuel_level_pct, fuel_added_liters, recorded_by, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        eq.branch_id,
        eq.id,
        b.recorded_at || new Date().toISOString().slice(0, 16),
        newHours,
        delta,
        b.fuel_level_pct !== undefined && b.fuel_level_pct !== '' ? Number(b.fuel_level_pct) : null,
        Number(b.fuel_added_liters) || 0,
        String(b.recorded_by || req.user.full_name).trim(),
        String(b.notes || '').trim(),
        req.user.id
      );

    db.prepare(`
      UPDATE equipment
      SET current_running_hours = ?, service_interval_hours = ?, next_service_hours = ?,
          updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(newHours, interval, nextService, eq.id);

    db.exec('COMMIT');
    res.status(201).json({
      id: info.lastInsertRowid,
      equipment_code: eq.code,
      running_hours: newHours,
      hours_delta: delta,
      next_service_hours: nextService,
    });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    res.status(500).json({ error: err.message });
  }
});

export default router;

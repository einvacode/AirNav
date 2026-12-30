import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { isHqRole } from '../tenant.js';

const router = express.Router();

// GET /api/branches/directory (Lightweight list of all active locations for Mutasi / Distribusi from HQ or peer branches)
router.get('/directory', requireAuth, (req, res) => {
  const rows = db
    .prepare(`
      SELECT id, code, name, region, is_central_warehouse,
        (SELECT COUNT(*) FROM spare_parts sp WHERE sp.branch_id = branches.id AND sp.stock_qty > 0 AND sp.amo_condition = 'SERVICEABLE') AS serviceable_part_types,
        (SELECT COALESCE(SUM(sp.stock_qty), 0) FROM spare_parts sp WHERE sp.branch_id = branches.id AND sp.amo_condition = 'SERVICEABLE') AS serviceable_stock_units
      FROM branches
      WHERE is_active = 1
      ORDER BY is_central_warehouse DESC, code ASC
    `)
    .all();
  res.json(rows);
});

// GET /api/branches
router.get('/', requireAuth, (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const isHq = isHqRole(req.user.role);

  const where = isHq ? '' : 'WHERE b.id = ?';
  const params = isHq ? [] : [Number(req.user.branch_id) || -1];

  const rows = db.prepare(`
    SELECT
      b.*,
      (SELECT COUNT(*) FROM equipment e WHERE e.branch_id = b.id AND e.status != 'DECOMMISSIONED') AS equipment_total,
      (SELECT COUNT(*) FROM equipment e WHERE e.branch_id = b.id AND e.status = 'NORMAL') AS equipment_normal,
      (SELECT COUNT(*) FROM equipment e WHERE e.branch_id = b.id AND e.status = 'FAULT') AS equipment_fault,
      (SELECT COUNT(*) FROM equipment e WHERE e.branch_id = b.id AND e.status IN ('DEGRADED', 'MAINTENANCE')) AS equipment_attention,
      (SELECT COUNT(*) FROM users u WHERE u.branch_id = b.id AND u.is_active = 1) AS user_count,
      (SELECT COUNT(*) FROM pm_schedules p JOIN equipment e ON e.id = p.equipment_id WHERE e.branch_id = b.id AND p.is_active = 1 AND p.next_due_date < ?) AS pm_overdue,
      (SELECT COUNT(*) FROM spare_parts sp WHERE sp.branch_id = b.id AND sp.stock_qty <= sp.min_stock) AS low_stock_count,
      (SELECT COUNT(*) FROM spare_parts sp WHERE sp.branch_id = b.id) AS spare_part_types,
      (SELECT COALESCE(SUM(sp.stock_qty), 0) FROM spare_parts sp WHERE sp.branch_id = b.id) AS spare_part_units
    FROM branches b
    ${where}
    ORDER BY b.is_central_warehouse DESC, b.code ASC
  `).all(today, ...params).map((b) => {
    const active = b.equipment_total || 0;
    const avail = active > 0 ? Math.round(((b.equipment_normal || 0) / active) * 1000) / 10 : 100;
    return { ...b, availability_pct: avail };
  });

  res.json(rows);
});

// POST /api/branches (HQ Admin only)
router.post('/', requireAuth, requireRole('hq_admin'), (req, res) => {
  const b = req.body || {};
  if (!b.code || !b.name) {
    return res.status(400).json({ error: 'Kode ICAO/Lokasi dan Nama Cabang wajib diisi.' });
  }
  try {
    const info = db.prepare(`
      INSERT INTO branches (code, name, region, address, phone, email, manager_name, is_active, is_central_warehouse)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      String(b.code).trim().toUpperCase(),
      String(b.name).trim(),
      String(b.region || '').trim(),
      String(b.address || '').trim(),
      String(b.phone || '').trim(),
      String(b.email || '').trim(),
      String(b.manager_name || '').trim(),
      b.is_central_warehouse ? 1 : 0
    );
    const created = db.prepare('SELECT * FROM branches WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(created);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Kode cabang "${b.code}" sudah terdaftar.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/branches/:id (HQ Admin for any branch, or Branch Admin for their own branch)
router.put('/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  if (req.user.role === 'branch_admin' && Number(req.user.branch_id) !== id) {
    return res.status(403).json({ error: 'Anda hanya dapat mengubah profil cabang Anda sendiri.' });
  }
  const existing = db.prepare('SELECT * FROM branches WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Cabang / lokasi tidak ditemukan.' });

  const b = req.body || {};
  const nextCode = req.user.role === 'hq_admin' && b.code ? String(b.code).trim().toUpperCase() : existing.code;
  const nextActive = req.user.role === 'hq_admin' && typeof b.is_active === 'number' ? b.is_active : existing.is_active;
  const nextCentral =
    req.user.role === 'hq_admin' && b.is_central_warehouse !== undefined
      ? (b.is_central_warehouse ? 1 : 0)
      : existing.is_central_warehouse;

  try {
    db.prepare(`
      UPDATE branches SET
        code = ?, name = ?, region = ?, address = ?, phone = ?, email = ?, manager_name = ?, is_active = ?, is_central_warehouse = ?
      WHERE id = ?
    `).run(
      nextCode,
      b.name !== undefined ? String(b.name).trim() : existing.name,
      b.region !== undefined ? String(b.region).trim() : existing.region,
      b.address !== undefined ? String(b.address).trim() : existing.address,
      b.phone !== undefined ? String(b.phone).trim() : existing.phone,
      b.email !== undefined ? String(b.email).trim() : existing.email,
      b.manager_name !== undefined ? String(b.manager_name).trim() : existing.manager_name,
      nextActive,
      nextCentral,
      id
    );
    res.json(db.prepare('SELECT * FROM branches WHERE id = ?').get(id));
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Kode cabang "${nextCode}" sudah digunakan.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/branches/:id (HQ Admin only, only when empty)
router.delete('/:id', requireAuth, requireRole('hq_admin'), (req, res) => {
  const id = Number(req.params.id);
  const eqCount = db.prepare('SELECT COUNT(*) c FROM equipment WHERE branch_id = ?').get(id).c;
  const spCount = db.prepare('SELECT COUNT(*) c FROM spare_parts WHERE branch_id = ?').get(id).c;
  if (eqCount > 0 || spCount > 0) {
    return res.status(400).json({
      error: `Lokasi masih memiliki ${eqCount} peralatan dan ${spCount} item spare part terdaftar. Pindahkan atau hapus data terlebih dahulu, atau nonaktifkan lokasi.`,
    });
  }
  const info = db.prepare('DELETE FROM branches WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'Cabang tidak ditemukan.' });
  res.json({ message: 'Cabang berhasil dihapus.' });
});

export default router;

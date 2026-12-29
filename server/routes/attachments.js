import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { db, UPLOADS_DIR } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 12);
    const safeBase = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
    cb(null, safeBase);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
});

// GET /api/attachments?equipment_id=...&maintenance_id=...
router.get('/', requireAuth, (req, res) => {
  const { equipment_id, maintenance_id } = req.query;
  const conditions = [];
  const params = [];

  if (equipment_id) {
    conditions.push('a.equipment_id = ?');
    params.push(Number(equipment_id));
  }
  if (maintenance_id) {
    conditions.push('a.maintenance_id = ?');
    params.push(Number(maintenance_id));
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT a.*, u.full_name AS uploaded_by_name, e.code AS equipment_code, e.name AS equipment_name
    FROM attachments a
    LEFT JOIN users u ON u.id = a.uploaded_by
    LEFT JOIN equipment e ON e.id = a.equipment_id
    ${where}
    ORDER BY a.uploaded_at DESC, a.id DESC
  `).all(...params);

  res.json(rows);
});

// POST /api/attachments
router.post('/', requireAuth, requireRole('admin', 'technician'), upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'File lampiran wajib dipilih.' });
  }
  const { equipment_id, maintenance_id, doc_type = 'FOTO_ALAT', title } = req.body || {};
  if (!equipment_id) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'ID peralatan wajib diisi.' });
  }

  const info = db.prepare(`
    INSERT INTO attachments (
      equipment_id, maintenance_id, doc_type, title, original_name, stored_name, mime_type, file_size, uploaded_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(equipment_id),
    maintenance_id ? Number(maintenance_id) : null,
    doc_type,
    (title || req.file.originalname).trim(),
    req.file.originalname,
    req.file.filename,
    req.file.mimetype || 'application/octet-stream',
    req.file.size,
    req.user.id
  );

  const created = db.prepare(`
    SELECT a.*, u.full_name AS uploaded_by_name
    FROM attachments a
    LEFT JOIN users u ON u.id = a.uploaded_by
    WHERE a.id = ?
  `).get(info.lastInsertRowid);
  res.status(201).json(created);
});

// DELETE /api/attachments/:id
router.delete('/:id', requireAuth, requireRole('admin', 'technician'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Lampiran tidak ditemukan.' });

  db.prepare('DELETE FROM attachments WHERE id = ?').run(id);
  const filePath = path.join(UPLOADS_DIR, existing.stored_name);
  fs.unlink(filePath, () => {});
  res.json({ message: 'Lampiran berhasil dihapus.' });
});

export default router;

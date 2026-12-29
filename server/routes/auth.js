import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { db, UPLOADS_DIR } from '../db.js';
import { hashPassword, verifyPassword, signToken, requireAuth, requireRole } from '../auth.js';

const router = express.Router();

const brandingStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 12);
    cb(null, `company-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${ext}`);
  },
});

const uploadLogo = multer({
  storage: brandingStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('File logo harus berupa gambar (PNG, JPG, WEBP, atau SVG).'));
  },
});

const uploadCompanyDoc = multer({
  storage: brandingStorage,
  limits: { fileSize: 20 * 1024 * 1024 },
});

const PUBLIC_SETTING_KEYS = [
  'org_name',
  'branch_name',
  'branch_code',
  'company_address',
  'company_phone',
  'company_email',
  'company_website',
  'company_profile',
  'company_logo',
  'company_profile_doc',
  'company_profile_doc_name',
];

function getPublicSettings() {
  const rows = db.prepare('SELECT key, value FROM app_settings').all();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const result = {};
  for (const k of PUBLIC_SETTING_KEYS) {
    if (map[k] !== undefined) result[k] = map[k];
  }
  return result;
}

// GET /api/auth/public-profile (Unauthenticated: for Login screen logo & company identity)
router.get('/public-profile', (req, res) => {
  res.json(getPublicSettings());
});

// POST /api/auth/login
router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Username dan password wajib diisi.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim());
  if (!user || !user.is_active) {
    return res.status(401).json({ error: 'Username tidak ditemukan atau akun dinonaktifkan.' });
  }
  if (!verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Password salah.' });
  }
  const payload = {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    nip: user.nip,
    role: user.role,
    unit: user.unit,
  };
  const token = signToken(payload);
  res.json({ token, user: payload });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  const user = db
    .prepare('SELECT id, username, full_name, nip, role, unit, is_active, created_at FROM users WHERE id = ?')
    .get(req.user.id);
  if (!user || !user.is_active) {
    return res.status(401).json({ error: 'Akun tidak aktif.' });
  }
  const settings = getPublicSettings();
  res.json({ user, settings });
});

// PUT /api/auth/profile (Self edit full_name, nip, unit)
router.put('/profile', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!existing) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  const { full_name, nip, unit } = req.body || {};
  if (full_name !== undefined && !String(full_name).trim()) {
    return res.status(400).json({ error: 'Nama lengkap tidak boleh kosong.' });
  }
  db.prepare(`
    UPDATE users SET full_name = ?, nip = ?, unit = ? WHERE id = ?
  `).run(
    full_name !== undefined ? String(full_name).trim() : existing.full_name,
    nip !== undefined ? String(nip).trim() : existing.nip,
    unit !== undefined ? String(unit).trim() : existing.unit,
    req.user.id
  );
  const updated = db
    .prepare('SELECT id, username, full_name, nip, role, unit, is_active, created_at FROM users WHERE id = ?')
    .get(req.user.id);
  res.json(updated);
});

// POST /api/auth/change-password
router.post('/change-password', requireAuth, (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password || new_password.length < 6) {
    return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user || !verifyPassword(current_password, user.password_hash)) {
    return res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(new_password), req.user.id);
  res.json({ message: 'Password berhasil diperbarui.' });
});

// GET /api/auth/users (Admin only)
router.get('/users', requireAuth, requireRole('admin'), (req, res) => {
  const users = db
    .prepare('SELECT id, username, full_name, nip, role, unit, is_active, created_at FROM users ORDER BY id ASC')
    .all();
  res.json(users);
});

// POST /api/auth/users (Admin only)
router.post('/users', requireAuth, requireRole('admin'), (req, res) => {
  const { username, full_name, nip = '', role = 'technician', unit = 'Teknik CNS-ATM', password } = req.body || {};
  if (!username || !full_name || !password || password.length < 6) {
    return res.status(400).json({ error: 'Username, nama lengkap, dan password (min. 6 karakter) wajib diisi.' });
  }
  if (!['admin', 'technician', 'viewer'].includes(role)) {
    return res.status(400).json({ error: 'Role tidak valid.' });
  }
  try {
    const info = db
      .prepare('INSERT INTO users (username, full_name, nip, role, unit, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
      .run(username.trim().toLowerCase(), full_name.trim(), nip.trim(), role, unit.trim(), hashPassword(password));
    const created = db
      .prepare('SELECT id, username, full_name, nip, role, unit, is_active, created_at FROM users WHERE id = ?')
      .get(info.lastInsertRowid);
    res.status(201).json(created);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Username sudah digunakan.' });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/auth/users/:id (Admin only)
router.put('/users/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });

  const { username, full_name, nip, role, unit, is_active, password } = req.body || {};
  if (id === req.user.id && is_active === 0) {
    return res.status(400).json({ error: 'Tidak dapat menonaktifkan akun sendiri.' });
  }
  if (id === req.user.id && role && role !== 'admin') {
    return res.status(400).json({ error: 'Tidak dapat menurunkan hak akses admin akun sendiri.' });
  }
  if (role && !['admin', 'technician', 'viewer'].includes(role)) {
    return res.status(400).json({ error: 'Role tidak valid.' });
  }
  if (full_name !== undefined && !String(full_name).trim()) {
    return res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
  }
  const nextUsername = username !== undefined ? String(username).trim().toLowerCase() : existing.username;
  if (!nextUsername) {
    return res.status(400).json({ error: 'Username wajib diisi.' });
  }
  if (password && password.length < 6) {
    return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
  }

  try {
    db.prepare(`
      UPDATE users SET
        username = ?,
        full_name = ?,
        nip = ?,
        role = ?,
        unit = ?,
        is_active = ?
      WHERE id = ?
    `).run(
      nextUsername,
      full_name !== undefined ? String(full_name).trim() : existing.full_name,
      nip !== undefined ? String(nip).trim() : existing.nip,
      role ?? existing.role,
      unit !== undefined ? String(unit).trim() : existing.unit,
      typeof is_active === 'number' ? is_active : existing.is_active,
      id
    );
    if (password && password.length >= 6) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
    }
    const updated = db
      .prepare('SELECT id, username, full_name, nip, role, unit, is_active, created_at FROM users WHERE id = ?')
      .get(id);
    res.json(updated);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Username "${nextUsername}" sudah digunakan akun lain.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/auth/settings (Admin only)
router.put('/settings', requireAuth, requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const allowed = [
    'org_name',
    'branch_name',
    'branch_code',
    'company_address',
    'company_phone',
    'company_email',
    'company_website',
    'company_profile',
  ];
  const stmt = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
  for (const key of allowed) {
    if (b[key] !== undefined) {
      stmt.run(key, String(b[key]));
    }
  }
  res.json(getPublicSettings());
});

// POST /api/auth/logo (Admin only: upload company logo image)
router.post('/logo', requireAuth, requireRole('admin'), (req, res) => {
  uploadLogo.single('logo')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Gagal mengunggah logo.' });
    if (!req.file) return res.status(400).json({ error: 'File gambar logo wajib dipilih.' });

    const prev = db.prepare("SELECT value FROM app_settings WHERE key = 'company_logo'").get();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('company_logo', ?)").run(req.file.filename);
    if (prev?.value) {
      fs.unlink(path.join(UPLOADS_DIR, path.basename(prev.value)), () => {});
    }
    res.json({ message: 'Logo perusahaan berhasil diunggah.', settings: getPublicSettings() });
  });
});

// DELETE /api/auth/logo (Admin only)
router.delete('/logo', requireAuth, requireRole('admin'), (req, res) => {
  const prev = db.prepare("SELECT value FROM app_settings WHERE key = 'company_logo'").get();
  db.prepare("DELETE FROM app_settings WHERE key = 'company_logo'").run();
  if (prev?.value) {
    fs.unlink(path.join(UPLOADS_DIR, path.basename(prev.value)), () => {});
  }
  res.json({ message: 'Logo perusahaan dihapus.', settings: getPublicSettings() });
});

// POST /api/auth/company-doc (Admin only: upload company profile PDF/document)
router.post('/company-doc', requireAuth, requireRole('admin'), uploadCompanyDoc.single('document'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'File dokumen profil perusahaan wajib dipilih.' });
  const prev = db.prepare("SELECT value FROM app_settings WHERE key = 'company_profile_doc'").get();
  const stmt = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
  stmt.run('company_profile_doc', req.file.filename);
  stmt.run('company_profile_doc_name', req.file.originalname);
  if (prev?.value) {
    fs.unlink(path.join(UPLOADS_DIR, path.basename(prev.value)), () => {});
  }
  res.json({ message: 'Dokumen profil perusahaan berhasil diunggah.', settings: getPublicSettings() });
});

// DELETE /api/auth/company-doc (Admin only)
router.delete('/company-doc', requireAuth, requireRole('admin'), (req, res) => {
  const prev = db.prepare("SELECT value FROM app_settings WHERE key = 'company_profile_doc'").get();
  db.prepare("DELETE FROM app_settings WHERE key IN ('company_profile_doc', 'company_profile_doc_name')").run();
  if (prev?.value) {
    fs.unlink(path.join(UPLOADS_DIR, path.basename(prev.value)), () => {});
  }
  res.json({ message: 'Dokumen profil perusahaan dihapus.', settings: getPublicSettings() });
});

export default router;

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { db, UPLOADS_DIR } from '../db.js';
import { hashPassword, verifyPassword, signToken, requireAuth, requireRole } from '../auth.js';
import { ALL_ROLES, BRANCH_ROLES, isHqRole } from '../tenant.js';
import { logAudit } from '../audit.js';
import { getPublicNotifySettings, sendOperationalAlert } from '../notify.js';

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
  result.hide_demo_accounts =
    process.env.HIDE_DEMO_ACCOUNTS === 'true' ||
    process.env.HIDE_DEMO_ACCOUNTS === '1';
  return result;
}

// Simple in-memory login rate limiter (15 failed attempts per IP per 15 min)
const loginAttempts = new Map();
function checkLoginRateLimit(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now > rec.resetAt) return { blocked: false };
  if (rec.count >= 15) return { blocked: true, retryMinutes: Math.ceil((rec.resetAt - now) / 60000) };
  return { blocked: false };
}
function recordLoginFailure(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now > rec.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    rec.count += 1;
  }
}
function clearLoginFailures(ip) {
  loginAttempts.delete(ip);
}

// GET /api/auth/public-profile (Unauthenticated: for Login screen logo & company identity)
router.get('/public-profile', (req, res) => {
  res.json(getPublicSettings());
});

function hydrateUser(userRow) {
  let branch_code = null;
  let branch_name = null;
  let branch_region = null;
  if (userRow.branch_id) {
    const br = db.prepare('SELECT code, name, region FROM branches WHERE id = ?').get(userRow.branch_id);
    if (br) {
      branch_code = br.code;
      branch_name = br.name;
      branch_region = br.region;
    }
  }
  return {
    id: userRow.id,
    username: userRow.username,
    full_name: userRow.full_name,
    nip: userRow.nip,
    role: userRow.role,
    branch_id: userRow.branch_id ?? null,
    branch_code,
    branch_name,
    branch_region,
    is_hq: isHqRole(userRow.role),
    unit: userRow.unit,
    atsep_license_no: userRow.atsep_license_no || '',
    atsep_ratings: userRow.atsep_ratings || '',
    atsep_valid_until: userRow.atsep_valid_until || '',
    inspector_auth: Number(userRow.inspector_auth || 0),
    is_active: userRow.is_active,
    created_at: userRow.created_at,
  };
}

// POST /api/auth/login
router.post('/login', (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const rl = checkLoginRateLimit(ip);
  if (rl.blocked) {
    return res.status(429).json({
      error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${rl.retryMinutes} menit.`,
    });
  }

  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Username dan password wajib diisi.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim().toLowerCase());
  if (!user || !user.is_active) {
    recordLoginFailure(ip);
    return res.status(401).json({ error: 'Username tidak ditemukan atau akun dinonaktifkan.' });
  }
  if (!verifyPassword(password, user.password_hash)) {
    recordLoginFailure(ip);
    return res.status(401).json({ error: 'Password salah.' });
  }
  clearLoginFailures(ip);
  const payload = hydrateUser(user);
  const token = signToken(payload);
  logAudit(req, {
    actor: payload,
    branchId: payload.branch_id,
    branchCode: payload.branch_code || 'HQ',
    action: 'LOGIN',
    entityType: 'user',
    entityId: payload.id,
    entityCode: payload.username,
    summary: `Login berhasil: ${payload.full_name} (${payload.username} — ${payload.role}).`,
  });
  res.json({ token, user: payload });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  const userRow = db
    .prepare('SELECT id, username, full_name, nip, role, branch_id, unit, is_active, atsep_license_no, atsep_ratings, atsep_valid_until, inspector_auth, created_at FROM users WHERE id = ?')
    .get(req.user.id);
  if (!userRow || !userRow.is_active) {
    return res.status(401).json({ error: 'Akun tidak aktif.' });
  }
  const settings = getPublicSettings();
  res.json({ user: hydrateUser(userRow), settings });
});

// PUT /api/auth/profile (Self edit full_name, nip, unit, atsep info)
router.put('/profile', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!existing) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  const { full_name, nip, unit, atsep_license_no, atsep_ratings, atsep_valid_until } = req.body || {};
  if (full_name !== undefined && !String(full_name).trim()) {
    return res.status(400).json({ error: 'Nama lengkap tidak boleh kosong.' });
  }
  db.prepare(`
    UPDATE users SET full_name = ?, nip = ?, unit = ?, atsep_license_no = ?, atsep_ratings = ?, atsep_valid_until = ? WHERE id = ?
  `).run(
    full_name !== undefined ? String(full_name).trim() : existing.full_name,
    nip !== undefined ? String(nip).trim() : existing.nip,
    unit !== undefined ? String(unit).trim() : existing.unit,
    atsep_license_no !== undefined ? String(atsep_license_no).trim() : (existing.atsep_license_no || ''),
    atsep_ratings !== undefined ? String(atsep_ratings).trim() : (existing.atsep_ratings || ''),
    atsep_valid_until !== undefined ? String(atsep_valid_until).trim() : (existing.atsep_valid_until || ''),
    req.user.id
  );
  const updated = db
    .prepare('SELECT id, username, full_name, nip, role, branch_id, unit, is_active, atsep_license_no, atsep_ratings, atsep_valid_until, inspector_auth, created_at FROM users WHERE id = ?')
    .get(req.user.id);
  res.json(hydrateUser(updated));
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

// GET /api/auth/users (HQ Admin: all or filtered by branch; Branch Admin: own branch only)
router.get('/users', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const isHq = req.user.role === 'hq_admin';
  const filterBranch = isHq ? (req.query.branch_id && req.query.branch_id !== 'ALL' ? Number(req.query.branch_id) : null) : Number(req.user.branch_id);

  const where = filterBranch ? 'WHERE u.branch_id = ?' : '';
  const params = filterBranch ? [filterBranch] : [];

  const users = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.nip, u.role, u.branch_id, u.unit, u.is_active,
           u.atsep_license_no, u.atsep_ratings, u.atsep_valid_until, u.inspector_auth, u.created_at,
           b.code AS branch_code, b.name AS branch_name
    FROM users u
    LEFT JOIN branches b ON b.id = u.branch_id
    ${where}
    ORDER BY (CASE WHEN u.branch_id IS NULL THEN 0 ELSE 1 END), b.code ASC, u.id ASC
  `).all(...params);
  res.json(users);
});

// POST /api/auth/users (HQ Admin or Branch Admin)
router.post('/users', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const {
    username,
    full_name,
    nip = '',
    role = 'technician',
    branch_id,
    unit = 'Teknik CNS-ATM',
    password,
    atsep_license_no = '',
    atsep_ratings = '',
    atsep_valid_until = '',
    inspector_auth = 0,
  } = req.body || {};
  if (!username || !full_name || !password || password.length < 6) {
    return res.status(400).json({ error: 'Username, nama lengkap, dan password (min. 6 karakter) wajib diisi.' });
  }
  if (!ALL_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Role tidak valid.' });
  }

  let targetBranchId = null;
  if (req.user.role === 'branch_admin') {
    if (!BRANCH_ROLES.includes(role) || role === 'branch_admin') {
      if (role !== 'branch_lead' && role !== 'technician' && role !== 'viewer') {
        return res.status(403).json({ error: 'Admin Cabang hanya dapat membuat akun Pimpinan Cabang, Teknisi, atau Viewer di cabangnya.' });
      }
    }
    targetBranchId = Number(req.user.branch_id);
  } else {
    // HQ Admin
    if (isHqRole(role)) {
      targetBranchId = null;
    } else {
      targetBranchId = Number(branch_id) || null;
      if (!targetBranchId) {
        return res.status(400).json({ error: 'Akun tingkat cabang wajib memilih Lokasi / Cabang.' });
      }
    }
  }

  try {
    const inspFlag = Number(inspector_auth) ? 1 : (['hq_admin', 'branch_admin', 'branch_lead'].includes(role) ? 1 : 0);
    const info = db
      .prepare(`
        INSERT INTO users (username, full_name, nip, role, branch_id, unit, password_hash, atsep_license_no, atsep_ratings, atsep_valid_until, inspector_auth)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        username.trim().toLowerCase(),
        full_name.trim(),
        nip.trim(),
        role,
        targetBranchId,
        unit.trim(),
        hashPassword(password),
        String(atsep_license_no || '').trim(),
        String(atsep_ratings || '').trim(),
        String(atsep_valid_until || '').trim(),
        inspFlag
      );
    const created = db
      .prepare('SELECT id, username, full_name, nip, role, branch_id, unit, is_active, atsep_license_no, atsep_ratings, atsep_valid_until, inspector_auth, created_at FROM users WHERE id = ?')
      .get(info.lastInsertRowid);
    const hydrated = hydrateUser(created);
    logAudit(req, {
      branchId: targetBranchId,
      action: 'CREATE',
      entityType: 'user',
      entityId: hydrated.id,
      entityCode: hydrated.username,
      summary: `Membuat akun ${hydrated.full_name} (${hydrated.username}, role: ${hydrated.role}${hydrated.atsep_license_no ? `, ATSEP: ${hydrated.atsep_license_no}` : ''}).`,
      after: { username: hydrated.username, role: hydrated.role, atsep_license_no: hydrated.atsep_license_no, inspector_auth: hydrated.inspector_auth },
    });
    res.status(201).json(hydrated);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Username sudah digunakan.' });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/auth/users/:id (HQ Admin or Branch Admin for own branch users)
router.put('/users/:id', requireAuth, requireRole('hq_admin', 'branch_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });

  if (req.user.role === 'branch_admin') {
    if (Number(existing.branch_id) !== Number(req.user.branch_id) || isHqRole(existing.role)) {
      return res.status(403).json({ error: 'Anda hanya dapat mengelola akun di cabang Anda sendiri.' });
    }
  }

  const {
    username,
    full_name,
    nip,
    role,
    branch_id,
    unit,
    is_active,
    password,
    atsep_license_no,
    atsep_ratings,
    atsep_valid_until,
    inspector_auth,
  } = req.body || {};
  if (id === req.user.id && is_active === 0) {
    return res.status(400).json({ error: 'Tidak dapat menonaktifkan akun sendiri.' });
  }
  if (id === req.user.id && role && role !== existing.role) {
    return res.status(400).json({ error: 'Tidak dapat mengubah hak akses akun sendiri.' });
  }
  const nextRole = role ?? existing.role;
  if (!ALL_ROLES.includes(nextRole)) {
    return res.status(400).json({ error: 'Role tidak valid.' });
  }
  if (req.user.role === 'branch_admin' && isHqRole(nextRole)) {
    return res.status(403).json({ error: 'Admin Cabang tidak dapat menetapkan role Kantor Pusat.' });
  }

  let nextBranchId = existing.branch_id;
  if (req.user.role === 'hq_admin') {
    if (isHqRole(nextRole)) {
      nextBranchId = null;
    } else if (branch_id !== undefined) {
      nextBranchId = Number(branch_id) || null;
      if (!nextBranchId) {
        return res.status(400).json({ error: 'Akun tingkat cabang wajib memilih Lokasi / Cabang.' });
      }
    }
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
        branch_id = ?,
        unit = ?,
        is_active = ?,
        atsep_license_no = ?,
        atsep_ratings = ?,
        atsep_valid_until = ?,
        inspector_auth = ?
      WHERE id = ?
    `).run(
      nextUsername,
      full_name !== undefined ? String(full_name).trim() : existing.full_name,
      nip !== undefined ? String(nip).trim() : existing.nip,
      nextRole,
      nextBranchId,
      unit !== undefined ? String(unit).trim() : existing.unit,
      typeof is_active === 'number' ? is_active : existing.is_active,
      atsep_license_no !== undefined ? String(atsep_license_no).trim() : (existing.atsep_license_no || ''),
      atsep_ratings !== undefined ? String(atsep_ratings).trim() : (existing.atsep_ratings || ''),
      atsep_valid_until !== undefined ? String(atsep_valid_until).trim() : (existing.atsep_valid_until || ''),
      inspector_auth !== undefined ? (Number(inspector_auth) ? 1 : 0) : Number(existing.inspector_auth || 0),
      id
    );
    if (password && password.length >= 6) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
    }
    const updated = db
      .prepare('SELECT id, username, full_name, nip, role, branch_id, unit, is_active, atsep_license_no, atsep_ratings, atsep_valid_until, inspector_auth, created_at FROM users WHERE id = ?')
      .get(id);
    const hydrated = hydrateUser(updated);
    logAudit(req, {
      branchId: nextBranchId,
      action: 'UPDATE',
      entityType: 'user',
      entityId: id,
      entityCode: hydrated.username,
      summary: `Memperbarui profil/lisensi akun ${hydrated.full_name} (${hydrated.username}).`,
      before: { role: existing.role, atsep_license_no: existing.atsep_license_no, atsep_ratings: existing.atsep_ratings, atsep_valid_until: existing.atsep_valid_until, inspector_auth: existing.inspector_auth },
      after: { role: hydrated.role, atsep_license_no: hydrated.atsep_license_no, atsep_ratings: hydrated.atsep_ratings, atsep_valid_until: hydrated.atsep_valid_until, inspector_auth: hydrated.inspector_auth },
    });
    res.json(hydrated);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Username "${nextUsername}" sudah digunakan akun lain.` });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/auth/settings (HQ Admin only)
router.put('/settings', requireAuth, requireRole('hq_admin'), (req, res) => {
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

// POST /api/auth/logo (HQ Admin only: upload company logo image)
router.post('/logo', requireAuth, requireRole('hq_admin'), (req, res) => {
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

// DELETE /api/auth/logo (HQ Admin only)
router.delete('/logo', requireAuth, requireRole('hq_admin'), (req, res) => {
  const prev = db.prepare("SELECT value FROM app_settings WHERE key = 'company_logo'").get();
  db.prepare("DELETE FROM app_settings WHERE key = 'company_logo'").run();
  if (prev?.value) {
    fs.unlink(path.join(UPLOADS_DIR, path.basename(prev.value)), () => {});
  }
  res.json({ message: 'Logo perusahaan dihapus.', settings: getPublicSettings() });
});

// POST /api/auth/company-doc (HQ Admin only)
router.post('/company-doc', requireAuth, requireRole('hq_admin'), uploadCompanyDoc.single('document'), (req, res) => {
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

// DELETE /api/auth/company-doc (HQ Admin only)
router.delete('/company-doc', requireAuth, requireRole('hq_admin'), (req, res) => {
  const prev = db.prepare("SELECT value FROM app_settings WHERE key = 'company_profile_doc'").get();
  db.prepare("DELETE FROM app_settings WHERE key IN ('company_profile_doc', 'company_profile_doc_name')").run();
  if (prev?.value) {
    fs.unlink(path.join(UPLOADS_DIR, path.basename(prev.value)), () => {});
  }
  res.json({ message: 'Dokumen profil perusahaan dihapus.', settings: getPublicSettings() });
});

// ==================== OPERATIONAL ALERT NOTIFICATIONS (TELEGRAM / WHATSAPP WEBHOOK) ====================

// GET /api/auth/notifications (HQ Admin only)
router.get('/notifications', requireAuth, requireRole('hq_admin'), (req, res) => {
  res.json(getPublicNotifySettings());
});

// PUT /api/auth/notifications (HQ Admin only)
router.put('/notifications', requireAuth, requireRole('hq_admin'), (req, res) => {
  const b = req.body || {};
  const stmt = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
  if (b.notify_enabled !== undefined) stmt.run('notify_enabled', b.notify_enabled ? '1' : '0');
  if (b.telegram_bot_token && String(b.telegram_bot_token).trim()) {
    stmt.run('telegram_bot_token', String(b.telegram_bot_token).trim());
  }
  if (b.telegram_chat_id !== undefined) stmt.run('telegram_chat_id', String(b.telegram_chat_id).trim());
  if (b.webhook_url !== undefined) stmt.run('webhook_url', String(b.webhook_url).trim());
  if (b.notify_on_fault !== undefined) stmt.run('notify_on_fault', b.notify_on_fault ? '1' : '0');
  if (b.notify_on_ticket !== undefined) stmt.run('notify_on_ticket', b.notify_on_ticket ? '1' : '0');
  if (b.notify_on_rts !== undefined) stmt.run('notify_on_rts', b.notify_on_rts ? '1' : '0');
  if (b.notify_on_notam !== undefined) stmt.run('notify_on_notam', b.notify_on_notam ? '1' : '0');
  res.json({ message: 'Pengaturan notifikasi Telegram/Webhook disimpan.', settings: getPublicNotifySettings() });
});

// POST /api/auth/notifications/test (HQ Admin only)
router.post('/notifications/test', requireAuth, requireRole('hq_admin'), async (req, res) => {
  const report = await sendOperationalAlert({
    event: 'TEST',
    severity: 'INFO',
    branchCode: 'HQ',
    title: 'Tes Koneksi Notifikasi SIPAL AirNav',
    detail: `Dikirim oleh ${req.user.full_name} — kanal alert operasional siap digunakan.`,
    force: true,
  });
  if (!report.sent) {
    return res.status(400).json({
      error: 'Gagal mengirim notifikasi tes. Pastikan Bot Token + Chat ID Telegram atau Webhook URL valid.',
      results: report.results,
    });
  }
  res.json({ message: 'Notifikasi tes berhasil dikirim!', results: report.results });
});

export default router;

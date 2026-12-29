import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { db, UPLOADS_DIR } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const DB_PATH = path.join(DATA_DIR, 'airnav.db');

fs.mkdirSync(BACKUPS_DIR, { recursive: true });

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

const TABLES_IN_ORDER = [
  'branches',
  'users',
  'app_settings',
  'equipment',
  'pm_schedules',
  'maintenance_logs',
  'spare_parts',
  'part_replacements',
  'stock_movements',
  'attachments',
];

function getSettingsMap() {
  const rows = db.prepare('SELECT key, value FROM app_settings').all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

function setSetting(key, value) {
  db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(key, String(value ?? ''));
}

function maskToken(token) {
  if (!token) return '';
  if (token.length <= 8) return '****';
  return `${token.slice(0, 4)}...${token.slice(-4)}`;
}

function formatStamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function createSnapshotObject({ includeFiles = true, createdBy = 'System', note = '' } = {}) {
  const tables = {};
  for (const t of TABLES_IN_ORDER) {
    // Do not leak GitHub PAT into exported/pushed backup files!
    if (t === 'app_settings') {
      tables[t] = db.prepare("SELECT * FROM app_settings WHERE key NOT IN ('github_token')").all();
    } else {
      tables[t] = db.prepare(`SELECT * FROM ${t}`).all();
    }
  }

  const files = [];
  if (includeFiles && fs.existsSync(UPLOADS_DIR)) {
    const MAX_EMBED_SIZE = 5 * 1024 * 1024; // 5 MB per file
    const fileNames = new Set((tables.attachments || []).map((a) => a.stored_name));
    const settingsMap = Object.fromEntries((tables.app_settings || []).map((s) => [s.key, s.value]));
    if (settingsMap.company_logo) fileNames.add(settingsMap.company_logo);
    if (settingsMap.company_profile_doc) fileNames.add(settingsMap.company_profile_doc);

    for (const storedName of fileNames) {
      if (!storedName) continue;
      const fp = path.join(UPLOADS_DIR, path.basename(storedName));
      if (fs.existsSync(fp)) {
        const stat = fs.statSync(fp);
        if (stat.size <= MAX_EMBED_SIZE) {
          files.push({
            stored_name: path.basename(storedName),
            content_base64: fs.readFileSync(fp).toString('base64'),
          });
        }
      }
    }
  }

  return {
    schema_version: 2,
    app: 'SIPAL-AirNav',
    created_at: new Date().toISOString(),
    created_by: createdBy,
    hostname: os.hostname(),
    note,
    counts: {
      users: tables.users.length,
      equipment: tables.equipment.length,
      pm_schedules: tables.pm_schedules.length,
      maintenance_logs: tables.maintenance_logs.length,
      spare_parts: tables.spare_parts.length,
      part_replacements: tables.part_replacements.length,
      attachments: tables.attachments.length,
      embedded_files: files.length,
    },
    tables,
    files,
  };
}

function saveLocalSafetyBackup(prefix, createdBy) {
  const snap = createSnapshotObject({ includeFiles: true, createdBy, note: `Auto safety backup (${prefix})` });
  const filename = `${prefix}-${formatStamp()}.json`;
  const filePath = path.join(BACKUPS_DIR, filename);
  fs.writeFileSync(filePath, JSON.stringify(snap, null, 2), 'utf8');
  return { filename, filePath, counts: snap.counts };
}

function restoreFromSnapshotObject(snapshot, performedBy = 'Admin') {
  if (!snapshot || snapshot.app !== 'SIPAL-AirNav' || !snapshot.tables || !Array.isArray(snapshot.tables.users)) {
    throw new Error('Format file backup tidak valid (bukan snapshot SIPAL-AirNav).');
  }

  // Save safety backup first
  const safety = saveLocalSafetyBackup('auto-pre-restore', performedBy);

  // Preserve current GitHub credentials so admin stays connected after restore
  const preservedKeys = ['github_token', 'github_repo', 'github_branch', 'github_data_path', 'github_app_repo', 'github_app_branch'];
  const currentSettings = getSettingsMap();

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN;');
  try {
    // Clear in reverse dependency order
    for (const t of [...TABLES_IN_ORDER].reverse()) {
      db.exec(`DELETE FROM ${t};`);
    }

    for (const t of TABLES_IN_ORDER) {
      const rows = snapshot.tables[t] || [];
      if (rows.length === 0) continue;

      // Filter columns to those that exist in the current table schema (forward/backward compatibility)
      const validCols = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));

      for (const row of rows) {
        const cols = Object.keys(row).filter((c) => validCols.has(c));
        if (cols.length === 0) continue;
        const placeholders = cols.map(() => '?').join(', ');
        const stmt = db.prepare(`INSERT OR REPLACE INTO ${t} (${cols.join(', ')}) VALUES (${placeholders})`);
        stmt.run(...cols.map((c) => row[c]));
      }
    }

    // Re-apply preserved GitHub config if missing from snapshot
    for (const k of preservedKeys) {
      if (currentSettings[k]) {
        db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(k, currentSettings[k]);
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch {}
    db.exec('PRAGMA foreign_keys = ON;');
    throw err;
  }
  db.exec('PRAGMA foreign_keys = ON;');

  // Restore embedded upload files
  let restoredFiles = 0;
  if (Array.isArray(snapshot.files)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    for (const f of snapshot.files) {
      if (!f.stored_name || !f.content_base64) continue;
      const safeName = path.basename(f.stored_name);
      fs.writeFileSync(path.join(UPLOADS_DIR, safeName), Buffer.from(f.content_base64, 'base64'));
      restoredFiles++;
    }
  }

  return {
    safety_backup: safety.filename,
    restored_counts: snapshot.counts || {},
    restored_files: restoredFiles,
  };
}

// ==================== GITHUB API HELPERS ====================

async function ghFetch(apiPath, token, options = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'SIPAL-AirNav-App/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(options.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`https://api.github.com${apiPath}`, {
    ...options,
    headers,
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    const msg = data?.message || `GitHub API Error (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

function parseRepo(repoStr) {
  const clean = String(repoStr || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = clean.split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Format repository GitHub harus "username/nama-repo" (contoh: budi/airnav-sipal).');
  }
  return { owner: parts[0], repo: parts[1], full: `${parts[0]}/${parts[1]}` };
}

async function ghPutFile({ owner, repo, branch, filePath, contentUtf8, message, token }) {
  let sha = undefined;
  try {
    const existing = await ghFetch(
      `/repos/${owner}/${repo}/contents/${encodeURI(filePath)}?ref=${encodeURIComponent(branch)}`,
      token
    );
    sha = existing.sha;
  } catch (err) {
    if (err.status !== 404) throw err;
  }

  return ghFetch(`/repos/${owner}/${repo}/contents/${encodeURI(filePath)}`, token, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      content: Buffer.from(contentUtf8, 'utf8').toString('base64'),
      branch,
      ...(sha ? { sha } : {}),
    }),
  });
}

async function ghGetFileUtf8({ owner, repo, ref, filePath, token }) {
  const data = await ghFetch(
    `/repos/${owner}/${repo}/contents/${encodeURI(filePath)}?ref=${encodeURIComponent(ref)}`,
    token
  );
  if (data.content && data.encoding === 'base64') {
    return Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
  }
  // Large files (>1MB) use Git Blob API
  if (data.sha) {
    const blob = await ghFetch(`/repos/${owner}/${repo}/git/blobs/${data.sha}`, token);
    return Buffer.from(String(blob.content || '').replace(/\n/g, ''), 'base64').toString('utf8');
  }
  throw new Error('Gagal membaca isi file dari GitHub.');
}

// Collect local source files for app-code push to GitHub (excluding data, uploads, node_modules, dist)
function collectAppSourceFiles() {
  const result = [];
  const IGNORE_DIRS = new Set(['node_modules', 'data', 'uploads', 'dist', '.git', '.vscode']);
  const IGNORE_FILES = new Set(['package-lock.json', '.env']);

  function walk(dir, relPrefix = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (IGNORE_DIRS.has(entry.name)) continue;
        walk(full, rel);
      } else if (entry.isFile()) {
        if (IGNORE_FILES.has(entry.name)) continue;
        if (entry.name.endsWith('.log') || entry.name.endsWith('.db') || entry.name.endsWith('.db-wal') || entry.name.endsWith('.db-shm')) {
          continue;
        }
        const stat = fs.statSync(full);
        if (stat.size > 2 * 1024 * 1024) continue; // skip >2MB binary
        result.push({ rel, full });
      }
    }
  }
  walk(ROOT_DIR);
  return result;
}

// ==================== ROUTES ====================

// GET /api/backup/status
router.get('/status', requireAuth, requireRole('hq_admin'), (req, res) => {
  const s = getSettingsMap();
  const backups = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const full = path.join(BACKUPS_DIR, f);
      const stat = fs.statSync(full);
      return {
        filename: f,
        size: stat.size,
        created_at: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 20);

  const dbStat = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH) : null;

  res.json({
    hostname: os.hostname(),
    db_size: dbStat ? dbStat.size : 0,
    counts: {
      users: db.prepare('SELECT COUNT(*) c FROM users').get().c,
      equipment: db.prepare('SELECT COUNT(*) c FROM equipment').get().c,
      maintenance_logs: db.prepare('SELECT COUNT(*) c FROM maintenance_logs').get().c,
      part_replacements: db.prepare('SELECT COUNT(*) c FROM part_replacements').get().c,
      spare_parts: db.prepare('SELECT COUNT(*) c FROM spare_parts').get().c,
      pm_schedules: db.prepare('SELECT COUNT(*) c FROM pm_schedules').get().c,
      attachments: db.prepare('SELECT COUNT(*) c FROM attachments').get().c,
    },
    local_backups: backups,
    github: {
      repo: s.github_repo || '',
      branch: s.github_branch || 'main',
      data_path: s.github_data_path || 'backups/sipal-airnav-latest.json',
      has_token: Boolean(s.github_token),
      token_preview: maskToken(s.github_token || ''),
      last_push_at: s.last_github_push_at || null,
      last_pull_at: s.last_github_pull_at || null,
      last_code_push_at: s.last_github_code_push_at || null,
      last_code_pull_at: s.last_github_code_pull_at || null,
    },
  });
});

// POST /api/backup/local/create (Create snapshot on server disk)
router.post('/local/create', requireAuth, requireRole('hq_admin'), (req, res) => {
  const { note = '' } = req.body || {};
  const snap = createSnapshotObject({ includeFiles: true, createdBy: req.user.full_name, note });
  const filename = `manual-backup-${formatStamp()}.json`;
  fs.writeFileSync(path.join(BACKUPS_DIR, filename), JSON.stringify(snap, null, 2), 'utf8');
  res.status(201).json({ filename, counts: snap.counts, created_at: snap.created_at });
});

// GET /api/backup/local/download (Download JSON backup immediately)
router.get('/local/download', requireAuth, requireRole('hq_admin'), (req, res) => {
  const includeFiles = req.query.include_files !== '0';
  const snap = createSnapshotObject({
    includeFiles,
    createdBy: req.user.full_name,
    note: 'Unduhan backup manual',
  });
  const filename = `SIPAL-AirNav-Backup-${formatStamp()}.json`;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(JSON.stringify(snap, null, 2));
});

// GET /api/backup/local/download-db (Download raw SQLite DB file)
router.get('/local/download-db', requireAuth, requireRole('hq_admin'), (req, res) => {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {}
  const filename = `SIPAL-AirNav-${formatStamp()}.db`;
  res.download(DB_PATH, filename);
});

// GET /api/backup/local/file/:filename (Download specific saved local snapshot)
router.get('/local/file/:filename', requireAuth, requireRole('hq_admin'), (req, res) => {
  const safe = path.basename(req.params.filename);
  const fp = path.join(BACKUPS_DIR, safe);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'File backup tidak ditemukan.' });
  res.download(fp, safe);
});

// POST /api/backup/local/restore-file/:filename (Restore from saved server snapshot)
router.post('/local/restore-file/:filename', requireAuth, requireRole('hq_admin'), (req, res) => {
  try {
    const safe = path.basename(req.params.filename);
    const fp = path.join(BACKUPS_DIR, safe);
    if (!fs.existsSync(fp)) return res.status(404).json({ error: 'File backup tidak ditemukan.' });
    const snapshot = JSON.parse(fs.readFileSync(fp, 'utf8'));
    const result = restoreFromSnapshotObject(snapshot, req.user.full_name);
    res.json({ message: `Database berhasil direstore dari ${safe}.`, ...result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/backup/local/file/:filename
router.delete('/local/file/:filename', requireAuth, requireRole('hq_admin'), (req, res) => {
  const safe = path.basename(req.params.filename);
  const fp = path.join(BACKUPS_DIR, safe);
  if (fs.existsSync(fp)) fs.unlinkSync(fp);
  res.json({ message: 'File backup lokal dihapus.' });
});

// POST /api/backup/local/restore-upload (Upload .json backup file and restore)
router.post('/local/restore-upload', requireAuth, requireRole('hq_admin'), upload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'File backup (.json) wajib dipilih.' });
    const text = req.file.buffer.toString('utf8');
    const snapshot = JSON.parse(text);
    const result = restoreFromSnapshotObject(snapshot, req.user.full_name);
    res.json({ message: `Restore dari file "${req.file.originalname}" berhasil.`, ...result });
  } catch (err) {
    res.status(400).json({ error: `Gagal restore file backup: ${err.message}` });
  }
});

// ==================== GITHUB CONFIG & SYNC ====================

// PUT /api/backup/github/config
router.put('/github/config', requireAuth, requireRole('hq_admin'), (req, res) => {
  const { repo, branch = 'main', data_path = 'backups/sipal-airnav-latest.json', token } = req.body || {};
  try {
    if (repo) {
      const parsed = parseRepo(repo);
      setSetting('github_repo', parsed.full);
    } else {
      setSetting('github_repo', '');
    }
    setSetting('github_branch', String(branch || 'main').trim());
    setSetting('github_data_path', String(data_path || 'backups/sipal-airnav-latest.json').trim().replace(/^\/+/, ''));
    if (token && String(token).trim()) {
      setSetting('github_token', String(token).trim());
    }
    const s = getSettingsMap();
    res.json({
      message: 'Konfigurasi GitHub berhasil disimpan.',
      github: {
        repo: s.github_repo || '',
        branch: s.github_branch || 'main',
        data_path: s.github_data_path || 'backups/sipal-airnav-latest.json',
        has_token: Boolean(s.github_token),
        token_preview: maskToken(s.github_token || ''),
      },
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/backup/github/test
router.post('/github/test', requireAuth, requireRole('hq_admin'), async (req, res) => {
  try {
    const s = getSettingsMap();
    const repoStr = req.body?.repo || s.github_repo;
    const token = req.body?.token || s.github_token;
    const branch = req.body?.branch || s.github_branch || 'main';
    if (!repoStr) return res.status(400).json({ error: 'Repository GitHub belum diisi.' });
    if (!token) return res.status(400).json({ error: 'Personal Access Token (PAT) GitHub belum diisi.' });

    const { owner, repo, full } = parseRepo(repoStr);
    const repoInfo = await ghFetch(`/repos/${owner}/${repo}`, token);
    let branchExists = true;
    try {
      await ghFetch(`/repos/${owner}/${repo}/branches/${encodeURIComponent(branch)}`, token);
    } catch {
      branchExists = false;
    }

    res.json({
      ok: true,
      repo: full,
      private: repoInfo.private,
      default_branch: repoInfo.default_branch,
      branch_checked: branch,
      branch_exists: branchExists,
      permissions: repoInfo.permissions || {},
      message: `Terhubung ke GitHub (${full}, ${repoInfo.private ? 'Private' : 'Public'}).`,
    });
  } catch (err) {
    res.status(400).json({ error: `Gagal terhubung ke GitHub: ${err.message}` });
  }
});

// POST /api/backup/github/push-data (Backup DB + files to GitHub)
router.post('/github/push-data', requireAuth, requireRole('hq_admin'), async (req, res) => {
  try {
    const s = getSettingsMap();
    if (!s.github_repo || !s.github_token) {
      return res.status(400).json({ error: 'Lengkapi Repository dan Token GitHub terlebih dahulu.' });
    }
    const { owner, repo } = parseRepo(s.github_repo);
    const branch = s.github_branch || 'main';
    const dataPath = s.github_data_path || 'backups/sipal-airnav-latest.json';
    const includeFiles = req.body?.include_files !== false;
    const saveHistory = req.body?.save_history !== false;
    const note = String(req.body?.note || '').trim();

    const snap = createSnapshotObject({
      includeFiles,
      createdBy: req.user.full_name,
      note: note || `Backup ke GitHub dari ${os.hostname()}`,
    });
    const contentUtf8 = JSON.stringify(snap, null, 2);
    const commitMsg = note
      ? `Backup SIPAL AirNav: ${note} (${os.hostname()})`
      : `Backup SIPAL AirNav oleh ${req.user.full_name} dari ${os.hostname()} (${formatStamp()})`;

    const latestRes = await ghPutFile({
      owner,
      repo,
      branch,
      filePath: dataPath,
      contentUtf8,
      message: commitMsg,
      token: s.github_token,
    });

    let historyPath = null;
    if (saveHistory) {
      historyPath = `backups/history/sipal-backup-${formatStamp()}.json`;
      await ghPutFile({
        owner,
        repo,
        branch,
        filePath: historyPath,
        contentUtf8,
        message: `Arsip ${commitMsg}`,
        token: s.github_token,
      });
    }

    const nowIso = new Date().toISOString();
    setSetting('last_github_push_at', nowIso);

    res.json({
      message: `Backup data berhasil dikirim ke GitHub (${s.github_repo} @ ${branch}).`,
      commit_sha: latestRes.commit?.sha?.slice(0, 7),
      commit_url: latestRes.commit?.html_url,
      data_path: dataPath,
      history_path: historyPath,
      counts: snap.counts,
      pushed_at: nowIso,
    });
  } catch (err) {
    res.status(400).json({ error: `Gagal backup ke GitHub: ${err.message}` });
  }
});

// GET /api/backup/github/history (List commits for the backup file in GitHub)
router.get('/github/history', requireAuth, requireRole('hq_admin'), async (req, res) => {
  try {
    const s = getSettingsMap();
    if (!s.github_repo || !s.github_token) {
      return res.json({ commits: [], configured: false });
    }
    const { owner, repo } = parseRepo(s.github_repo);
    const branch = s.github_branch || 'main';
    const dataPath = s.github_data_path || 'backups/sipal-airnav-latest.json';

    const commits = await ghFetch(
      `/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&path=${encodeURIComponent(dataPath)}&per_page=15`,
      s.github_token
    );

    res.json({
      configured: true,
      commits: (commits || []).map((c) => ({
        sha: c.sha,
        short_sha: c.sha.slice(0, 7),
        message: c.commit?.message || '',
        date: c.commit?.author?.date || '',
        author: c.commit?.author?.name || '',
        html_url: c.html_url,
      })),
    });
  } catch (err) {
    res.status(400).json({ error: `Gagal membaca riwayat GitHub: ${err.message}` });
  }
});

// POST /api/backup/github/pull-data (Restore data from GitHub latest or specific commit SHA)
router.post('/github/pull-data', requireAuth, requireRole('hq_admin'), async (req, res) => {
  try {
    const s = getSettingsMap();
    if (!s.github_repo || !s.github_token) {
      return res.status(400).json({ error: 'Lengkapi Repository dan Token GitHub terlebih dahulu.' });
    }
    const { owner, repo } = parseRepo(s.github_repo);
    const ref = req.body?.ref || s.github_branch || 'main';
    const dataPath = s.github_data_path || 'backups/sipal-airnav-latest.json';

    const jsonText = await ghGetFileUtf8({
      owner,
      repo,
      ref,
      filePath: dataPath,
      token: s.github_token,
    });
    const snapshot = JSON.parse(jsonText);
    const result = restoreFromSnapshotObject(snapshot, req.user.full_name);

    const nowIso = new Date().toISOString();
    setSetting('last_github_pull_at', nowIso);

    res.json({
      message: `Data berhasil ditarik & direstore dari GitHub (${s.github_repo} @ ${String(ref).slice(0, 12)}).`,
      source_hostname: snapshot.hostname,
      source_created_at: snapshot.created_at,
      pulled_at: nowIso,
      ...result,
    });
  } catch (err) {
    res.status(400).json({ error: `Gagal tarik data dari GitHub: ${err.message}` });
  }
});

// ==================== GITHUB APP CODE PUSH & PULL (NO GIT CLI NEEDED!) ====================

// POST /api/backup/github/push-code (Upload local application source code changes to GitHub!)
router.post('/github/push-code', requireAuth, requireRole('hq_admin'), async (req, res) => {
  try {
    const s = getSettingsMap();
    if (!s.github_repo || !s.github_token) {
      return res.status(400).json({ error: 'Lengkapi Repository dan Token GitHub terlebih dahulu.' });
    }
    const { owner, repo } = parseRepo(s.github_repo);
    const branch = s.github_branch || 'main';
    const commitMsg = String(req.body?.message || '').trim() || `Update aplikasi SIPAL AirNav dari ${os.hostname()} (${formatStamp()})`;

    // 1. Get current branch HEAD commit & tree (or handle empty repo)
    let parentSha = null;
    let baseTreeSha = null;
    try {
      const refData = await ghFetch(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, s.github_token);
      parentSha = refData.object.sha;
      const commitData = await ghFetch(`/repos/${owner}/${repo}/git/commits/${parentSha}`, s.github_token);
      baseTreeSha = commitData.tree.sha;
    } catch (err) {
      if (err.status !== 404 && err.status !== 409) throw err;
    }

    // 2. Collect all app source files (excluding data/, uploads/, node_modules/, dist/)
    const sourceFiles = collectAppSourceFiles();
    const treeEntries = [];

    for (const f of sourceFiles) {
      const buf = fs.readFileSync(f.full);
      const blob = await ghFetch(`/repos/${owner}/${repo}/git/blobs`, s.github_token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: buf.toString('base64'),
          encoding: 'base64',
        }),
      });
      treeEntries.push({
        path: f.rel,
        mode: '100644',
        type: 'blob',
        sha: blob.sha,
      });
    }

    // 3. Create new tree (keep existing backups/ folder intact via base_tree if present)
    const newTree = await ghFetch(`/repos/${owner}/${repo}/git/trees`, s.github_token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(baseTreeSha ? { base_tree: baseTreeSha } : {}),
        tree: treeEntries,
      }),
    });

    // 4. Create commit
    const newCommit = await ghFetch(`/repos/${owner}/${repo}/git/commits`, s.github_token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: commitMsg,
        tree: newTree.sha,
        ...(parentSha ? { parents: [parentSha] } : {}),
      }),
    });

    // 5. Update or create branch ref
    if (parentSha) {
      await ghFetch(`/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, s.github_token, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: newCommit.sha, force: false }),
      });
    } else {
      await ghFetch(`/repos/${owner}/${repo}/git/refs`, s.github_token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: newCommit.sha }),
      });
    }

    const nowIso = new Date().toISOString();
    setSetting('last_github_code_push_at', nowIso);

    res.json({
      message: `${sourceFiles.length} file kode aplikasi berhasil di-upload ke GitHub (${s.github_repo} @ ${branch}).`,
      files_pushed: sourceFiles.length,
      commit_sha: newCommit.sha.slice(0, 7),
      commit_url: `https://github.com/${owner}/${repo}/commit/${newCommit.sha}`,
      pushed_at: nowIso,
    });
  } catch (err) {
    res.status(400).json({ error: `Gagal upload kode ke GitHub: ${err.message}` });
  }
});

// POST /api/backup/github/pull-code (Download latest app code zipball from GitHub, update source safely, rebuild!)
router.post('/github/pull-code', requireAuth, requireRole('hq_admin'), async (req, res) => {
  try {
    const s = getSettingsMap();
    if (!s.github_repo || !s.github_token) {
      return res.status(400).json({ error: 'Lengkapi Repository dan Token GitHub terlebih dahulu.' });
    }
    const { owner, repo } = parseRepo(s.github_repo);
    const branch = s.github_branch || 'main';
    const runBuild = req.body?.run_build !== false;

    // Auto safety backup of data before code update
    const safety = saveLocalSafetyBackup('auto-pre-code-update', req.user.full_name);

    // Download zipball from GitHub API
    const zipRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/zipball/${encodeURIComponent(branch)}`, {
      headers: {
        Authorization: `Bearer ${s.github_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'SIPAL-AirNav-App/1.0',
      },
      redirect: 'follow',
    });
    if (!zipRes.ok) {
      throw new Error(`Gagal mengunduh kode dari GitHub (${zipRes.status}).`);
    }

    const tmpDir = path.join(os.tmpdir(), `sipal-update-${Date.now()}`);
    const zipPath = path.join(tmpDir, 'repo.zip');
    const extractDir = path.join(tmpDir, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });

    const arrBuf = await zipRes.arrayBuffer();
    fs.writeFileSync(zipPath, Buffer.from(arrBuf));

    // Extract zip using PowerShell Expand-Archive on Windows (or unzip on Linux/Mac)
    if (process.platform === 'win32') {
      execSync(
        `powershell -NoProfile -Command "Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force"`,
        { stdio: 'pipe' }
      );
    } else {
      execSync(`unzip -oq "${zipPath}" -d "${extractDir}"`, { stdio: 'pipe' });
    }

    const extractedRoots = fs.readdirSync(extractDir).filter((n) => fs.statSync(path.join(extractDir, n)).isDirectory());
    if (extractedRoots.length === 0) throw new Error('Arsip GitHub kosong.');
    const srcRoot = path.join(extractDir, extractedRoots[0]);

    // Copy safe application paths only (NEVER touch data/, uploads/, node_modules/, .env)
    const PROTECTED = new Set(['data', 'uploads', 'node_modules', '.git', 'backups', '.env']);
    let updatedCount = 0;

    function copySafe(fromDir, toDir) {
      fs.mkdirSync(toDir, { recursive: true });
      for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
        if (fromDir === srcRoot && PROTECTED.has(entry.name)) continue;
        if (entry.name === 'node_modules') continue;
        const src = path.join(fromDir, entry.name);
        const dst = path.join(toDir, entry.name);
        if (entry.isDirectory()) {
          copySafe(src, dst);
        } else if (entry.isFile()) {
          fs.copyFileSync(src, dst);
          updatedCount++;
        }
      }
    }
    copySafe(srcRoot, ROOT_DIR);

    // Clean temp
    fs.rmSync(tmpDir, { recursive: true, force: true });

    let buildOutput = '';
    if (runBuild) {
      buildOutput = execSync('npm run build', { cwd: ROOT_DIR, encoding: 'utf8', stdio: 'pipe' });
    }

    const nowIso = new Date().toISOString();
    setSetting('last_github_code_pull_at', nowIso);

    res.json({
      message: `Update aplikasi berhasil (${updatedCount} file diperbarui${runBuild ? ' & frontend selesai dibuild' : ''}). Restart START-SIPAL.bat jika ada perubahan server.`,
      files_updated: updatedCount,
      safety_backup: safety.filename,
      built: runBuild,
      build_tail: buildOutput ? buildOutput.slice(-300) : '',
      pulled_at: nowIso,
    });
  } catch (err) {
    res.status(400).json({ error: `Gagal update kode dari GitHub: ${err.message}` });
  }
});

export default router;

import './env.js';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { db, initDatabase, UPLOADS_DIR } from './db.js';
import authRoutes from './routes/auth.js';
import branchesRoutes from './routes/branches.js';
import dashboardRoutes from './routes/dashboard.js';
import equipmentRoutes from './routes/equipment.js';
import maintenanceRoutes from './routes/maintenance.js';
import partsRoutes from './routes/parts.js';
import schedulesRoutes from './routes/schedules.js';
import attachmentsRoutes from './routes/attachments.js';
import reportsRoutes from './routes/reports.js';
import backupRoutes, { configureBackupServerRuntime } from './routes/backup.js';
import auditRoutes from './routes/audit.js';
import toolsRoutes from './routes/tools.js';
import amoRoutes from './routes/amo.js';
import operationsRoutes from './routes/operations.js';
import logisticsRoutes from './routes/logistics.js';
import importsRoutes from './routes/imports.js';

const BOOT_ID = crypto.randomBytes(6).toString('hex');
const STARTED_AT = new Date().toISOString();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIST = path.resolve(__dirname, '..', 'client', 'dist');

initDatabase();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Basic production security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Lightweight built-in gzip compression for fast LAN transfer of JSON/assets
app.use((req, res, next) => {
  const accept = String(req.headers['accept-encoding'] || '');
  if (!accept.includes('gzip') || req.path.startsWith('/api/reports/export/') || req.path.startsWith('/api/backup/local/download')) {
    return next();
  }
  const origJson = res.json.bind(res);
  res.json = (body) => {
    const jsonStr = JSON.stringify(body);
    if (jsonStr.length < 1024) {
      return origJson(body);
    }
    const gz = zlib.gzipSync(jsonStr);
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Vary', 'Accept-Encoding');
    return res.send(gz);
  };
  next();
});

// Static uploaded attachments
app.use('/uploads', express.static(UPLOADS_DIR));

// API routes
app.get('/api/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    status: 'ok',
    app: 'SIPAL AirNav',
    boot_id: BOOT_ID,
    started_at: STARTED_AT,
    pid: process.pid,
    platform: process.platform,
    time: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/branches', branchesRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/equipment', equipmentRoutes);
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/parts', partsRoutes);
app.use('/api/schedules', schedulesRoutes);
app.use('/api/attachments', attachmentsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/backup', backupRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/tools', toolsRoutes);
app.use('/api/amo', amoRoutes);
app.use('/api/operations', operationsRoutes);
app.use('/api/logistics', logisticsRoutes);
app.use('/api/imports', importsRoutes);

// Serve built frontend in production / LAN mode (with PWA-safe cache headers)
if (fs.existsSync(CLIENT_DIST)) {
  app.use(
    express.static(CLIENT_DIST, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest') || filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
        if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        }
      },
    })
  );
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

// Global error handler
app.use((err, req, res, next) => {
  console.error('[Server Error]', err);
  res.status(500).json({ error: err.message || 'Terjadi kesalahan pada server.' });
});

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

const server = app.listen(PORT, HOST, () => {
  console.log(`\n=======================================================`);
  console.log(`  SIPAL AirNav — Sistem Pemeliharaan Peralatan CNS-ATM`);
  console.log(`=======================================================`);
  console.log(`  Lokal : http://localhost:${PORT}`);
  const lanIps = getLanIps();
  if (lanIps.length > 0) {
    lanIps.forEach((ip) => console.log(`  LAN   : http://${ip}:${PORT}`));
  }
  console.log(`=======================================================\n`);
});

function gracefulShutdown(reason, exitCode = 0) {
  console.log(`[SIPAL] Menghentikan server secara aman (${reason})...`);
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore
  }
  server.close(() => {
    process.exit(exitCode);
  });
  // Force exit if keep-alive sockets linger > 1.5s
  setTimeout(() => process.exit(exitCode), 1500).unref();
}

configureBackupServerRuntime({
  bootId: BOOT_ID,
  onRestart: (reason) => gracefulShutdown(reason || 'restart', 75),
});

process.on('SIGTERM', () => gracefulShutdown('SIGTERM', 0));
process.on('SIGINT', () => gracefulShutdown('SIGINT', 0));

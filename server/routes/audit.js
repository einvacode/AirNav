import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { resolveBranchScope } from '../tenant.js';

const router = express.Router();

function computeAtsepStatus(validUntil, licenseNo) {
  if (!licenseNo || !String(licenseNo).trim()) {
    return { status: 'NO_LICENSE', days_remaining: null };
  }
  if (!validUntil || !String(validUntil).trim()) {
    return { status: 'VALID', days_remaining: null };
  }
  const target = new Date(String(validUntil).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(target.getTime())) return { status: 'VALID', days_remaining: null };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (days < 0) return { status: 'EXPIRED', days_remaining: days };
  if (days <= 60) return { status: 'EXPIRING_SOON', days_remaining: days };
  return { status: 'VALID', days_remaining: days };
}

// GET /api/audit (Immutable Audit Trail — tenant-scoped, paginated)
router.get('/', requireAuth, requireRole('hq_admin', 'hq_viewer', 'branch_admin', 'branch_lead'), (req, res) => {
  const { search = '', action = '', entity_type = '', date_from = '', date_to = '', page, limit } = req.query;
  const branchScope = resolveBranchScope(req);
  const conditions = [];
  const params = [];

  if (branchScope) {
    conditions.push('a.branch_id = ?');
    params.push(branchScope);
  }
  if (search) {
    conditions.push('(a.summary LIKE ? OR a.username LIKE ? OR a.user_full_name LIKE ? OR a.entity_code LIKE ? OR a.branch_code LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q);
  }
  if (action && action !== 'ALL') {
    conditions.push('a.action = ?');
    params.push(action);
  }
  if (entity_type && entity_type !== 'ALL') {
    conditions.push('a.entity_type = ?');
    params.push(entity_type);
  }
  if (date_from) {
    conditions.push('substr(a.created_at, 1, 10) >= ?');
    params.push(date_from);
  }
  if (date_to) {
    conditions.push('substr(a.created_at, 1, 10) <= ?');
    params.push(date_to);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(200, Math.max(10, Number(limit) || 30));
  const offset = (pageNum - 1) * limitNum;

  const total = db.prepare(`SELECT COUNT(*) AS c FROM audit_logs a ${where}`).get(...params).c;
  const items = db
    .prepare(`
      SELECT a.*
      FROM audit_logs a
      ${where}
      ORDER BY a.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, limitNum, offset);

  // Scoped AMO KPIs
  const eqBranchFilter = branchScope ? 'WHERE e.branch_id = ?' : '';
  const eqBranchParams = branchScope ? [branchScope] : [];
  const rtsCounts = db
    .prepare(`
      SELECT
        SUM(CASE WHEN m.amo_status = 'RELEASED' THEN 1 ELSE 0 END) AS released,
        SUM(CASE WHEN m.amo_status = 'PENDING_INSPECTION' THEN 1 ELSE 0 END) AS pending_inspection,
        SUM(CASE WHEN m.amo_status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected,
        SUM(CASE WHEN m.amo_status = 'OPEN' THEN 1 ELSE 0 END) AS open_wo
      FROM maintenance_logs m
      JOIN equipment e ON e.id = m.equipment_id
      ${eqBranchFilter}
    `)
    .get(...eqBranchParams);

  const userRows = branchScope
    ? db.prepare('SELECT atsep_license_no, atsep_valid_until, role, is_active FROM users WHERE is_active = 1 AND branch_id = ?').all(branchScope)
    : db.prepare('SELECT atsep_license_no, atsep_valid_until, role, is_active FROM users WHERE is_active = 1').all();

  let atsepExpired = 0;
  let atsepExpiring = 0;
  for (const u of userRows) {
    if (u.role === 'viewer' || u.role === 'hq_viewer') continue;
    const st = computeAtsepStatus(u.atsep_valid_until, u.atsep_license_no);
    if (st.status === 'EXPIRED') atsepExpired++;
    else if (st.status === 'EXPIRING_SOON') atsepExpiring++;
  }

  res.json({
    items,
    total,
    page: pageNum,
    limit: limitNum,
    total_pages: Math.max(1, Math.ceil(total / limitNum)),
    kpis: {
      total_audit: total,
      released: Number(rtsCounts?.released || 0),
      pending_inspection: Number(rtsCounts?.pending_inspection || 0),
      rejected: Number(rtsCounts?.rejected || 0),
      open_wo: Number(rtsCounts?.open_wo || 0),
      atsep_expired: atsepExpired,
      atsep_expiring_soon: atsepExpiring,
    },
  });
});

// GET /api/audit/atsep-compliance (Personnel ATSEP Licensing Matrix — CASR Part 69)
router.get('/atsep-compliance', requireAuth, requireRole('hq_admin', 'hq_viewer', 'branch_admin', 'branch_lead'), (req, res) => {
  const branchScope = resolveBranchScope(req);
  const where = branchScope ? 'WHERE u.branch_id = ?' : '';
  const params = branchScope ? [branchScope] : [];

  const users = db
    .prepare(`
      SELECT u.id, u.username, u.full_name, u.nip, u.role, u.branch_id, u.unit, u.is_active,
             u.atsep_license_no, u.atsep_ratings, u.atsep_valid_until, u.inspector_auth,
             b.code AS branch_code, b.name AS branch_name
      FROM users u
      LEFT JOIN branches b ON b.id = u.branch_id
      ${where}
      ORDER BY (CASE WHEN u.branch_id IS NULL THEN 0 ELSE 1 END), b.code ASC, u.full_name ASC
    `)
    .all(...params);

  const enriched = users.map((u) => {
    const comp = computeAtsepStatus(u.atsep_valid_until, u.atsep_license_no);
    const ratingsList = String(u.atsep_ratings || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      ...u,
      ratings_list: ratingsList,
      atsep_status: comp.status,
      days_remaining: comp.days_remaining,
    };
  });

  const summary = {
    total_personnel: enriched.filter((u) => u.is_active).length,
    certifying_inspectors: enriched.filter((u) => u.is_active && (u.inspector_auth === 1 || ['hq_admin', 'branch_admin', 'branch_lead'].includes(u.role))).length,
    valid: enriched.filter((u) => u.is_active && u.atsep_status === 'VALID').length,
    expiring_soon: enriched.filter((u) => u.is_active && u.atsep_status === 'EXPIRING_SOON').length,
    expired: enriched.filter((u) => u.is_active && u.atsep_status === 'EXPIRED').length,
    no_license: enriched.filter((u) => u.is_active && u.atsep_status === 'NO_LICENSE' && !['viewer', 'hq_viewer'].includes(u.role)).length,
  };

  res.json({ items: enriched, summary });
});

export default router;

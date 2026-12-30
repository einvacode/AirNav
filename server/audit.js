import { db } from './db.js';

function safeJson(obj) {
  if (obj === undefined || obj === null) return '';
  try {
    return JSON.stringify(obj).slice(0, 6000);
  } catch {
    return '';
  }
}

/**
 * Append an immutable AMO audit log record. Never throws so business transactions stay reliable.
 */
export function logAudit(
  req,
  {
    branchId = null,
    branchCode = '',
    action,
    entityType,
    entityId = null,
    entityCode = '',
    summary,
    before = null,
    after = null,
    actor = null,
  }
) {
  try {
    const u = actor || req?.user || {};
    const resolvedBranchId = branchId !== null && branchId !== undefined ? Number(branchId) || null : (u.branch_id ?? null);
    let resolvedBranchCode = branchCode || '';
    if (!resolvedBranchCode && resolvedBranchId) {
      const br = db.prepare('SELECT code FROM branches WHERE id = ?').get(resolvedBranchId);
      if (br?.code) resolvedBranchCode = br.code;
    }
    const ip = req ? String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '') : '';

    db.prepare(`
      INSERT INTO audit_logs (
        branch_id, branch_code, user_id, username, user_full_name, user_role,
        action, entity_type, entity_id, entity_code, summary, before_json, after_json, ip_address
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      resolvedBranchId,
      resolvedBranchCode,
      u.id ?? null,
      u.username || '',
      u.full_name || 'System',
      u.role || '',
      String(action || 'ACTION').toUpperCase(),
      String(entityType || 'system').toLowerCase(),
      entityId !== null && entityId !== undefined ? Number(entityId) : null,
      String(entityCode || ''),
      String(summary || ''),
      safeJson(before),
      safeJson(after),
      ip
    );
  } catch (err) {
    console.error('[AuditLog Warning]', err?.message || err);
  }
}

export const HQ_ROLES = new Set(['hq_admin', 'hq_viewer']);
export const EDIT_ROLES = new Set(['hq_admin', 'branch_admin', 'technician']);
export const USER_MGMT_ROLES = new Set(['hq_admin', 'branch_admin']);
export const ALL_ROLES = ['hq_admin', 'hq_viewer', 'branch_admin', 'branch_lead', 'technician', 'viewer'];
export const BRANCH_ROLES = ['branch_admin', 'branch_lead', 'technician', 'viewer'];

export function isHqRole(role) {
  return HQ_ROLES.has(role);
}

export function canEditRole(role) {
  return EDIT_ROLES.has(role);
}

export function canManageUsersRole(role) {
  return USER_MGMT_ROLES.has(role);
}

/**
 * Resolves the effective branch_id filter for the current request.
 * - Branch users are ALWAYS locked to req.user.branch_id (ignores query/header overrides).
 * - HQ users return null (ALL branches) unless ?branch_id=<num> or X-Branch-Id: <num> is passed.
 */
export function resolveBranchScope(req) {
  if (!req.user) return null;
  if (!isHqRole(req.user.role)) {
    return Number(req.user.branch_id) || -1;
  }
  const raw = req.query?.branch_id ?? req.headers?.['x-branch-id'];
  if (raw === undefined || raw === null || raw === '' || raw === 'ALL') {
    return null;
  }
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Resolves the target branch_id when creating a resource (equipment / spare_part).
 * - Branch users ALWAYS get req.user.branch_id.
 * - HQ users use body.branch_id or header X-Branch-Id.
 */
export function resolveTargetBranchId(req, bodyBranchId) {
  if (!isHqRole(req.user.role)) {
    return Number(req.user.branch_id) || null;
  }
  const raw = bodyBranchId ?? req.headers?.['x-branch-id'];
  if (raw === undefined || raw === null || raw === '' || raw === 'ALL') {
    return null;
  }
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Returns true if req.user is allowed to access/modify a record owned by targetBranchId.
 */
export function hasBranchAccess(req, targetBranchId) {
  if (!req.user) return false;
  if (isHqRole(req.user.role)) return true;
  return Number(req.user.branch_id) === Number(targetBranchId);
}

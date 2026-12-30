import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { enrichDurability } from '../durability.js';
import { isHqRole, resolveBranchScope } from '../tenant.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const in7Days = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const branchScope = resolveBranchScope(req);
  const isHqNational = isHqRole(req.user.role) && branchScope === null;

  const eqBranchCond = branchScope ? 'AND e.branch_id = ?' : '';
  const eqBranchWhere = branchScope ? 'WHERE e.branch_id = ?' : '';
  const spBranchCond = branchScope ? 'AND sp.branch_id = ?' : '';
  const bp = branchScope ? [branchScope] : [];

  const eqStats = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN e.status = 'NORMAL' THEN 1 ELSE 0 END) AS normal_count,
      SUM(CASE WHEN e.status = 'DEGRADED' THEN 1 ELSE 0 END) AS degraded_count,
      SUM(CASE WHEN e.status = 'MAINTENANCE' THEN 1 ELSE 0 END) AS maintenance_count,
      SUM(CASE WHEN e.status = 'FAULT' THEN 1 ELSE 0 END) AS fault_count,
      SUM(CASE WHEN e.status = 'DECOMMISSIONED' THEN 1 ELSE 0 END) AS decommissioned_count
    FROM equipment e
    ${eqBranchWhere}
  `).get(...bp);

  const activeTotal = (eqStats.total || 0) - (eqStats.decommissioned_count || 0);
  const availabilityPct = activeTotal > 0
    ? Math.round(((eqStats.normal_count || 0) / activeTotal) * 1000) / 10
    : 100;

  const byCategory = db.prepare(`
    SELECT
      e.category,
      COUNT(*) AS total,
      SUM(CASE WHEN e.status = 'NORMAL' THEN 1 ELSE 0 END) AS normal,
      SUM(CASE WHEN e.status IN ('DEGRADED', 'MAINTENANCE', 'FAULT') THEN 1 ELSE 0 END) AS issue
    FROM equipment e
    WHERE e.status != 'DECOMMISSIONED' ${eqBranchCond}
    GROUP BY e.category
    ORDER BY e.category
  `).all(...bp);

  const pmStats = db.prepare(`
    SELECT
      COUNT(*) AS total_active,
      SUM(CASE WHEN p.next_due_date < ? THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN p.next_due_date >= ? AND p.next_due_date <= ? THEN 1 ELSE 0 END) AS due_soon
    FROM pm_schedules p
    JOIN equipment e ON e.id = p.equipment_id
    WHERE p.is_active = 1 ${eqBranchCond}
  `).get(today, today, in7Days, ...bp);

  const lowStockTotal = db.prepare(`
    SELECT COUNT(*) AS c FROM spare_parts sp WHERE sp.stock_qty <= sp.min_stock ${spBranchCond}
  `).get(...bp).c;

  const lowStockParts = db.prepare(`
    SELECT sp.id, sp.part_code, sp.part_number, sp.name, sp.category, sp.stock_qty, sp.min_stock, sp.unit, sp.storage_location,
           b.code AS branch_code, b.name AS branch_name
    FROM spare_parts sp
    LEFT JOIN branches b ON b.id = sp.branch_id
    WHERE sp.stock_qty <= sp.min_stock ${spBranchCond}
    ORDER BY (sp.stock_qty - sp.min_stock) ASC
    LIMIT 8
  `).all(...bp);

  const urgentSchedules = db.prepare(`
    SELECT
      p.id, p.title, p.frequency_type, p.next_due_date, p.assigned_to,
      e.id AS equipment_id, e.code AS equipment_code, e.name AS equipment_name, e.category, e.location,
      b.code AS branch_code, b.name AS branch_name
    FROM pm_schedules p
    JOIN equipment e ON e.id = p.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE p.is_active = 1 AND p.next_due_date <= ? ${eqBranchCond}
    ORDER BY p.next_due_date ASC
    LIMIT 8
  `).all(in7Days, ...bp);

  const recentMaintenance = db.prepare(`
    SELECT
      m.id, m.work_order_no, m.type, m.title, m.start_date, m.condition_after,
      m.technician_name, m.downtime_minutes,
      e.id AS equipment_id, e.code AS equipment_code, e.name AS equipment_name, e.category,
      b.code AS branch_code, b.name AS branch_name
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE 1=1 ${eqBranchCond}
    ORDER BY m.start_date DESC, m.id DESC
    LIMIT 8
  `).all(...bp);

  const recentReplacements = db.prepare(`
    SELECT
      r.id, r.replacement_date, r.part_name, r.part_brand, r.part_number, r.quantity, r.unit,
      r.old_serial_number, r.new_serial_number, r.reason,
      e.id AS equipment_id, e.code AS equipment_code, e.name AS equipment_name,
      b.code AS branch_code, b.name AS branch_name
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE 1=1 ${eqBranchCond}
    ORDER BY r.replacement_date DESC, r.id DESC
    LIMIT 6
  `).all(...bp);

  const monthlyTrend = db.prepare(`
    SELECT
      substr(m.start_date, 1, 7) AS month,
      SUM(CASE WHEN m.type = 'PREVENTIVE' THEN 1 ELSE 0 END) AS preventive,
      SUM(CASE WHEN m.type = 'CORRECTIVE' THEN 1 ELSE 0 END) AS corrective,
      SUM(CASE WHEN m.type NOT IN ('PREVENTIVE', 'CORRECTIVE') THEN 1 ELSE 0 END) AS other
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    WHERE 1=1 ${eqBranchCond}
    GROUP BY substr(m.start_date, 1, 7)
    ORDER BY month DESC
    LIMIT 6
  `).all(...bp).reverse();

  const totalReplacements = db.prepare(`
    SELECT COUNT(*) AS c FROM part_replacements r JOIN equipment e ON e.id = r.equipment_id WHERE 1=1 ${eqBranchCond}
  `).get(...bp).c;

  const totalMaintenance = db.prepare(`
    SELECT COUNT(*) AS c FROM maintenance_logs m JOIN equipment e ON e.id = m.equipment_id WHERE 1=1 ${eqBranchCond}
  `).get(...bp).c;

  const durabilityAlertCount = db.prepare(`
    SELECT COUNT(*) AS c
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    WHERE r.is_active_installed = 1 AND r.expected_life_days > 0 AND r.next_service_due IS NOT NULL
      AND date(r.next_service_due, '-' || COALESCE(r.reminder_before_days, 30) || ' days') <= date('now', 'localtime')
      ${eqBranchCond}
  `).get(...bp).c;

  const durabilityAlerts = db.prepare(`
    SELECT
      r.*,
      e.code AS equipment_code,
      e.name AS equipment_name,
      e.category AS equipment_category,
      e.location AS equipment_location,
      b.code AS branch_code,
      b.name AS branch_name
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE r.is_active_installed = 1 AND r.expected_life_days > 0 AND r.next_service_due IS NOT NULL
      AND date(r.next_service_due, '-' || COALESCE(r.reminder_before_days, 30) || ' days') <= date('now', 'localtime')
      ${eqBranchCond}
    ORDER BY r.next_service_due ASC
    LIMIT 8
  `).all(...bp).map(enrichDurability);

  // HQ National Command Center: per-branch readiness & workload breakdown!
  let branchSummary = [];
  if (isHqNational) {
    branchSummary = db.prepare(`
      SELECT
        b.id, b.code, b.name, b.region, b.manager_name, b.is_active, b.is_central_warehouse,
        (SELECT COUNT(*) FROM equipment e WHERE e.branch_id = b.id AND e.status != 'DECOMMISSIONED') AS total_equipment,
        (SELECT COUNT(*) FROM equipment e WHERE e.branch_id = b.id AND e.status = 'NORMAL') AS normal_count,
        (SELECT COUNT(*) FROM equipment e WHERE e.branch_id = b.id AND e.status = 'FAULT') AS fault_count,
        (SELECT COUNT(*) FROM equipment e WHERE e.branch_id = b.id AND e.status = 'DEGRADED') AS degraded_count,
        (SELECT COUNT(*) FROM equipment e WHERE e.branch_id = b.id AND e.status = 'MAINTENANCE') AS maintenance_count,
        (SELECT COUNT(*) FROM pm_schedules p JOIN equipment e ON e.id = p.equipment_id WHERE e.branch_id = b.id AND p.is_active = 1 AND p.next_due_date < ?) AS pm_overdue,
        (SELECT COUNT(*) FROM pm_schedules p JOIN equipment e ON e.id = p.equipment_id WHERE e.branch_id = b.id AND p.is_active = 1 AND p.next_due_date >= ? AND p.next_due_date <= ?) AS pm_due_soon,
        (SELECT COUNT(*) FROM part_replacements r JOIN equipment e ON e.id = r.equipment_id
          WHERE e.branch_id = b.id AND r.is_active_installed = 1 AND r.expected_life_days > 0 AND r.next_service_due IS NOT NULL
            AND date(r.next_service_due, '-' || COALESCE(r.reminder_before_days, 30) || ' days') <= date('now', 'localtime')) AS durability_alerts,
        (SELECT COUNT(*) FROM spare_parts sp WHERE sp.branch_id = b.id AND sp.stock_qty <= sp.min_stock) AS low_stock_count,
        (SELECT COALESCE(SUM(sp.stock_qty), 0) FROM spare_parts sp WHERE sp.branch_id = b.id) AS spare_part_units,
        (SELECT COUNT(*) FROM maintenance_logs m JOIN equipment e ON e.id = m.equipment_id WHERE e.branch_id = b.id) AS total_logs,
        (SELECT MAX(m.start_date) FROM maintenance_logs m JOIN equipment e ON e.id = m.equipment_id WHERE e.branch_id = b.id) AS last_activity,
        (SELECT COUNT(*) FROM users u WHERE u.branch_id = b.id AND u.is_active = 1) AS active_users
      FROM branches b
      WHERE b.is_active = 1
      ORDER BY b.is_central_warehouse ASC, fault_count DESC, pm_overdue DESC, b.code ASC
    `).all(today, today, in7Days).map((row) => {
      const tot = row.total_equipment || 0;
      return {
        ...row,
        availability_pct: tot > 0 ? Math.round(((row.normal_count || 0) / tot) * 1000) / 10 : 100,
      };
    });
  }

  const activeBranchInfo = branchScope
    ? db.prepare('SELECT id, code, name, region, manager_name FROM branches WHERE id = ?').get(branchScope)
    : null;

  res.json({
    scope: {
      is_hq_national: isHqNational,
      branch_id: branchScope,
      branch: activeBranchInfo,
      total_branches: isHqNational ? branchSummary.length : 1,
    },
    kpis: {
      total_equipment: eqStats.total || 0,
      normal_count: eqStats.normal_count || 0,
      degraded_count: eqStats.degraded_count || 0,
      maintenance_count: eqStats.maintenance_count || 0,
      fault_count: eqStats.fault_count || 0,
      availability_pct: availabilityPct,
      pm_overdue: pmStats.overdue || 0,
      pm_due_soon: pmStats.due_soon || 0,
      low_stock_count: lowStockTotal,
      durability_alert_count: durabilityAlertCount,
      total_maintenance: totalMaintenance,
      total_replacements: totalReplacements,
    },
    branch_summary: branchSummary,
    by_category: byCategory,
    monthly_trend: monthlyTrend,
    urgent_schedules: urgentSchedules,
    low_stock_parts: lowStockParts,
    durability_alerts: durabilityAlerts,
    recent_maintenance: recentMaintenance,
    recent_replacements: recentReplacements,
  });
});

export default router;

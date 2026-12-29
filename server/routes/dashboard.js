import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { enrichDurability } from '../durability.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const in7Days = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const eqStats = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'NORMAL' THEN 1 ELSE 0 END) AS normal_count,
      SUM(CASE WHEN status = 'DEGRADED' THEN 1 ELSE 0 END) AS degraded_count,
      SUM(CASE WHEN status = 'MAINTENANCE' THEN 1 ELSE 0 END) AS maintenance_count,
      SUM(CASE WHEN status = 'FAULT' THEN 1 ELSE 0 END) AS fault_count,
      SUM(CASE WHEN status = 'DECOMMISSIONED' THEN 1 ELSE 0 END) AS decommissioned_count
    FROM equipment
  `).get();

  const activeTotal = (eqStats.total || 0) - (eqStats.decommissioned_count || 0);
  const availabilityPct = activeTotal > 0
    ? Math.round(((eqStats.normal_count || 0) / activeTotal) * 1000) / 10
    : 100;

  const byCategory = db.prepare(`
    SELECT
      category,
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'NORMAL' THEN 1 ELSE 0 END) AS normal,
      SUM(CASE WHEN status IN ('DEGRADED', 'MAINTENANCE', 'FAULT') THEN 1 ELSE 0 END) AS issue
    FROM equipment
    WHERE status != 'DECOMMISSIONED'
    GROUP BY category
    ORDER BY category
  `).all();

  const pmStats = db.prepare(`
    SELECT
      COUNT(*) AS total_active,
      SUM(CASE WHEN next_due_date < ? THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN next_due_date >= ? AND next_due_date <= ? THEN 1 ELSE 0 END) AS due_soon
    FROM pm_schedules
    WHERE is_active = 1
  `).get(today, today, in7Days);

  const lowStockParts = db.prepare(`
    SELECT id, part_code, part_number, name, category, stock_qty, min_stock, unit, storage_location
    FROM spare_parts
    WHERE stock_qty <= min_stock
    ORDER BY (stock_qty - min_stock) ASC
    LIMIT 8
  `).all();

  const urgentSchedules = db.prepare(`
    SELECT
      p.id, p.title, p.frequency_type, p.next_due_date, p.assigned_to,
      e.id AS equipment_id, e.code AS equipment_code, e.name AS equipment_name, e.category, e.location
    FROM pm_schedules p
    JOIN equipment e ON e.id = p.equipment_id
    WHERE p.is_active = 1 AND p.next_due_date <= ?
    ORDER BY p.next_due_date ASC
    LIMIT 8
  `).all(in7Days);

  const recentMaintenance = db.prepare(`
    SELECT
      m.id, m.work_order_no, m.type, m.title, m.start_date, m.condition_after,
      m.technician_name, m.downtime_minutes,
      e.id AS equipment_id, e.code AS equipment_code, e.name AS equipment_name, e.category
    FROM maintenance_logs m
    JOIN equipment e ON e.id = m.equipment_id
    ORDER BY m.start_date DESC, m.id DESC
    LIMIT 8
  `).all();

  const recentReplacements = db.prepare(`
    SELECT
      r.id, r.replacement_date, r.part_name, r.part_number, r.quantity, r.unit,
      r.old_serial_number, r.new_serial_number, r.reason,
      e.id AS equipment_id, e.code AS equipment_code, e.name AS equipment_name
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    ORDER BY r.replacement_date DESC, r.id DESC
    LIMIT 6
  `).all();

  // Monthly maintenance trend (last 6 months)
  const monthlyTrend = db.prepare(`
    SELECT
      substr(start_date, 1, 7) AS month,
      SUM(CASE WHEN type = 'PREVENTIVE' THEN 1 ELSE 0 END) AS preventive,
      SUM(CASE WHEN type = 'CORRECTIVE' THEN 1 ELSE 0 END) AS corrective,
      SUM(CASE WHEN type NOT IN ('PREVENTIVE', 'CORRECTIVE') THEN 1 ELSE 0 END) AS other
    FROM maintenance_logs
    GROUP BY substr(start_date, 1, 7)
    ORDER BY month DESC
    LIMIT 6
  `).all().reverse();

  const totalReplacements = db.prepare('SELECT COUNT(*) as c FROM part_replacements').get().c;
  const totalMaintenance = db.prepare('SELECT COUNT(*) as c FROM maintenance_logs').get().c;

  // Part durability alerts filtered directly in SQLite (scalable to tens of thousands of parts!)
  const durabilityAlertCount = db.prepare(`
    SELECT COUNT(*) AS c
    FROM part_replacements r
    WHERE r.is_active_installed = 1 AND r.expected_life_days > 0 AND r.next_service_due IS NOT NULL
      AND date(r.next_service_due, '-' || COALESCE(r.reminder_before_days, 30) || ' days') <= date('now', 'localtime')
  `).get().c;

  const durabilityAlerts = db.prepare(`
    SELECT
      r.*,
      e.code AS equipment_code,
      e.name AS equipment_name,
      e.category AS equipment_category,
      e.location AS equipment_location
    FROM part_replacements r
    JOIN equipment e ON e.id = r.equipment_id
    WHERE r.is_active_installed = 1 AND r.expected_life_days > 0 AND r.next_service_due IS NOT NULL
      AND date(r.next_service_due, '-' || COALESCE(r.reminder_before_days, 30) || ' days') <= date('now', 'localtime')
    ORDER BY r.next_service_due ASC
    LIMIT 8
  `).all().map(enrichDurability);

  const lowStockTotal = db.prepare('SELECT COUNT(*) AS c FROM spare_parts WHERE stock_qty <= min_stock').get().c;

  res.json({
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

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword, registerUserLoader } from './auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'airnav.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA cache_size = -32000;');
db.exec('PRAGMA temp_store = MEMORY;');
db.exec('PRAGMA foreign_keys = ON;');

registerUserLoader((userId) => {
  return db
    .prepare(
      'SELECT id, username, full_name, nip, role, branch_id, unit, is_active, atsep_license_no, atsep_ratings, atsep_valid_until, inspector_auth FROM users WHERE id = ?'
    )
    .get(userId);
});

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS branches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      region TEXT DEFAULT '',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      manager_name TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      nip TEXT DEFAULT '',
      role TEXT NOT NULL CHECK(role IN ('hq_admin', 'hq_viewer', 'branch_admin', 'branch_lead', 'technician', 'viewer')),
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      unit TEXT DEFAULT 'Teknik CNS-ATM',
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('COM', 'NAV', 'SUR', 'ATM', 'SUP')),
      sub_category TEXT DEFAULT '',
      brand TEXT DEFAULT '',
      model TEXT DEFAULT '',
      serial_number TEXT DEFAULT '',
      asset_number TEXT DEFAULT '',
      location TEXT NOT NULL,
      unit_branch TEXT DEFAULT 'Cabang Utama',
      status TEXT NOT NULL DEFAULT 'NORMAL' CHECK(status IN ('NORMAL', 'DEGRADED', 'MAINTENANCE', 'FAULT', 'DECOMMISSIONED')),
      purchase_date TEXT,
      purchase_price REAL DEFAULT 0,
      vendor TEXT DEFAULT '',
      po_number TEXT DEFAULT '',
      warranty_until TEXT,
      install_date TEXT,
      commissioning_date TEXT,
      ba_install_number TEXT DEFAULT '',
      expected_life_years INTEGER DEFAULT 10,
      frequency TEXT DEFAULT '',
      power_rating TEXT DEFAULT '',
      specs_notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS pm_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      frequency_type TEXT NOT NULL CHECK(frequency_type IN ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL', 'CUSTOM')),
      interval_days INTEGER NOT NULL,
      checklist TEXT DEFAULT '[]',
      last_done_date TEXT,
      next_due_date TEXT NOT NULL,
      assigned_to TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS maintenance_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      schedule_id INTEGER REFERENCES pm_schedules(id) ON DELETE SET NULL,
      work_order_no TEXT DEFAULT '',
      type TEXT NOT NULL CHECK(type IN ('PREVENTIVE', 'CORRECTIVE', 'CALIBRATION', 'INSPECTION', 'INSTALLATION')),
      title TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT,
      downtime_minutes INTEGER DEFAULT 0,
      symptoms TEXT DEFAULT '',
      root_cause TEXT DEFAULT '',
      actions_taken TEXT NOT NULL,
      measurements TEXT DEFAULT '',
      condition_before TEXT DEFAULT 'NORMAL',
      condition_after TEXT DEFAULT 'NORMAL',
      technician_name TEXT NOT NULL,
      supervisor_name TEXT DEFAULT '',
      cost REAL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS spare_parts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      part_code TEXT UNIQUE NOT NULL,
      part_number TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('COM', 'NAV', 'SUR', 'ATM', 'SUP', 'GENERAL')),
      brand TEXT DEFAULT '',
      compatible_equipment TEXT DEFAULT '',
      storage_location TEXT DEFAULT '',
      stock_qty INTEGER NOT NULL DEFAULT 0,
      min_stock INTEGER NOT NULL DEFAULT 2,
      unit TEXT NOT NULL DEFAULT 'Unit',
      unit_price REAL DEFAULT 0,
      expected_life_days INTEGER DEFAULT 0,
      reminder_before_days INTEGER DEFAULT 30,
      durability_notes TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS part_replacements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      maintenance_id INTEGER REFERENCES maintenance_logs(id) ON DELETE SET NULL,
      spare_part_id INTEGER REFERENCES spare_parts(id) ON DELETE SET NULL,
      replacement_date TEXT NOT NULL,
      part_name TEXT NOT NULL,
      part_brand TEXT DEFAULT '',
      part_number TEXT DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1,
      unit TEXT DEFAULT 'Unit',
      old_serial_number TEXT DEFAULT '',
      new_serial_number TEXT DEFAULT '',
      reason TEXT NOT NULL DEFAULT 'RUSAK' CHECK(reason IN ('RUSAK', 'UMUR_PAKAI', 'PREVENTIVE', 'UPGRADE', 'LAINNYA')),
      old_part_disposition TEXT DEFAULT 'DISIMPAN' CHECK(old_part_disposition IN ('SCRAP', 'KIRIM_REPAIR', 'KALIBRASI', 'DISIMPAN')),
      unit_cost REAL DEFAULT 0,
      expected_life_days INTEGER DEFAULT 0,
      reminder_before_days INTEGER DEFAULT 30,
      durability_notes TEXT DEFAULT '',
      next_service_due TEXT,
      is_active_installed INTEGER NOT NULL DEFAULT 1,
      technician_name TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      spare_part_id INTEGER NOT NULL REFERENCES spare_parts(id) ON DELETE CASCADE,
      movement_type TEXT NOT NULL CHECK(movement_type IN ('IN', 'OUT', 'ADJUST')),
      quantity INTEGER NOT NULL,
      reference_type TEXT DEFAULT 'MANUAL',
      reference_id INTEGER,
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      maintenance_id INTEGER REFERENCES maintenance_logs(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL CHECK(doc_type IN ('FOTO_ALAT', 'FOTO_KERUSAKAN', 'FOTO_PERBAIKAN', 'BERITA_ACARA', 'MANUAL', 'KALIBRASI', 'LAINNYA')),
      title TEXT NOT NULL,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS test_equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      tool_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'RF' CHECK(category IN ('RF', 'POWER', 'OPTICAL', 'AUDIO', 'GENERAL')),
      brand TEXT DEFAULT '',
      model TEXT DEFAULT '',
      serial_number TEXT DEFAULT '',
      location TEXT DEFAULT '',
      calibration_lab TEXT DEFAULT '',
      cert_number TEXT DEFAULT '',
      last_cal_date TEXT,
      next_cal_due TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'IN_CALIBRATION', 'OUT_OF_SERVICE')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS flight_calibrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      cal_type TEXT NOT NULL DEFAULT 'FLIGHT_CHECK' CHECK(cal_type IN ('FLIGHT_CHECK', 'GROUND_CHECK', 'COMMISSIONING_FC', 'SPECIAL_FC')),
      cal_date TEXT NOT NULL,
      next_due_date TEXT NOT NULL,
      interval_days INTEGER NOT NULL DEFAULT 180,
      aircraft_reg TEXT DEFAULT '',
      inspector_agency TEXT DEFAULT 'Balai Kalibrasi Fasilitas Penerbangan (BKFP)',
      report_number TEXT DEFAULT '',
      result TEXT NOT NULL DEFAULT 'UNRESTRICTED' CHECK(result IN ('UNRESTRICTED', 'RESTRICTED', 'UNUSABLE')),
      key_parameters TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS ncr_capa (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      equipment_id INTEGER REFERENCES equipment(id) ON DELETE SET NULL,
      ncr_no TEXT UNIQUE NOT NULL,
      source TEXT NOT NULL DEFAULT 'INTERNAL_AUDIT' CHECK(source IN ('INTERNAL_AUDIT', 'DJPU_AUDIT', 'OCCURRENCE', 'INSPECTION', 'SMS_HAZARD')),
      severity TEXT NOT NULL DEFAULT 'MINOR' CHECK(severity IN ('MAJOR', 'MINOR', 'OBSERVATION')),
      title TEXT NOT NULL,
      finding_description TEXT NOT NULL,
      regulatory_ref TEXT DEFAULT '',
      root_cause TEXT DEFAULT '',
      corrective_action TEXT DEFAULT '',
      preventive_action TEXT DEFAULT '',
      pic_name TEXT DEFAULT '',
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'IN_PROGRESS', 'VERIFICATION', 'CLOSED')),
      closed_by TEXT DEFAULT '',
      closed_at TEXT,
      verification_notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS shift_handovers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      shift_date TEXT NOT NULL,
      shift_name TEXT NOT NULL CHECK(shift_name IN ('PAGI', 'SIANG', 'MALAM')),
      outgoing_tech TEXT NOT NULL,
      incoming_tech TEXT DEFAULT '',
      equipment_checks_json TEXT DEFAULT '[]',
      facility_checks_json TEXT DEFAULT '{}',
      outstanding_issues TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'HANDED_OVER' CHECK(status IN ('DRAFT', 'HANDED_OVER', 'CONFIRMED')),
      confirmed_by TEXT DEFAULT '',
      confirmed_at TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS trouble_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      equipment_id INTEGER REFERENCES equipment(id) ON DELETE SET NULL,
      ticket_no TEXT UNIQUE NOT NULL,
      reported_by TEXT NOT NULL,
      reporter_unit TEXT DEFAULT 'ATC Tower / APP',
      priority TEXT NOT NULL DEFAULT 'HIGH' CHECK(priority IN ('CRITICAL', 'HIGH', 'NORMAL')),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      reported_at TEXT NOT NULL,
      responded_at TEXT,
      resolved_at TEXT,
      response_minutes INTEGER,
      resolution_minutes INTEGER,
      switchover_done INTEGER NOT NULL DEFAULT 0,
      linked_maintenance_id INTEGER REFERENCES maintenance_logs(id) ON DELETE SET NULL,
      assigned_to TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'RESPONDED', 'IN_REPAIR', 'RESOLVED', 'CLOSED')),
      resolution_notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS rma_repairs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      equipment_id INTEGER REFERENCES equipment(id) ON DELETE SET NULL,
      rma_no TEXT UNIQUE NOT NULL,
      part_name TEXT NOT NULL,
      part_number TEXT DEFAULT '',
      serial_number TEXT DEFAULT '',
      destination_type TEXT NOT NULL DEFAULT 'WORKSHOP_YIA' CHECK(destination_type IN ('WORKSHOP_YIA', 'VENDOR_OEM', 'LAB_KALIBRASI')),
      destination_name TEXT NOT NULL,
      shipment_no TEXT DEFAULT '',
      sent_date TEXT NOT NULL,
      estimated_return_date TEXT,
      returned_date TEXT,
      repair_cost REAL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'SENT' CHECK(status IN ('SENT', 'RECEIVED_AT_VENDOR', 'IN_REPAIR', 'RETURNED', 'COMPLETED_SERVICEABLE', 'BER_SCRAP')),
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS part_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transfer_no TEXT UNIQUE NOT NULL,
      from_branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      to_branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      spare_part_id INTEGER REFERENCES spare_parts(id) ON DELETE SET NULL,
      part_name TEXT NOT NULL,
      part_number TEXT DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1,
      unit TEXT DEFAULT 'Unit',
      transfer_type TEXT NOT NULL DEFAULT 'PINJAM_PAKAI' CHECK(transfer_type IN ('PINJAM_PAKAI', 'MUTASI_PERMANEN')),
      urgency TEXT NOT NULL DEFAULT 'NORMAL' CHECK(urgency IN ('EMERGENCY', 'NORMAL')),
      shipment_no TEXT DEFAULT '',
      requested_by TEXT NOT NULL,
      approved_by TEXT DEFAULT '',
      received_by TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK(status IN ('REQUESTED', 'APPROVED_SHIPPED', 'RECEIVED', 'RETURNED', 'REJECTED')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS hour_meter_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      recorded_at TEXT NOT NULL,
      running_hours REAL NOT NULL,
      hours_delta REAL DEFAULT 0,
      fuel_level_pct INTEGER,
      fuel_added_liters REAL DEFAULT 0,
      recorded_by TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS config_changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      change_date TEXT NOT NULL,
      change_type TEXT NOT NULL DEFAULT 'FIRMWARE' CHECK(change_type IN ('FIRMWARE', 'SOFTWARE', 'PARAMETER', 'HARDWARE_MOD')),
      version_before TEXT DEFAULT '',
      version_after TEXT NOT NULL,
      change_reason TEXT NOT NULL,
      rollback_plan TEXT DEFAULT '',
      performed_by TEXT NOT NULL,
      approved_by TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      branch_code TEXT DEFAULT '',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      username TEXT DEFAULT '',
      user_full_name TEXT DEFAULT '',
      user_role TEXT DEFAULT '',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      entity_code TEXT DEFAULT '',
      summary TEXT NOT NULL,
      before_json TEXT DEFAULT '',
      after_json TEXT DEFAULT '',
      ip_address TEXT DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_equipment_category ON equipment(category);
    CREATE INDEX IF NOT EXISTS idx_equipment_status ON equipment(status);
    CREATE INDEX IF NOT EXISTS idx_maint_equipment ON maintenance_logs(equipment_id);
    CREATE INDEX IF NOT EXISTS idx_maint_start_date ON maintenance_logs(start_date);
    CREATE INDEX IF NOT EXISTS idx_part_rep_equipment ON part_replacements(equipment_id);
    CREATE INDEX IF NOT EXISTS idx_part_rep_date ON part_replacements(replacement_date);
    CREATE INDEX IF NOT EXISTS idx_pm_due ON pm_schedules(next_due_date);
  `);

  runMigrations();
  seedInitialData();
  ensureDurabilityAndAllEquipmentPm();
  ensureMultiTenantBranchesAndData();
  ensureAmoPhase1Defaults();
  ensureAmoPhase2Defaults();
  ensureAmoPhase3Defaults();
  ensureAirNavOpsDefaults();
  ensureCentralWarehouse();
}

function addColumnIfMissing(table, colDef) {
  const colName = colDef.trim().split(/\s+/)[0];
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === colName)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${colDef}`);
  }
}

function migrateUsersTableForMultiTenant() {
  const tbl = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (!tbl || !tbl.sql) return;
  const needsRoleMigration = !tbl.sql.includes('hq_admin');
  const cols = db.prepare('PRAGMA table_info(users)').all();
  const hasBranchId = cols.some((c) => c.name === 'branch_id');

  if (!needsRoleMigration && hasBranchId) return;

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN;');
  try {
    db.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        full_name TEXT NOT NULL,
        nip TEXT DEFAULT '',
        role TEXT NOT NULL CHECK(role IN ('hq_admin', 'hq_viewer', 'branch_admin', 'branch_lead', 'technician', 'viewer')),
        branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
        unit TEXT DEFAULT 'Teknik CNS-ATM',
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );
    `);

    const branchExpr = hasBranchId ? 'branch_id' : 'NULL';
    db.exec(`
      INSERT INTO users_new (id, username, full_name, nip, role, branch_id, unit, password_hash, is_active, created_at)
      SELECT
        id, username, full_name, nip,
        CASE WHEN role = 'admin' THEN 'hq_admin' ELSE role END,
        ${branchExpr},
        unit, password_hash, is_active, created_at
      FROM users;
    `);
    db.exec('DROP TABLE users;');
    db.exec('ALTER TABLE users_new RENAME TO users;');
    db.exec('COMMIT;');
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch {}
    db.exec('PRAGMA foreign_keys = ON;');
    throw err;
  }
  db.exec('PRAGMA foreign_keys = ON;');
}

function runMigrations() {
  migrateUsersTableForMultiTenant();

  addColumnIfMissing('branches', 'is_central_warehouse INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing('equipment', 'branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL');
  addColumnIfMissing('spare_parts', 'branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL');

  addColumnIfMissing('spare_parts', 'expected_life_days INTEGER DEFAULT 0');
  addColumnIfMissing('spare_parts', 'reminder_before_days INTEGER DEFAULT 30');
  addColumnIfMissing('spare_parts', "durability_notes TEXT DEFAULT ''");

  addColumnIfMissing('part_replacements', "part_brand TEXT DEFAULT ''");
  addColumnIfMissing('part_replacements', 'expected_life_days INTEGER DEFAULT 0');
  addColumnIfMissing('part_replacements', 'reminder_before_days INTEGER DEFAULT 30');
  addColumnIfMissing('part_replacements', "durability_notes TEXT DEFAULT ''");
  addColumnIfMissing('part_replacements', 'next_service_due TEXT');
  addColumnIfMissing('part_replacements', 'is_active_installed INTEGER NOT NULL DEFAULT 1');

  // AMO Phase 1 — ATSEP Personnel Licensing (CASR Part 69)
  addColumnIfMissing('users', "atsep_license_no TEXT DEFAULT ''");
  addColumnIfMissing('users', "atsep_ratings TEXT DEFAULT ''");
  addColumnIfMissing('users', "atsep_valid_until TEXT DEFAULT ''");
  addColumnIfMissing('users', 'inspector_auth INTEGER NOT NULL DEFAULT 0');

  // AMO Phase 1 — Work Order Release to Service (RTS) & Immutable Lock
  addColumnIfMissing('maintenance_logs', "amo_status TEXT NOT NULL DEFAULT 'PENDING_INSPECTION'");
  addColumnIfMissing('maintenance_logs', "rts_cert_no TEXT DEFAULT ''");
  addColumnIfMissing('maintenance_logs', 'technician_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
  addColumnIfMissing('maintenance_logs', "technician_license_no TEXT DEFAULT ''");
  addColumnIfMissing('maintenance_logs', 'inspector_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
  addColumnIfMissing('maintenance_logs', "inspector_name TEXT DEFAULT ''");
  addColumnIfMissing('maintenance_logs', "inspector_license_no TEXT DEFAULT ''");
  addColumnIfMissing('maintenance_logs', 'inspected_at TEXT');
  addColumnIfMissing('maintenance_logs', "inspection_notes TEXT DEFAULT ''");
  addColumnIfMissing('maintenance_logs', 'is_locked INTEGER NOT NULL DEFAULT 0');

  // AMO Phase 2 — Task Card (As-Found/As-Left), SOP Doc Reference & Test Equipment Traceability
  addColumnIfMissing('maintenance_logs', "doc_reference TEXT DEFAULT ''");
  addColumnIfMissing('maintenance_logs', "tools_used_json TEXT DEFAULT '[]'");
  addColumnIfMissing('maintenance_logs', "task_measurements_json TEXT DEFAULT '[]'");

  // AMO Phase 3 — NOTAM reference on maintenance outages
  addColumnIfMissing('maintenance_logs', "notam_number TEXT DEFAULT ''");

  // AirNav Operations Suite — Redundancy (Main/Standby Channel A/B), Firmware & Hour Meter on equipment
  addColumnIfMissing('equipment', "redundancy_mode TEXT NOT NULL DEFAULT 'DUAL_ACTIVE_STANDBY'");
  addColumnIfMissing('equipment', "channel_a_status TEXT NOT NULL DEFAULT 'NORMAL'");
  addColumnIfMissing('equipment', "channel_b_status TEXT NOT NULL DEFAULT 'STANDBY'");
  addColumnIfMissing('equipment', "active_channel TEXT NOT NULL DEFAULT 'A'");
  addColumnIfMissing('equipment', "firmware_version TEXT DEFAULT ''");
  addColumnIfMissing('equipment', 'current_running_hours REAL DEFAULT 0');
  addColumnIfMissing('equipment', 'service_interval_hours REAL DEFAULT 0');
  addColumnIfMissing('equipment', 'next_service_hours REAL DEFAULT 0');

  // AMO Phase 2 — Spare Part Tagging (Serviceable/Quarantine/Unserviceable), Batch/CoC & Shelf-Life
  addColumnIfMissing('spare_parts', "amo_condition TEXT NOT NULL DEFAULT 'SERVICEABLE'");
  addColumnIfMissing('spare_parts', "batch_lot_no TEXT DEFAULT ''");
  addColumnIfMissing('spare_parts', "coc_number TEXT DEFAULT ''");
  addColumnIfMissing('spare_parts', "shelf_life_until TEXT DEFAULT ''");
  addColumnIfMissing('spare_parts', "incoming_inspected_by TEXT DEFAULT ''");
  addColumnIfMissing('spare_parts', 'incoming_inspected_at TEXT');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_part_rep_due ON part_replacements(next_service_due);
    CREATE INDEX IF NOT EXISTS idx_part_rep_maint ON part_replacements(maintenance_id);
    CREATE INDEX IF NOT EXISTS idx_part_rep_active_due ON part_replacements(is_active_installed, expected_life_days, next_service_due);
    CREATE INDEX IF NOT EXISTS idx_eq_cat_status_code ON equipment(category, status, code);
    CREATE INDEX IF NOT EXISTS idx_eq_branch_cat_status ON equipment(branch_id, category, status, code);
    CREATE INDEX IF NOT EXISTS idx_eq_location ON equipment(location);
    CREATE INDEX IF NOT EXISTS idx_eq_sn ON equipment(serial_number);
    CREATE INDEX IF NOT EXISTS idx_maint_eq_date ON maintenance_logs(equipment_id, start_date DESC);
    CREATE INDEX IF NOT EXISTS idx_maint_type_date ON maintenance_logs(type, start_date DESC);
    CREATE INDEX IF NOT EXISTS idx_maint_amo_status ON maintenance_logs(amo_status, start_date DESC);
    CREATE INDEX IF NOT EXISTS idx_pm_eq_active_due ON pm_schedules(equipment_id, is_active, next_due_date);
    CREATE INDEX IF NOT EXISTS idx_sp_cat_stock ON spare_parts(category, stock_qty, min_stock);
    CREATE INDEX IF NOT EXISTS idx_sp_branch_cat ON spare_parts(branch_id, category, stock_qty);
    CREATE INDEX IF NOT EXISTS idx_sp_amo_cond ON spare_parts(amo_condition, shelf_life_until);
    CREATE INDEX IF NOT EXISTS idx_tools_branch_due ON test_equipment(branch_id, status, next_cal_due);
    CREATE INDEX IF NOT EXISTS idx_fc_branch_due ON flight_calibrations(branch_id, next_due_date);
    CREATE INDEX IF NOT EXISTS idx_fc_eq ON flight_calibrations(equipment_id, cal_date DESC);
    CREATE INDEX IF NOT EXISTS idx_ncr_branch_status ON ncr_capa(branch_id, status, severity);
    CREATE INDEX IF NOT EXISTS idx_shift_branch_date ON shift_handovers(branch_id, shift_date DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_ticket_branch_status ON trouble_tickets(branch_id, status, priority);
    CREATE INDEX IF NOT EXISTS idx_rma_branch_status ON rma_repairs(branch_id, status);
    CREATE INDEX IF NOT EXISTS idx_transfer_branches ON part_transfers(from_branch_id, to_branch_id, status);
    CREATE INDEX IF NOT EXISTS idx_hm_eq_date ON hour_meter_logs(equipment_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_cfg_eq_date ON config_changes(equipment_id, change_date DESC);
    CREATE INDEX IF NOT EXISTS idx_users_branch ON users(branch_id);
    CREATE INDEX IF NOT EXISTS idx_users_atsep_valid ON users(atsep_valid_until);
    CREATE INDEX IF NOT EXISTS idx_att_eq ON attachments(equipment_id);
    CREATE INDEX IF NOT EXISTS idx_att_maint ON attachments(maintenance_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_branch_created ON audit_logs(branch_id, created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
  `);
}

function ensureDurabilityAndAllEquipmentPm() {
  const today = new Date();
  const fmt = (daysOffset) => addDays(today, daysOffset);

  // 1. Ensure every seeded equipment has at least one PM schedule
  const vccs = db.prepare("SELECT id FROM equipment WHERE code = 'COM-VCCS-001'").get();
  if (vccs) {
    const cnt = db.prepare('SELECT COUNT(*) c FROM pm_schedules WHERE equipment_id = ?').get(vccs.id).c;
    if (cnt === 0) {
      db.prepare(`
        INSERT INTO pm_schedules (equipment_id, title, frequency_type, interval_days, checklist, last_done_date, next_due_date, assigned_to, is_active, notes)
        VALUES (?, ?, 'MONTHLY', 30, ?, ?, ?, 'Andi Pratama, A.Md.T.', 1, ?)
      `).run(
        vccs.id,
        'Pemeliharaan Bulanan VCCS Switch A/B & Working Positions',
        JSON.stringify([
          'Uji Failover Switch Central A ke B',
          'Cek Redundant Power Supply 48V DC',
          'Verifikasi Sinkronisasi Waktu NTP & Voice Recorder',
          'Bersihkan Filter Rak & Cek Suhu Kabinet VCCS',
        ]),
        fmt(-20),
        fmt(10),
        'Lakukan pengujian failover pada jam trafik rendah.'
      );
    }
  }

  const adsb = db.prepare("SELECT id FROM equipment WHERE code = 'SUR-ADSB-001'").get();
  if (adsb) {
    const cnt = db.prepare('SELECT COUNT(*) c FROM pm_schedules WHERE equipment_id = ?').get(adsb.id).c;
    if (cnt === 0) {
      db.prepare(`
        INSERT INTO pm_schedules (equipment_id, title, frequency_type, interval_days, checklist, last_done_date, next_due_date, assigned_to, is_active, notes)
        VALUES (?, ?, 'MONTHLY', 30, ?, ?, ?, 'Andi Pratama, A.Md.T.', 1, ?)
      `).run(
        adsb.id,
        'Pemeliharaan Bulanan ADS-B Ground Station & Antena 1090MHz',
        JSON.stringify([
          'Verifikasi GPS Lock & Sinkronisasi 1PPS',
          'Cek Sensitivitas Receiver Dual Channel A/B',
          'Periksa Konektor N-Type & Sealant Anti Air Antena',
          'Verifikasi Kontinuitas ASTERIX Cat-021 ke ATM',
        ]),
        fmt(-24),
        fmt(6),
        'Cek fisik antena di rooftop terutama saat musim hujan.'
      );
    }
  }

  // 2. Populate durability benchmarks on seeded spare parts if not yet set
  const durabilityMap = [
    ['SP-COM-001', 1825, 60, 'Modul PA Rohde & Schwarz rata-rata usia pakai 5 tahun pada operasi 24/7; lakukan uji thermal & TX power rutin.'],
    ['SP-COM-002', 365, 30, 'Cooling Fan Rohde & Schwarz rata-rata usia pakai 1 tahun pada operasi 24/7. Lakukan pengecekan & penggantian preventif 30 hari sebelum genap 1 tahun agar tidak terjadi Fan Fault.'],
    ['SP-NAV-001', 1460, 60, 'MSG Board Leonardo/Selex rata-rata usia pakai 4 tahun; pantau kestabilan modulasi 30Hz menjelang tahun ke-4.'],
    ['SP-SUR-001', 1095, 45, 'Seal & Bearing Kit Thales rata-rata usia pakai 3 tahun pada putaran 12 RPM kontinu; jadwalkan overhaul sebelum timbul getaran.'],
    ['SP-ATM-001', 1095, 45, 'HDD SAS Enterprise HPE rata-rata usia pakai 3 tahun operasi server 24/7; siapkan penggantian preventif sebelum muncul bad sector.'],
    ['SP-SUP-001', 1095, 60, 'Baterai VRLA Yuasa/Panasonic rata-rata usia pakai 3 tahun; lakukan uji impedansi & beban 2 bulan sebelum usia 3 tahun.'],
    ['SP-SUP-002', 180, 21, 'Filter Oli & Solar Perkins rata-rata usia pakai 6 bulan (atau 250 jam operasi); ganti preventif sebelum filter jenuh.'],
  ];

  const updSp = db.prepare(`
    UPDATE spare_parts
    SET expected_life_days = ?, reminder_before_days = ?, durability_notes = ?
    WHERE part_code = ? AND (expected_life_days IS NULL OR expected_life_days = 0)
  `);
  for (const [code, days, rem, note] of durabilityMap) {
    updSp.run(days, rem, note, code);
  }

  // 3. Backfill durability on existing part_replacements that don't have it yet
  const repsWithoutLife = db.prepare(`
    SELECT r.id, r.replacement_date, r.spare_part_id, sp.brand, sp.expected_life_days, sp.reminder_before_days, sp.durability_notes
    FROM part_replacements r
    LEFT JOIN spare_parts sp ON sp.id = r.spare_part_id
    WHERE (r.expected_life_days IS NULL OR r.expected_life_days = 0) AND sp.expected_life_days > 0
  `).all();

  const updRep = db.prepare(`
    UPDATE part_replacements
    SET part_brand = CASE WHEN part_brand = '' THEN ? ELSE part_brand END,
        expected_life_days = ?,
        reminder_before_days = ?,
        durability_notes = ?,
        next_service_due = ?
    WHERE id = ?
  `);
  for (const r of repsWithoutLife) {
    const due = addDays(new Date(r.replacement_date + 'T00:00:00'), r.expected_life_days);
    updRep.run(r.brand || '', r.expected_life_days, r.reminder_before_days || 30, r.durability_notes || '', due, r.id);
  }

  // 4. Add 2 realistic near-due durability examples (installed ~11 months ago with 1-year life!) if not present
  const existingNearDue = db.prepare("SELECT COUNT(*) c FROM part_replacements WHERE new_serial_number = 'FAN-VCCS-2025-1102'").get().c;
  if (existingNearDue === 0 && vccs) {
    const tech = db.prepare("SELECT id FROM users WHERE username = 'teknisi'").get();
    const installed11MoAgo = fmt(-345); // 20 days left before 1-year (365 days) limit!
    const dueIn20Days = addDays(new Date(installed11MoAgo + 'T00:00:00'), 365);
    db.prepare(`
      INSERT INTO part_replacements (
        equipment_id, spare_part_id, replacement_date, part_name, part_brand, part_number,
        quantity, unit, old_serial_number, new_serial_number, reason, old_part_disposition,
        unit_cost, expected_life_days, reminder_before_days, durability_notes, next_service_due,
        is_active_installed, technician_name, notes, created_by
      ) VALUES (?, NULL, ?, ?, ?, ?, 2, 'Pcs', ?, ?, 'PREVENTIVE', 'SCRAP', 1850000, 365, 30, ?, ?, 1, 'Andi Pratama, A.Md.T.', ?, ?)
    `).run(
      vccs.id,
      installed11MoAgo,
      'Cooling Fan Tray Rak VCCS 48V DC',
      'EBM-Papst',
      'EBM-4114NH3',
      'FAN-VCCS-2024-0821',
      'FAN-VCCS-2025-1102',
      'Kipas EBM-Papst 48V pada rak VCCS rata-rata usia pakai 1 tahun (operasi 24/7). Jadwalkan pemeliharaan/penggantian preventif 30 hari sebelum genap 1 tahun agar tidak rusak mendadak.',
      dueIn20Days,
      'Dipasang saat PM tahunan; aktif dipantau reminder 1 tahun.',
      tech ? tech.id : null
    );
  }

  const existingNearDue2 = db.prepare("SELECT COUNT(*) c FROM part_replacements WHERE new_serial_number = 'SURGE-ADSB-2025-04'").get().c;
  if (existingNearDue2 === 0 && adsb) {
    const tech = db.prepare("SELECT id FROM users WHERE username = 'teknisi'").get();
    const installed355Ago = fmt(-355); // 10 days left before 1-year limit!
    const dueIn10Days = addDays(new Date(installed355Ago + 'T00:00:00'), 365);
    db.prepare(`
      INSERT INTO part_replacements (
        equipment_id, spare_part_id, replacement_date, part_name, part_brand, part_number,
        quantity, unit, old_serial_number, new_serial_number, reason, old_part_disposition,
        unit_cost, expected_life_days, reminder_before_days, durability_notes, next_service_due,
        is_active_installed, technician_name, notes, created_by
      ) VALUES (?, NULL, ?, ?, ?, ?, 1, 'Unit', ?, ?, 'PREVENTIVE', 'DISIMPAN', 2750000, 365, 30, ?, ?, 1, 'Andi Pratama, A.Md.T.', ?, ?)
    `).run(
      adsb.id,
      installed355Ago,
      'RF Surge Arrester 1090 MHz N-Type',
      'Huber+Suhner',
      'HS-3402.17.0044',
      'SURGE-ADSB-2024-01',
      'SURGE-ADSB-2025-04',
      'Surge Arrester Huber+Suhner area outdoor rata-rata usia pakai optimal 1 tahun (paparan petir & cuaca). Cek insulasi & ganti preventif sebelum 1 tahun.',
      dueIn10Days,
      'Dipasang pada jalur feeder antena utama rooftop.',
      tech ? tech.id : null
    );
  }
}

function addDays(baseDate, offsetDays) {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function seedInitialData() {
  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (userCount > 0) return;

  db.exec('BEGIN');
  try {
    seedInitialDataBody();
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

function seedInitialDataBody() {

  // Settings
  const insertSetting = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
  insertSetting.run('org_name', 'Perum LPPNPI (AirNav Indonesia)');
  insertSetting.run('branch_name', 'Kantor Cabang Utama — Divisi Teknik CNS-ATM');
  insertSetting.run('branch_code', 'WIII / CGK');

  // Users
  const insertUser = db.prepare(`
    INSERT INTO users (username, full_name, nip, role, unit, password_hash)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const adminId = insertUser.run('admin', 'Budi Santoso, S.T.', 'AN-19880412-001', 'hq_admin', 'Direktorat Teknik Kantor Pusat', hashPassword('admin123')).lastInsertRowid;
  const tech1Id = insertUser.run('teknisi', 'Andi Pratama, A.Md.T.', 'AN-19940720-042', 'technician', 'Teknisi CNS-ATM Senior', hashPassword('teknisi123')).lastInsertRowid;
  insertUser.run('viewer', 'Ir. Hendra Wijaya', 'AN-19820115-009', 'viewer', 'Supervisor Operasi & Kesiapan', hashPassword('viewer123'));

  // Equipment seed covering all 5 AirNav categories
  const insertEq = db.prepare(`
    INSERT INTO equipment (
      code, name, category, sub_category, brand, model, serial_number, asset_number,
      location, unit_branch, status, purchase_date, purchase_price, vendor, po_number,
      warranty_until, install_date, commissioning_date, ba_install_number, expected_life_years,
      frequency, power_rating, specs_notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const eq1 = insertEq.run(
    'COM-VHF-001', 'VHF Transceiver TWR Main 118.1 MHz', 'COM', 'VHF Air-Ground TX/RX',
    'Rohde & Schwarz', 'Series 4200 (XU4200)', 'RS-4200-883412', 'BMN-2021-COM-0101',
    'Gedung TX/RX Utama - Rak COM-01', 'Cabang Utama', 'NORMAL',
    '2021-03-15', 385000000, 'PT. Elektronika Aviasi Nusantara', 'PO/AN/2021/0314',
    '2024-03-15', '2021-06-10', '2021-06-22', 'BA-SAT/COM/2021/018', 12,
    '118.100 MHz (AM 8.33/25 kHz)', '50 Watt RF / 220V AC + 28V DC',
    'Main Tower frequency transceiver dengan proteksi VoIP ED-137 & redundant DC supply.', adminId
  ).lastInsertRowid;

  const eq2 = insertEq.run(
    'COM-VCCS-001', 'Voice Communication Control System (VCCS)', 'COM', 'VCCS',
    'Frequentis', 'VCS 3020X Rel. 8', 'FRQ-3020X-55102', 'BMN-2022-COM-0205',
    'Ruang Server Tower Lt. 3 - Rak VCCS-A', 'Cabang Utama', 'NORMAL',
    '2022-01-20', 4250000000, 'PT. Frequentis Indonesia', 'PO/AN/2022/0045',
    '2025-01-20', '2022-05-12', '2022-06-05', 'BA-SAT/COM/2022/009', 15,
    'VoIP ED-137 / Analog / E1', 'Dual Redundant 48V DC',
    '24 Working Positions (TWR & APP), Dual Central Switch A/B.', adminId
  ).lastInsertRowid;

  const eq3 = insertEq.run(
    'NAV-DVOR-001', 'DVOR / DME Station Main', 'NAV', 'DVOR + HP-DME',
    'Leonardo / Selex', 'DVOR 1150A / DME 1118A', 'SLX-1150A-20981', 'BMN-2020-NAV-0012',
    'Site Navigasi Utara (Counterpoise Shelter)', 'Cabang Utama', 'DEGRADED',
    '2020-07-10', 6800000000, 'PT. Naviga Sistem Indonesia', 'PO/AN/2020/0711',
    '2023-07-10', '2020-11-04', '2020-12-18', 'BA-FLIGHTCHECK/NAV/2020/041', 15,
    '113.600 MHz / Ch 83X', '100W Carrier / 1000W DME Peak',
    'TX-1 beroperasi normal, TX-2 standby dalam pemantauan kestabilan modulasi 30Hz.', adminId
  ).lastInsertRowid;

  const eq4 = insertEq.run(
    'NAV-ILS-001', 'ILS Localizer & Glide Path RWY 07R', 'NAV', 'ILS Cat I',
    'Indra Navia', 'Normarc 7000B', 'IND-NM7000-77412', 'BMN-2023-NAV-0088',
    'Runway 07R Localizer Shelter & GP Shelter', 'Cabang Utama', 'NORMAL',
    '2023-02-14', 5950000000, 'PT. Indra Aviasi Solusi', 'PO/AN/2023/0112',
    '2026-02-14', '2023-06-19', '2023-07-28', 'BA-COMM/NAV/2023/022', 15,
    'LOC 109.900 MHz / GP 333.800 MHz', '25W Dual Transmitter',
    'Dual transmitter + dual monitor configuration, kalibrasi terakhir lulus Cat-I.', adminId
  ).lastInsertRowid;

  const eq5 = insertEq.run(
    'SUR-MSSR-001', 'Monopulse Secondary Surveillance Radar (MSSR)', 'SUR', 'MSSR Mode-S',
    'Thales', 'RSM970S Mode-S', 'THL-RSM970-33091', 'BMN-2019-SUR-0004',
    'Radar Head Tower Barat', 'Cabang Utama', 'MAINTENANCE',
    '2019-05-08', 12500000000, 'PT. Thales Indonesia', 'PO/AN/2019/0490',
    '2022-05-08', '2019-10-15', '2019-12-02', 'BA-SAT/SUR/2019/014', 15,
    '1030 MHz TX / 1090 MHz RX', '1.5 kW Solid State',
    'Sedang dalam inspeksi rotary joint & motor drive antenna Channel B.', adminId
  ).lastInsertRowid;

  const eq6 = insertEq.run(
    'SUR-ADSB-001', 'ADS-B Ground Station Dual Redundant', 'SUR', 'ADS-B 1090ES',
    'Indra', 'GSA-1090 Dual', 'IND-ADSB-90451', 'BMN-2024-SUR-0031',
    'Shelter Radar & Rooftop Gedung Operasi', 'Cabang Utama', 'NORMAL',
    '2024-01-18', 1850000000, 'PT. Indra Aviasi Solusi', 'PO/AN/2024/0023',
    '2027-01-18', '2024-04-08', '2024-05-03', 'BA-SAT/SUR/2024/007', 12,
    '1090 MHz Extended Squitter', '48V DC / 150 Watt',
    'Output ASTERIX Cat-021 terhubung langsung ke ATM System.', adminId
  ).lastInsertRowid;

  const eq7 = insertEq.run(
    'ATM-AMHS-001', 'AMHS / AFTN Message Handling Server Cluster', 'ATM', 'AMHS / AFTN',
    'IDS AirNav / HPE', 'CRONOS AMHS + DL380 Gen10', 'HPE-CZ214408K1', 'BMN-2023-ATM-0019',
    'Data Center Gedung Operasi - Rak DC-04', 'Cabang Utama', 'NORMAL',
    '2023-04-05', 2400000000, 'PT. Sistem Data Penerbangan', 'PO/AN/2023/0309',
    '2026-04-05', '2023-07-11', '2023-08-01', 'BA-SAT/ATM/2023/011', 8,
    'TCP/IP Redundant Fiber', 'Dual PSU 800W',
    'Cluster Node A & Node B active-standby, backup harian otomatis ke NAS.', adminId
  ).lastInsertRowid;

  const eq8 = insertEq.run(
    'SUP-UPS-001', 'UPS 40 kVA Online Double Conversion (CNS Main)', 'SUP', 'UPS 3-Phase',
    'Socomec', 'Masterys GP4 40kVA', 'SOC-GP4-40-66128', 'BMN-2021-SUP-0055',
    'Ruang Power House Lt. 1', 'Cabang Utama', 'NORMAL',
    '2021-08-12', 495000000, 'PT. Daya Utama Mandiri', 'PO/AN/2021/0819',
    '2024-08-12', '2021-10-02', '2021-10-15', 'BA-COMM/SUP/2021/033', 10,
    '50 Hz / 3-Phase 380V', '40 kVA / 36 kW (40x 12V 100Ah)',
    'Back-up beban kritis COM & ATM, bank baterai 40 unit VRLA 100Ah.', adminId
  ).lastInsertRowid;

  const eq9 = insertEq.run(
    'SUP-GEN-001', 'Genset Standby 250 kVA AMF/ATS', 'SUP', 'Generator Set',
    'Perkins / Stamford', '1506A-E88TAG3', 'PRK-250-910234', 'BMN-2020-SUP-0011',
    'Gedung Power House - Ruang Genset', 'Cabang Utama', 'NORMAL',
    '2020-02-20', 820000000, 'PT. Energi Prima Nusantara', 'PO/AN/2020/0198',
    '2023-02-20', '2020-05-14', '2020-06-01', 'BA-COMM/SUP/2020/017', 15,
    '50 Hz / 1500 RPM', '250 kVA Prime / 275 kVA Standby',
    'Auto start < 10 detik saat PLN padam, tangki solar harian 1000L.', adminId
  ).lastInsertRowid;

  // Spare parts inventory
  const insertPart = db.prepare(`
    INSERT INTO spare_parts (
      part_code, part_number, name, category, brand, compatible_equipment,
      storage_location, stock_qty, min_stock, unit, unit_price, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const sp1 = insertPart.run(
    'SP-COM-001', 'RS-6144.8000.02', 'RF Power Amplifier Module 50W VHF', 'COM',
    'Rohde & Schwarz', 'Series 4200 (XU4200 / XT4200)', 'Gudang CNS - Rak A1',
    2, 2, 'Modul', 48500000, 'Modul PA siap pakai, simpan pada kantong ESD.'
  ).lastInsertRowid;

  const sp2 = insertPart.run(
    'SP-COM-002', 'RS-6144.7100.00', 'Cooling Fan Assembly Series 4200', 'COM',
    'Rohde & Schwarz', 'Series 4200 All Variants', 'Gudang CNS - Rak A2',
    5, 3, 'Pcs', 2400000, 'Kipas pendingin rear panel.'
  ).lastInsertRowid;

  const sp3 = insertPart.run(
    'SP-NAV-001', 'SLX-MSG-30HZ-04', 'Modulation Signal Generator Board (MSG)', 'NAV',
    'Leonardo / Selex', 'DVOR 1150A', 'Gudang CNS - Rak B1',
    1, 2, 'Modul', 62000000, 'Stok kritis — ajukan pengadaan tambahan.'
  ).lastInsertRowid;

  const sp4 = insertPart.run(
    'SP-SUR-001', 'THL-RJ-970S-01', 'Rotary Joint Bearing & Seal Kit', 'SUR',
    'Thales', 'RSM970S Antenna Pedestal', 'Gudang Radar - Rak C1',
    1, 2, 'Set', 34000000, 'Untuk overhaul pedestal MSSR.'
  ).lastInsertRowid;

  const sp5 = insertPart.run(
    'SP-ATM-001', 'HPE-872479-B21', 'SAS Enterprise HDD 1.2TB 10K 2.5" Hot-Plug', 'ATM',
    'HPE', 'ProLiant DL380 Gen10 (AMHS/AFTN)', 'Gudang DC - Rak D2',
    4, 2, 'Unit', 5800000, 'Spare RAID-10 cluster server.'
  ).lastInsertRowid;

  const sp6 = insertPart.run(
    'SP-SUP-001', 'VRLA-12V-100AH', 'Baterai VRLA Deep Cycle 12V 100Ah', 'SUP',
    'Yuasa / Panasonic', 'UPS Socomec 40kVA', 'Gudang Power - Rak E1',
    6, 8, 'Unit', 3150000, 'Stok di bawah batas minimum untuk penggantian bank.'
  ).lastInsertRowid;

  const sp7 = insertPart.run(
    'SP-SUP-002', 'PRK-2654407', 'Oil Filter & Fuel Filter Kit Perkins 1506A', 'SUP',
    'Perkins', 'Genset 250 kVA', 'Gudang Power - Rak E2',
    4, 2, 'Set', 1950000, 'Filter perawatan berkala 250 jam operasi.'
  ).lastInsertRowid;

  // Today reference for realistic recent dates
  const today = new Date();
  const fmt = (daysOffset) => addDays(today, daysOffset);

  // PM Schedules (some overdue, some due soon, some healthy)
  const insertPm = db.prepare(`
    INSERT INTO pm_schedules (
      equipment_id, title, frequency_type, interval_days, checklist,
      last_done_date, next_due_date, assigned_to, is_active, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  const pm1 = insertPm.run(
    eq1, 'Pemeliharaan Bulanan VHF TX/RX 118.1 MHz', 'MONTHLY', 30,
    JSON.stringify(['Ukur TX Output Power (target 50W ±1dB)', 'Ukur VSWR Antena (< 1.5)', 'Cek Kedalaman Modulasi AM (85%)', 'Bersihkan Filter Udara & Cek Kipas', 'Cek Tegangan Backup DC 28V']),
    fmt(-26), fmt(4), 'Andi Pratama, A.Md.T.', 'Lakukan pada jam trafik rendah dengan koordinasi ATC.'
  ).lastInsertRowid;

  const pm2 = insertPm.run(
    eq3, 'Ground Check & Pengukuran Parameter DVOR/DME', 'MONTHLY', 30,
    JSON.stringify(['Ukur Bearing Accuracy 8 Radial', 'Cek Modulasi 30Hz AM & FM (30% ±2%)', 'Cek Ident Morse Code & Level', 'Cek Suhu Shelter & AC Presisi', 'Ukur TX Power Carrier & Sideband']),
    fmt(-34), fmt(-4), 'Andi Pratama, A.Md.T.', 'TERLAMBAT — segera jadwalkan ground check bersama supervisor.'
  ).lastInsertRowid;

  insertPm.run(
    eq4, 'Inspeksi Mingguan Shelter & Parameter Monitor ILS', 'WEEKLY', 7,
    JSON.stringify(['Catat DDM & SDM Course/Clearance Monitor', 'Cek Indikator Normal di Remote Status Unit', 'Periksa Kondisi Antena Array & Area Kritis', 'Cek Kondisi Baterai Backup Shelter']),
    fmt(-5), fmt(2), 'Andi Pratama, A.Md.T.', 'Koordinasi dengan Unit AMC sebelum masuk area runway.'
  );

  insertPm.run(
    eq5, 'Pemeliharaan Triwulanan Pedestal & TX MSSR', 'QUARTERLY', 90,
    JSON.stringify(['Inspeksi Level Oli Gearbox & Rotary Joint', 'Ukur Peak TX Power 1030 MHz', 'Cek Sensitivitas Receiver 1090 MHz', 'Bersihkan Slip Ring & Filter Kabinet']),
    fmt(-92), fmt(-2), 'Budi Santoso, S.T.', 'Sedang berjalan pada tiket pemeliharaan aktif.'
  );

  insertPm.run(
    eq7, 'Audit Harian Kesehatan Cluster & Backup AMHS', 'WEEKLY', 7,
    JSON.stringify(['Cek Status RAID & Smart Health Disk', 'Verifikasi Sinkronisasi Node A/B', 'Verifikasi Log Queue Message & Backup NAS', 'Cek Suhu Rak Server Data Center']),
    fmt(-2), fmt(5), 'Andi Pratama, A.Md.T.', 'Pastikan tidak ada queue pesan AFTN/AMHS tertahan.'
  );

  insertPm.run(
    eq8, 'Inspeksi Bulanan UPS 40kVA & Uji Tegangan Baterai', 'MONTHLY', 30,
    JSON.stringify(['Ukur Tegangan & Impedansi tiap blok baterai', 'Cek Beban per Phase (R/S/T)', 'Cek Log Alarm Event UPS', 'Bersihkan Debu Ventilasi & Cek Suhu Ruang']),
    fmt(-14), fmt(16), 'Andi Pratama, A.Md.T.', 'Ganti baterai jika tegangan float < 13.0V atau kembung.'
  );

  insertPm.run(
    eq9, 'Warming-Up Mingguan & Cek Fluida Genset 250kVA', 'WEEKLY', 7,
    JSON.stringify(['Warming up 15 menit tanpa beban / simulasi beban', 'Cek Level Oli Mesin & Air Radiator', 'Cek Level Solar Tangki Harian (>75%)', 'Cek Tegangan Baterai Starter 24V']),
    fmt(-4), fmt(3), 'Andi Pratama, A.Md.T.', 'Catat hour meter setiap selesai warming-up.'
  );

  // Maintenance logs & Part Replacements
  const insertMaint = db.prepare(`
    INSERT INTO maintenance_logs (
      equipment_id, schedule_id, work_order_no, type, title, start_date, end_date,
      downtime_minutes, symptoms, root_cause, actions_taken, measurements,
      condition_before, condition_after, technician_name, supervisor_name, cost, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertRep = db.prepare(`
    INSERT INTO part_replacements (
      equipment_id, maintenance_id, spare_part_id, replacement_date, part_name, part_number,
      quantity, unit, old_serial_number, new_serial_number, reason, old_part_disposition,
      unit_cost, technician_name, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertMove = db.prepare(`
    INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, reference_id, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  // Log 1: VHF Cooling fan & RF check
  const m1 = insertMaint.run(
    eq1, null, 'WO-2026-0142', 'CORRECTIVE', 'Penggantian Kipas Pendingin & Verifikasi TX Power VHF 118.1 MHz',
    fmt(-75) + 'T09:00', fmt(-75) + 'T11:30', 45,
    'Alarm Fan Fault muncul di panel depan, suhu PA naik ke 58°C.',
    'Bearing kipas pendingin rear panel aus akibat operasi 24/7 selama > 4 tahun.',
    'Alihkan operasi ke VHF Standby, ganti modul Cooling Fan Assembly baru, bersihkan heatsink PA, uji pancar dummy load dan antena.',
    'TX Power: 49.8 W | VSWR: 1.18 | Modulasi AM: 86% | Suhu PA setelah ganti: 39°C',
    'DEGRADED', 'NORMAL', 'Andi Pratama, A.Md.T.', 'Budi Santoso, S.T.', 2400000,
    'Alat kembali beroperasi normal tanpa gangguan komunikasi ATC.', tech1Id
  ).lastInsertRowid;

  const r1 = insertRep.run(
    eq1, m1, sp2, fmt(-75), 'Cooling Fan Assembly Series 4200', 'RS-6144.7100.00',
    1, 'Pcs', 'FAN-RS-2021-0091', 'FAN-RS-2026-4412', 'RUSAK', 'SCRAP',
    2400000, 'Andi Pratama, A.Md.T.', 'Diganti saat penanganan alarm Fan Fault.', tech1Id
  ).lastInsertRowid;
  insertMove.run(sp2, 'OUT', 1, 'REPLACEMENT', r1, 'Penggantian part pada COM-VHF-001', tech1Id);

  // Log 2: VHF PM
  insertMaint.run(
    eq1, pm1, 'WO-2026-0211', 'PREVENTIVE', 'Pemeliharaan Berkala Bulanan VHF TX/RX 118.1 MHz',
    fmt(-26) + 'T08:30', fmt(-26) + 'T09:45', 0,
    'Pemeliharaan rutin sesuai jadwal bulanan.',
    '-',
    'Pengukuran RF power, VSWR, deviasi frekuensi, kedalaman modulasi, pembersihan filter rak, dan pengecekan catu daya DC backup.',
    'TX Power: 50.1 W | VSWR: 1.15 | Freq Error: +12 Hz | DC Supply: 27.6 V',
    'NORMAL', 'NORMAL', 'Andi Pratama, A.Md.T.', 'Ir. Hendra Wijaya', 0,
    'Semua parameter masuk batas toleransi ICAO Annex 10.', tech1Id
  );

  // Log 3: DVOR Corrective + MSG Board investigation
  const m3 = insertMaint.run(
    eq3, null, 'WO-2026-0198', 'CORRECTIVE', 'Penanganan Alarm Modulasi 30Hz pada DVOR TX-2',
    fmt(-42) + 'T13:15', fmt(-42) + 'T17:40', 0,
    'Monitor 1 & 2 mencatat fluktuasi modulasi 30Hz pada TX-2 (transfer otomatis ke TX-1).',
    'Degradasi komponen kapasitor & osilator pada Modulation Signal Generator Board TX-2.',
    'Mengganti MSG Board TX-2 dengan unit spare dari gudang, melakukan alignment phase dan ground check sementara. TX-1 tetap Main, TX-2 dalam observasi.',
    'TX-1 Bearing Err: +0.3° | TX-2 Bearing Err: +0.8° | Modulasi 30Hz: 29.8%',
    'FAULT', 'DEGRADED', 'Andi Pratama, A.Md.T.', 'Budi Santoso, S.T.', 62000000,
    'Menunggu jadwal flight check konfirmasi untuk mengembalikan status penuh.', tech1Id
  ).lastInsertRowid;

  const r2 = insertRep.run(
    eq3, m3, sp3, fmt(-42), 'Modulation Signal Generator Board (MSG)', 'SLX-MSG-30HZ-04',
    1, 'Modul', 'SLX-MSG-2020-0118', 'SLX-MSG-2025-0782', 'RUSAK', 'KIRIM_REPAIR',
    62000000, 'Andi Pratama, A.Md.T.', 'Modul lama dikirim ke vendor untuk perbaikan/re-kalibrasi.', tech1Id
  ).lastInsertRowid;
  insertMove.run(sp3, 'OUT', 1, 'REPLACEMENT', r2, 'Penggantian MSG Board pada NAV-DVOR-001', tech1Id);

  // Log 4: ILS Calibration
  insertMaint.run(
    eq4, null, 'WO-2026-0175', 'CALIBRATION', 'Kalibrasi Berkala (Flight Calibration) ILS RWY 07R',
    fmt(-55) + 'T06:00', fmt(-55) + 'T11:00', 120,
    'Jadwal kalibrasi berkala 6 bulanan bersama Balai Kalibrasi Fasilitas Penerbangan.',
    '-',
    'Pelaksanaan ground alignment dan dukungan flight check pesawat kalibrasi untuk Localizer & Glide Path RWY 07R.',
    'LOC Alignment: 0.002 DDM | GP Angle: 3.00° | Width: 0.71° — LULUS CAT I',
    'NORMAL', 'NORMAL', 'Budi Santoso, S.T.', 'Ir. Hendra Wijaya', 0,
    'Sertifikat kalibrasi berlaku 180 hari ke depan.', adminId
  );

  // Log 5: MSSR Active Maintenance
  insertMaint.run(
    eq5, null, 'WO-2026-0244', 'PREVENTIVE', 'Overhaul Rotary Joint & Inspeksi Motor Drive Antena MSSR',
    fmt(-2) + 'T07:30', null, 180,
    'Ditemukan getaran halus dan peningkatan arus motor drive Channel B saat pemeliharaan triwulanan.',
    'Seal & bearing rotary joint menunjukkan keausan sesuai umur operasi 6 tahun.',
    'Pembongkaran pedestal cover, penggantian seal & bearing kit rotary joint, pelumasan ulang gearbox, pengujian putaran 12 RPM.',
    'Motor Current Ch-A: 4.2 A | Ch-B (sebelum): 5.9 A | VSWR: 1.22',
    'DEGRADED', 'MAINTENANCE', 'Budi Santoso, S.T.', 'Ir. Hendra Wijaya', 34000000,
    'NOTAM telah diterbitkan; ADS-B mengambil alih cakupan surveillance primer sementara.', adminId
  );

  // Log 6: AMHS Disk replacement
  const m6 = insertMaint.run(
    eq7, null, 'WO-2026-0220', 'CORRECTIVE', 'Penggantian Hard Disk Bay-3 (Predictive Failure) Server AMHS Node B',
    fmt(-19) + 'T10:15', fmt(-19) + 'T12:00', 0,
    'iLO Alert: Predictive Failure pada Physical Drive Bay 3 Node B.',
    'Bad sector meningkat pada HDD SAS yang telah beroperasi sejak 2023.',
    'Hot-swap HDD Bay 3 dengan spare part SAS 1.2TB 10K baru, pantau proses rebuild RAID-10 hingga 100% Optimal tanpa downtime operasional.',
    'RAID Status: Optimal | Rebuild Time: 82 menit | Temp Disk: 33°C',
    'DEGRADED', 'NORMAL', 'Andi Pratama, A.Md.T.', 'Budi Santoso, S.T.', 5800000,
    'Tidak ada gangguan trafik pesan AFTN/AMHS.', tech1Id
  ).lastInsertRowid;

  const r3 = insertRep.run(
    eq7, m6, sp5, fmt(-19), 'SAS Enterprise HDD 1.2TB 10K 2.5" Hot-Plug', 'HPE-872479-B21',
    1, 'Unit', 'HPE-DISK-2304198', 'HPE-DISK-2601884', 'PREVENTIVE', 'SCRAP',
    5800000, 'Andi Pratama, A.Md.T.', 'Predictive failure HDD diganti sebelum rusak total.', tech1Id
  ).lastInsertRowid;
  insertMove.run(sp5, 'OUT', 1, 'REPLACEMENT', r3, 'Penggantian HDD Node B pada ATM-AMHS-001', tech1Id);

  // Log 7: UPS Battery Replacement
  const m7 = insertMaint.run(
    eq8, null, 'WO-2026-0160', 'CORRECTIVE', 'Penggantian 4 Unit Baterai VRLA Lemah pada Bank Baterai UPS 40kVA',
    fmt(-63) + 'T09:00', fmt(-63) + 'T13:30', 0,
    'Hasil uji beban dan pengukuran impedansi menemukan 4 blok baterai (No. 14, 15, 29, 30) drop tegangan.',
    'Umur pakai baterai mendekati 4.5 tahun dan siklus discharge akibat pemadaman PLN.',
    'Bypass manual sesuai SOP, penggantian 4 unit baterai 12V 100Ah baru, balancing tegangan string, uji transfer simulasi normal.',
    'String Voltage: 542.4 V DC | Load: 48% | Backup estimasi: 52 menit',
    'DEGRADED', 'NORMAL', 'Andi Pratama, A.Md.T.', 'Budi Santoso, S.T.', 12600000,
    'Disarankan pengadaan penggantian menyeluruh 1 bank (40 unit) di tahun anggaran berikutnya.', tech1Id
  ).lastInsertRowid;

  const r4 = insertRep.run(
    eq8, m7, sp6, fmt(-63), 'Baterai VRLA Deep Cycle 12V 100Ah', 'VRLA-12V-100AH',
    4, 'Unit', 'BAT-2021-014..030', 'BAT-2025-881..884', 'UMUR_PAKAI', 'SCRAP',
    3150000, 'Andi Pratama, A.Md.T.', '4 blok baterai drop tegangan telah diganti.', tech1Id
  ).lastInsertRowid;
  insertMove.run(sp6, 'OUT', 4, 'REPLACEMENT', r4, 'Penggantian 4 baterai UPS pada SUP-UPS-001', tech1Id);

  // Log 8: Genset PM + Filter replacement
  const m8 = insertMaint.run(
    eq9, null, 'WO-2026-0231', 'PREVENTIVE', 'Servis Berkala 250 Jam Operasi & Penggantian Filter Genset 250kVA',
    fmt(-11) + 'T08:00', fmt(-11) + 'T11:00', 0,
    'Hour meter mencapai interval servis 250 jam.',
    '-',
    'Penggantian oli mesin 15W-40, penggantian oil filter & fuel filter, pengecekan belt alternator, uji start otomatis AMF.',
    'Hour Meter: 1254 Jam | Oil Pressure: 4.6 Bar | Freq: 50.0 Hz | Volt: 382 V',
    'NORMAL', 'NORMAL', 'Andi Pratama, A.Md.T.', 'Budi Santoso, S.T.', 1950000,
    'Genset siap penuh untuk backup darurat.', tech1Id
  ).lastInsertRowid;

  const r5 = insertRep.run(
    eq9, m8, sp7, fmt(-11), 'Oil Filter & Fuel Filter Kit Perkins 1506A', 'PRK-2654407',
    1, 'Set', 'FLT-2025-1000H', 'FLT-2026-1250H', 'PREVENTIVE', 'SCRAP',
    1950000, 'Andi Pratama, A.Md.T.', 'Servis rutin 250 jam.', tech1Id
  ).lastInsertRowid;
  insertMove.run(sp7, 'OUT', 1, 'REPLACEMENT', r5, 'Servis rutin pada SUP-GEN-001', tech1Id);

  // Log 9: ADS-B Inspection
  insertMaint.run(
    eq6, null, 'WO-2026-0238', 'INSPECTION', 'Inspeksi Rutin & Verifikasi Output ASTERIX Cat-021 ADS-B',
    fmt(-7) + 'T14:00', fmt(-7) + 'T15:15', 0,
    'Inspeksi berkala pasca hujan deras untuk memastikan tidak ada rembesan konektor antena.',
    '-',
    'Pengecekan sealant konektor N-Type antena 1090MHz, cek GPS lock 12 satelit, verifikasi kontinuitas paket ASTERIX ke ATM.',
    'GPS Lock: 12/12 | Receiver Sens: -91 dBm | Packet Loss: 0.00%',
    'NORMAL', 'NORMAL', 'Andi Pratama, A.Md.T.', 'Ir. Hendra Wijaya', 0,
    'Kondisi fisik shelter dan antena sangat baik.', tech1Id
  );
}

function ensureMultiTenantBranchesAndData() {
  const today = new Date();
  const fmt = (daysOffset) => addDays(today, daysOffset);

  const ensureBranch = (code, name, region, address, phone, email, manager_name) => {
    const existing = db.prepare('SELECT id FROM branches WHERE code = ?').get(code);
    if (existing) return existing.id;
    return db.prepare(`
      INSERT INTO branches (code, name, region, address, phone, email, manager_name, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `).run(code, name, region, address, phone, email, manager_name).lastInsertRowid;
  };

  const bCgk = ensureBranch(
    'WIII',
    'Cabang JATSC (Soekarno-Hatta)',
    'Regional Barat',
    'Gedung JATSC, Bandara Internasional Soekarno-Hatta, Tangerang',
    '(021) 5591-5000',
    'jatsc@airnavindonesia.co.id',
    'Ir. Hendra Wijaya, M.T.'
  );

  // Assign any legacy un-branched records to Branch #1 (WIII)
  db.prepare('UPDATE equipment SET branch_id = ? WHERE branch_id IS NULL').run(bCgk);
  db.prepare('UPDATE spare_parts SET branch_id = ? WHERE branch_id IS NULL').run(bCgk);
  db.prepare("UPDATE users SET branch_id = ? WHERE branch_id IS NULL AND role NOT IN ('hq_admin', 'hq_viewer')").run(bCgk);
  db.prepare("UPDATE users SET branch_id = NULL WHERE role IN ('hq_admin', 'hq_viewer')").run();

  // Only seed additional AirNav branches once (when branch count < 2)
  const branchCount = db.prepare('SELECT COUNT(*) c FROM branches').get().c;
  if (branchCount >= 2) return;

  db.exec('BEGIN');
  try {
    const bSub = ensureBranch(
      'WARR',
      'Cabang Surabaya (Juanda)',
      'Regional Tengah',
      'Bandara Internasional Juanda, Sidoarjo, Jawa Timur',
      '(031) 866-7512',
      'sub@airnavindonesia.co.id',
      'Agus Wahyudi, S.T.'
    );
    const bDps = ensureBranch(
      'WADD',
      'Cabang Denpasar (Ngurah Rai)',
      'Regional Tengah',
      'Bandara Internasional I Gusti Ngurah Rai, Badung, Bali',
      '(0361) 935-1011',
      'dps@airnavindonesia.co.id',
      'I Made Surya Darma, S.T.'
    );
    const bUpg = ensureBranch(
      'WAAA',
      'Cabang Makassar (MATSC)',
      'Regional Timur',
      'Gedung MATSC, Bandara Sultan Hasanuddin, Maros, Sulawesi Selatan',
      '(0411) 550-123',
      'matsc@airnavindonesia.co.id',
      'Rahmat Hidayat, S.T., M.M.'
    );

    const ensureUser = (username, fullName, nip, role, branchId, unit, pw) => {
      const ex = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (ex) return ex.id;
      return db.prepare(`
        INSERT INTO users (username, full_name, nip, role, branch_id, unit, password_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(username, fullName, nip, role, branchId, unit, hashPassword(pw)).lastInsertRowid;
    };

    // HQ Monitoring + Branch Lead / Admin / Technician accounts
    ensureUser('pusat', 'Dr. Rina Kusuma, M.T.', 'AN-19800511-002', 'hq_viewer', null, 'Direktorat Operasi & Teknik Pusat', 'pusat123');
    ensureUser('admin_cgk', 'Dimas Prasetyo, S.T.', 'AN-19900214-015', 'branch_admin', bCgk, 'Admin Teknik JATSC', 'cabang123');
    ensureUser('pimpinan_cgk', 'Ir. Hendra Wijaya, M.T.', 'AN-19820115-009', 'branch_lead', bCgk, 'General Manager Cabang JATSC', 'pimpinan123');

    ensureUser('pimpinan_sub', 'Agus Wahyudi, S.T.', 'AN-19830922-018', 'branch_lead', bSub, 'General Manager Cabang Surabaya', 'pimpinan123');
    const techSub = ensureUser('teknisi_sub', 'Fajar Nugroho, A.Md.T.', 'AN-19950610-088', 'technician', bSub, 'Teknisi CNS-ATM Surabaya', 'teknisi123');
    ensureUser('admin_sub', 'Rudi Hartono, S.T.', 'AN-19891103-034', 'branch_admin', bSub, 'Manajer Teknik Surabaya', 'cabang123');

    ensureUser('pimpinan_dps', 'I Made Surya Darma, S.T.', 'AN-19840417-021', 'branch_lead', bDps, 'General Manager Cabang Denpasar', 'pimpinan123');
    const techDps = ensureUser('teknisi_dps', 'Putu Mahendra, A.Md.T.', 'AN-19960328-104', 'technician', bDps, 'Teknisi CNS-ATM Denpasar', 'teknisi123');

    ensureUser('pimpinan_upg', 'Rahmat Hidayat, S.T., M.M.', 'AN-19811205-012', 'branch_lead', bUpg, 'General Manager Cabang MATSC', 'pimpinan123');
    const techUpg = ensureUser('teknisi_upg', 'Arifuddin, A.Md.T.', 'AN-19930819-077', 'technician', bUpg, 'Teknisi CNS-ATM MATSC', 'teknisi123');

    const insEq = db.prepare(`
      INSERT INTO equipment (
        branch_id, code, name, category, sub_category, brand, model, serial_number, asset_number,
        location, unit_branch, status, purchase_date, purchase_price, vendor, po_number,
        warranty_until, install_date, commissioning_date, ba_install_number, expected_life_years,
        frequency, power_rating, specs_notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insPm = db.prepare(`
      INSERT INTO pm_schedules (
        equipment_id, title, frequency_type, interval_days, checklist,
        last_done_date, next_due_date, assigned_to, is_active, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    const insMaint = db.prepare(`
      INSERT INTO maintenance_logs (
        equipment_id, work_order_no, type, title, start_date, end_date,
        downtime_minutes, symptoms, root_cause, actions_taken, measurements,
        condition_before, condition_after, technician_name, supervisor_name, cost, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insSp = db.prepare(`
      INSERT INTO spare_parts (
        branch_id, part_code, part_number, name, category, brand, compatible_equipment,
        storage_location, stock_qty, min_stock, unit, unit_price,
        expected_life_days, reminder_before_days, durability_notes, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insRep = db.prepare(`
      INSERT INTO part_replacements (
        equipment_id, spare_part_id, replacement_date, part_name, part_brand, part_number,
        quantity, unit, old_serial_number, new_serial_number, reason, old_part_disposition,
        unit_cost, expected_life_days, reminder_before_days, durability_notes, next_service_due,
        is_active_installed, technician_name, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `);

    // ---- SURABAYA (WARR) ----
    const subEq1 = insEq.run(
      bSub, 'SUB-COM-VHF-001', 'VHF Transceiver APP Juanda 125.1 MHz', 'COM', 'VHF TX/RX',
      'Rohde & Schwarz', 'Series 4200', 'RS-SUB-4200-112', 'BMN-SUB-2022-001',
      'Tower Juanda Lt. 2 - Rak COM-1', 'Cabang Surabaya', 'NORMAL',
      '2022-04-10', 390000000, 'PT. Elektronika Aviasi', 'PO/SUB/2022/011',
      '2025-04-10', '2022-07-01', '2022-07-15', 'BA-SAT/SUB/2022/004', 12,
      '125.100 MHz', '50W RF', 'Main Approach Surabaya.', techSub
    ).lastInsertRowid;

    const subEq2 = insEq.run(
      bSub, 'SUB-NAV-ILS-001', 'ILS Localizer & Glide Path RWY 10', 'NAV', 'ILS Cat I',
      'Indra Navia', 'Normarc 7000B', 'IND-SUB-7000-441', 'BMN-SUB-2021-014',
      'Runway 10 Shelter Juanda', 'Cabang Surabaya', 'NORMAL',
      '2021-06-15', 5800000000, 'PT. Indra Aviasi Solusi', 'PO/SUB/2021/055',
      '2024-06-15', '2021-10-12', '2021-11-20', 'BA-COMM/SUB/2021/019', 15,
      '110.500 MHz / 329.600 MHz', '25W Dual TX', 'Kalibrasi terakhir lulus Cat-I.', techSub
    ).lastInsertRowid;

    const subEq3 = insEq.run(
      bSub, 'SUB-SUR-MSSR-001', 'MSSR Mode-S Radar Surabaya', 'SUR', 'MSSR Radar',
      'Thales', 'RSM970S', 'THL-SUB-970S-08', 'BMN-SUB-2020-003',
      'Radar Site Sedati Juanda', 'Cabang Surabaya', 'DEGRADED',
      '2020-03-11', 11800000000, 'PT. Thales Indonesia', 'PO/SUB/2020/020',
      '2023-03-11', '2020-08-20', '2020-10-05', 'BA-SAT/SUB/2020/012', 15,
      '1030/1090 MHz', '1.5 kW', 'Channel A normal, Channel B monitoring PSU.', techSub
    ).lastInsertRowid;

    const subEq4 = insEq.run(
      bSub, 'SUB-SUP-UPS-001', 'UPS 60 kVA Redundant Tower Juanda', 'SUP', 'UPS 3-Phase',
      'Socomec', 'Masterys GP4 60kVA', 'SOC-SUB-60-902', 'BMN-SUB-2022-040',
      'Power House Juanda', 'Cabang Surabaya', 'NORMAL',
      '2022-08-01', 640000000, 'PT. Daya Utama', 'PO/SUB/2022/089',
      '2025-08-01', '2022-10-05', '2022-10-20', 'BA-COMM/SUB/2022/031', 10,
      '50 Hz / 380V', '60 kVA', 'Redundant N+1.', techSub
    ).lastInsertRowid;

    insPm.run(subEq1, 'PM Bulanan VHF APP 125.1 MHz Surabaya', 'MONTHLY', 30, JSON.stringify(['Ukur TX Power 50W', 'Cek VSWR < 1.5', 'Bersihkan Filter']), fmt(-20), fmt(10), 'Fajar Nugroho, A.Md.T.', '');
    insPm.run(subEq2, 'Inspeksi Mingguan ILS RWY 10 Juanda', 'WEEKLY', 7, JSON.stringify(['Cek DDM/SDM Monitor', 'Cek Kondisi Shelter']), fmt(-10), fmt(-3), 'Fajar Nugroho, A.Md.T.', 'Terlambat 3 hari.');
    insPm.run(subEq3, 'PM Bulanan Radar MSSR Sedati', 'MONTHLY', 30, JSON.stringify(['Cek Tegangan PSU A/B', 'Cek Peak Power 1030MHz']), fmt(-25), fmt(5), 'Fajar Nugroho, A.Md.T.', '');
    insPm.run(subEq4, 'Inspeksi Bulanan Baterai UPS 60kVA', 'MONTHLY', 30, JSON.stringify(['Ukur Tegangan Bank Baterai', 'Cek Suhu Ruang']), fmt(-12), fmt(18), 'Fajar Nugroho, A.Md.T.', '');

    insMaint.run(subEq3, 'WO-SUB-2026-041', 'CORRECTIVE', 'Pengecekan Fluktuasi Tegangan PSU Channel B MSSR', fmt(-3) + 'T10:00', fmt(-3) + 'T14:00', 0, 'Alarm Voltage Ripple PSU B', 'Kapasitor filter PSU B melemah', 'Alihkan operasional penuh ke Channel A, pemesanan modul PSU B ke gudang pusat.', 'Ch-A: Normal | Ch-B Ripple: 420mV', 'FAULT', 'DEGRADED', 'Fajar Nugroho, A.Md.T.', 'Agus Wahyudi, S.T.', 0, 'Operasi radar tetap aman via Ch-A.', techSub);
    insMaint.run(subEq1, 'WO-SUB-2026-039', 'PREVENTIVE', 'PM Bulanan VHF APP 125.1 MHz', fmt(-20) + 'T08:00', fmt(-20) + 'T09:15', 0, 'Rutin bulanan', '-', 'Pengukuran RF power dan pembersihan filter kipas.', 'TX: 49.9W | VSWR: 1.14', 'NORMAL', 'NORMAL', 'Fajar Nugroho, A.Md.T.', 'Agus Wahyudi, S.T.', 0, '', techSub);

    const spSub1 = insSp.run(bSub, 'SP-SUB-001', 'RS-6144.7100.00', 'Cooling Fan VHF R&S 4200 (Gudang SUB)', 'COM', 'Rohde & Schwarz', 'Series 4200', 'Gudang SUB Rak A1', 1, 2, 'Pcs', 2400000, 365, 30, 'Kipas R&S rata-rata usia pakai 1 tahun operasi 24/7.', '').lastInsertRowid;
    const subInstDate = fmt(-350);
    insRep.run(subEq1, spSub1, subInstDate, 'Cooling Fan VHF R&S 4200', 'Rohde & Schwarz', 'RS-6144.7100.00', 1, 'Pcs', 'FAN-SUB-24-01', 'FAN-SUB-25-09', 'PREVENTIVE', 'SCRAP', 2400000, 365, 30, 'Kipas R&S rata-rata usia pakai 1 tahun operasi 24/7; ganti preventif sebelum macet.', addDays(new Date(subInstDate + 'T00:00:00'), 365), 'Fajar Nugroho, A.Md.T.', 'Dipantau reminder 1 tahun.', techSub);

    // ---- DENPASAR (WADD) ----
    const dpsEq1 = insEq.run(
      bDps, 'DPS-NAV-DVOR-001', 'DVOR / DME Ngurah Rai (BLI)', 'NAV', 'DVOR/DME',
      'Thales', 'DVOR 432 / DME 435', 'THL-DPS-432-09', 'BMN-DPS-2021-007',
      'Site DVOR Selatan RWY 09', 'Cabang Denpasar', 'FAULT',
      '2021-02-18', 7100000000, 'PT. Thales Indonesia', 'PO/DPS/2021/015',
      '2024-02-18', '2021-07-02', '2021-08-14', 'BA-COMM/DPS/2021/008', 15,
      '116.200 MHz / Ch 109X', '100W Carrier', 'Dalam penanganan gangguan modul transponder DME.', techDps
    ).lastInsertRowid;

    const dpsEq2 = insEq.run(
      bDps, 'DPS-COM-VCCS-001', 'VCCS Tower & APP Bali', 'COM', 'VCCS',
      'Frequentis', 'VCS 3020X', 'FRQ-DPS-3020-77', 'BMN-DPS-2023-012',
      'Ruang Server Tower Bali Lt. 3', 'Cabang Denpasar', 'NORMAL',
      '2023-01-10', 3950000000, 'PT. Frequentis Indonesia', 'PO/DPS/2023/003',
      '2026-01-10', '2023-05-04', '2023-06-01', 'BA-SAT/DPS/2023/005', 15,
      'VoIP ED-137', 'Dual 48V DC', '18 Working Positions aktif.', techDps
    ).lastInsertRowid;

    const dpsEq3 = insEq.run(
      bDps, 'DPS-SUP-GEN-001', 'Genset 300 kVA Power House Bali', 'SUP', 'Generator Set',
      'Caterpillar', 'C9 300kVA', 'CAT-DPS-300-218', 'BMN-DPS-2020-022',
      'Power House Ngurah Rai', 'Cabang Denpasar', 'NORMAL',
      '2020-09-05', 980000000, 'PT. Trakindo Utama', 'PO/DPS/2020/092',
      '2023-09-05', '2020-12-01', '2020-12-20', 'BA-COMM/DPS/2020/029', 15,
      '50 Hz / 1500 RPM', '300 kVA', 'AMF/ATS otomatis.', techDps
    ).lastInsertRowid;

    insPm.run(dpsEq1, 'Ground Check Bulanan DVOR/DME BLI', 'MONTHLY', 30, JSON.stringify(['Ukur Bearing 8 Radial', 'Cek DME Delay & Reply Efficiency']), fmt(-31), fmt(-1), 'Putu Mahendra, A.Md.T.', 'Menunggu perbaikan DME selesai.');
    insPm.run(dpsEq2, 'PM Bulanan VCCS Bali', 'MONTHLY', 30, JSON.stringify(['Uji Switch Redundancy', 'Cek Suhu Rak']), fmt(-14), fmt(16), 'Putu Mahendra, A.Md.T.', '');
    insPm.run(dpsEq3, 'Warming-up Mingguan Genset 300kVA', 'WEEKLY', 7, JSON.stringify(['Warming up 15 menit', 'Cek Oli & Solar']), fmt(-5), fmt(2), 'Putu Mahendra, A.Md.T.', '');

    insMaint.run(dpsEq1, 'WO-DPS-2026-088', 'CORRECTIVE', 'Gangguan Transponder DME 435 — Shutdown Otomatis', fmt(-1) + 'T06:45', null, 360, 'DME Monitor Shutdown, Reply Efficiency turun di bawah 70%.', 'Indikasi kerusakan RF Driver Board pada DME TX-1 & TX-2.', 'NOTAM diterbitkan untuk DME BLI; diagnosa modul RF Driver & koordinasi pengiriman spare dari Kantor Pusat.', 'DVOR: Normal | DME TX Power: Drop', 'NORMAL', 'FAULT', 'Putu Mahendra, A.Md.T.', 'I Made Surya Darma, S.T.', 0, 'Prioritas tinggi — dipantau langsung Pusat.', techDps);
    insSp.run(bDps, 'SP-DPS-001', 'THL-DME-RFDRV-02', 'RF Driver Board DME 435 (Gudang DPS)', 'NAV', 'Thales', 'DME 435', 'Gudang DPS Rak B2', 0, 1, 'Modul', 75000000, 1460, 60, 'Stok habis — segera ajukan mutasi/pengadaan.', '');

    // ---- MAKASSAR (WAAA / MATSC) ----
    const upgEq1 = insEq.run(
      bUpg, 'UPG-ATM-SYS-001', 'ATC Automation System MATSC (Upper Airspace)', 'ATM', 'ATC System',
      'Thales', 'TopSky-ATC', 'THL-UPG-TOPSKY-01', 'BMN-UPG-2022-001',
      'Data Center MATSC Lt. 2', 'Cabang Makassar', 'NORMAL',
      '2022-03-01', 18500000000, 'PT. Thales Indonesia', 'PO/UPG/2022/001',
      '2025-03-01', '2022-09-10', '2022-11-01', 'BA-SAT/UPG/2022/001', 12,
      'Dual Fiber Backbone', 'Redundant 2x 1200W', 'Melayani FIR Ujung Pandang.', techUpg
    ).lastInsertRowid;

    const upgEq2 = insEq.run(
      bUpg, 'UPG-COM-HF-001', 'HF Transceiver Oceanic Extended Range', 'COM', 'HF TX/RX',
      'Rohde & Schwarz', 'M3SR Series 4100', 'RS-UPG-4100-552', 'BMN-UPG-2021-018',
      'Site TX HF Maros', 'Cabang Makassar', 'NORMAL',
      '2021-05-12', 1450000000, 'PT. Elektronika Aviasi', 'PO/UPG/2021/034',
      '2024-05-12', '2021-09-02', '2021-09-25', 'BA-SAT/UPG/2021/016', 12,
      '5655 / 8942 kHz SSB', '1 kW PEP', 'Komunikasi Oceanic Timur.', techUpg
    ).lastInsertRowid;

    const upgEq3 = insEq.run(
      bUpg, 'UPG-SUP-UPS-001', 'UPS 80 kVA Data Center MATSC', 'SUP', 'UPS 3-Phase',
      'Vertiv / Liebert', 'EXL S1 80kVA', 'VRT-UPG-80-411', 'BMN-UPG-2023-009',
      'Power Room MATSC', 'Cabang Makassar', 'NORMAL',
      '2023-06-14', 890000000, 'PT. Daya Prima', 'PO/UPG/2023/044',
      '2026-06-14', '2023-08-22', '2023-09-05', 'BA-COMM/UPG/2023/014', 10,
      '50 Hz / 380V', '80 kVA', 'Backup utama TopSky-ATC.', techUpg
    ).lastInsertRowid;

    insPm.run(upgEq1, 'Audit Mingguan Server & CWP TopSky-ATC', 'WEEKLY', 7, JSON.stringify(['Cek Redundancy FDP/RDP', 'Verifikasi Backup Log & Recording', 'Cek Suhu Ruang Server']), fmt(-3), fmt(4), 'Arifuddin, A.Md.T.', '');
    insPm.run(upgEq2, 'PM Bulanan HF TX 1kW Site Maros', 'MONTHLY', 30, JSON.stringify(['Ukur PEP Output 1kW', 'Cek ATU & VSWR Antena']), fmt(-16), fmt(14), 'Arifuddin, A.Md.T.', '');
    insPm.run(upgEq3, 'Inspeksi Bulanan UPS 80kVA MATSC', 'MONTHLY', 30, JSON.stringify(['Cek Impedansi Baterai', 'Cek Beban Phase R/S/T']), fmt(-10), fmt(20), 'Arifuddin, A.Md.T.', '');

    insMaint.run(upgEq1, 'WO-UPG-2026-102', 'PREVENTIVE', 'Audit Kesehatan Cluster FDP/RDP & Verifikasi Radar Feed MATSC', fmt(-3) + 'T09:00', fmt(-3) + 'T11:30', 0, 'Pemeliharaan mingguan rutin', '-', 'Verifikasi seluruh feed ADS-B & MSSR, backup database adaptasi, dan uji failover server FDP.', 'CPU Avg: 22% | Sync Latency: < 15ms | All Feeds OK', 'NORMAL', 'NORMAL', 'Arifuddin, A.Md.T.', 'Rahmat Hidayat, S.T., M.M.', 0, 'Sistem sangat stabil.', techUpg);
    insSp.run(bUpg, 'SP-UPG-001', 'VRT-FAN-80K-01', 'Fan Module UPS Liebert 80kVA (Gudang UPG)', 'SUP', 'Vertiv', 'EXL S1 80kVA', 'Gudang MATSC Rak C1', 3, 2, 'Unit', 4200000, 730, 30, 'Kipas UPS Liebert rata-rata usia pakai 2 tahun.', '');

    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

function ensureAmoPhase1Defaults() {
  const today = new Date();
  const fmt = (daysOffset) => addDays(today, daysOffset);

  // 1. Seed realistic ATSEP licenses, ratings & inspector authority (idempotent: only where license is empty)
  const users = db.prepare('SELECT id, username, role, atsep_license_no FROM users ORDER BY id ASC').all();
  const updUser = db.prepare(`
    UPDATE users
    SET atsep_license_no = ?, atsep_ratings = ?, atsep_valid_until = ?, inspector_auth = ?
    WHERE id = ?
  `);

  const presetMap = {
    admin:       { lic: 'ATSEP-69-HQ-0001',   ratings: 'COM,NAV,SUR,ATM,SUP', valid: fmt(540), insp: 1 },
    pusat_mon:   { lic: 'ATSEP-69-HQ-0002',   ratings: 'COM,NAV,SUR,ATM,SUP', valid: fmt(420), insp: 1 },
    admin_cgk:   { lic: 'ATSEP-69-WIII-0101', ratings: 'COM,NAV,SUR,ATM,SUP', valid: fmt(390), insp: 1 },
    lead_cgk:    { lic: 'ATSEP-69-WIII-0102', ratings: 'COM,NAV,SUR,ATM',     valid: fmt(310), insp: 1 },
    teknisi1:    { lic: 'ATSEP-69-WIII-0205', ratings: 'COM,NAV,SUP',         valid: fmt(240), insp: 0 },
    teknisi2:    { lic: 'ATSEP-69-WIII-0208', ratings: 'SUR,ATM,SUP',         valid: fmt(35),  insp: 0 }, // H-60 reminder demo!
    admin_sub:   { lic: 'ATSEP-69-WARR-0101', ratings: 'COM,NAV,SUR,SUP',     valid: fmt(410), insp: 1 },
    lead_sub:    { lic: 'ATSEP-69-WARR-0102', ratings: 'COM,NAV,SUR',         valid: fmt(280), insp: 1 },
    teknisi_sub: { lic: 'ATSEP-69-WARR-0204', ratings: 'COM,NAV,SUR',         valid: fmt(45),  insp: 0 }, // H-60 reminder demo!
    lead_dps:    { lic: 'ATSEP-69-WADD-0101', ratings: 'COM,NAV,SUP',         valid: fmt(365), insp: 1 },
    teknisi_dps: { lic: 'ATSEP-69-WADD-0203', ratings: 'COM,NAV,SUP',         valid: fmt(195), insp: 0 },
    lead_upg:    { lic: 'ATSEP-69-WAAA-0101', ratings: 'COM,SUR,ATM,SUP',     valid: fmt(460), insp: 1 },
    teknisi_upg: { lic: 'ATSEP-69-WAAA-0202', ratings: 'COM,ATM,SUP',         valid: fmt(260), insp: 0 },
  };

  for (const u of users) {
    if (u.atsep_license_no) continue;
    const preset = presetMap[u.username];
    if (preset) {
      updUser.run(preset.lic, preset.ratings, preset.valid, preset.insp, u.id);
    } else if (u.role === 'hq_admin' || u.role === 'branch_admin' || u.role === 'branch_lead') {
      updUser.run(`ATSEP-69-SUP-${String(u.id).padStart(4, '0')}`, 'COM,NAV,SUR,ATM,SUP', fmt(365), 1, u.id);
    } else if (u.role === 'technician') {
      updUser.run(`ATSEP-69-TEC-${String(u.id).padStart(4, '0')}`, 'COM,NAV,SUP', fmt(300), 0, u.id);
    }
  }

  // 2. Initialize AMO status on historical seeded maintenance logs (idempotent: only if none are RELEASED yet)
  const hasAnyReleased = db.prepare("SELECT COUNT(*) c FROM maintenance_logs WHERE amo_status = 'RELEASED'").get().c;
  if (hasAnyReleased === 0) {
    const cutoff = fmt(-6);
    const logs = db.prepare(`
      SELECT m.id, m.start_date, m.end_date, m.condition_after, m.supervisor_name, m.created_by,
             e.branch_id, b.code AS branch_code
      FROM maintenance_logs m
      JOIN equipment e ON e.id = m.equipment_id
      LEFT JOIN branches b ON b.id = e.branch_id
      ORDER BY m.id ASC
    `).all();

    const adminUser = db.prepare("SELECT id, full_name, atsep_license_no FROM users WHERE role = 'hq_admin' ORDER BY id ASC LIMIT 1").get();
    const updLog = db.prepare(`
      UPDATE maintenance_logs
      SET amo_status = ?, rts_cert_no = ?, technician_user_id = ?, technician_license_no = ?,
          inspector_user_id = ?, inspector_name = ?, inspector_license_no = ?,
          inspected_at = ?, inspection_notes = ?, is_locked = ?
      WHERE id = ?
    `);

    for (const row of logs) {
      const tech = row.created_by
        ? db.prepare('SELECT id, atsep_license_no FROM users WHERE id = ?').get(row.created_by)
        : null;
      const techLic = tech?.atsep_license_no || '';
      const brCode = row.branch_code || 'HQ';
      const datePart = String(row.start_date || '').slice(0, 10);

      if (!row.end_date || row.condition_after === 'FAULT') {
        updLog.run('OPEN', '', row.created_by || null, techLic, null, '', '', null, '', 0, row.id);
      } else if (datePart && datePart <= cutoff) {
        const year = datePart.slice(0, 4) || String(new Date().getFullYear());
        const certNo = `RTS-${brCode}-${year}-${String(row.id).padStart(4, '0')}`;
        const inspUser =
          (row.branch_id &&
            db
              .prepare("SELECT id, full_name, atsep_license_no FROM users WHERE branch_id = ? AND inspector_auth = 1 ORDER BY id ASC LIMIT 1")
              .get(row.branch_id)) ||
          adminUser;
        updLog.run(
          'RELEASED',
          certNo,
          row.created_by || null,
          techLic,
          inspUser?.id || null,
          row.supervisor_name || inspUser?.full_name || 'Inspector QA',
          inspUser?.atsep_license_no || 'ATSEP-69-HQ-0001',
          row.end_date || row.start_date,
          'Parameter operasional terverifikasi sesuai standar CASR 171 / ICAO Annex 10. Layak Return to Service.',
          1,
          row.id
        );
      } else {
        updLog.run('PENDING_INSPECTION', '', row.created_by || null, techLic, null, '', '', null, '', 0, row.id);
      }
    }
  }

  // 3. Seed baseline audit log entry if empty
  const auditCount = db.prepare('SELECT COUNT(*) c FROM audit_logs').get().c;
  if (auditCount === 0) {
    db.prepare(`
      INSERT INTO audit_logs (branch_id, branch_code, user_id, username, user_full_name, user_role, action, entity_type, entity_code, summary)
      VALUES (NULL, 'HQ', 1, 'admin', 'Ir. Budi Santoso, M.T.', 'hq_admin', 'SYSTEM_INIT', 'amo', 'AMO-P1', 'Aktivasi Standar Audit AMO Tahap 1 (RTS Release, Lisensi ATSEP CASR 69, Immutable Audit Trail).')
    `).run();
  }
}

function ensureAmoPhase2Defaults() {
  const today = new Date();
  const fmt = (daysOffset) => addDays(today, daysOffset);

  // 1. Seed realistic CNS-ATM Test & Calibration Equipment per branch (idempotent)
  const toolCount = db.prepare('SELECT COUNT(*) c FROM test_equipment').get().c;
  if (toolCount === 0) {
    const getBranchId = (code) => db.prepare('SELECT id FROM branches WHERE code = ?').get(code)?.id || 1;
    const bCgk = getBranchId('WIII');
    const bSub = getBranchId('WARR');
    const bDps = getBranchId('WADD');
    const bUpg = getBranchId('WAAA');

    const insTool = db.prepare(`
      INSERT INTO test_equipment (
        branch_id, tool_code, name, category, brand, model, serial_number,
        location, calibration_lab, cert_number, last_cal_date, next_cal_due, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insTool.run(bCgk, 'CAL-WIII-001', 'Spectrum Analyzer Handheld 9kHz–8GHz', 'RF', 'Rohde & Schwarz', 'FSH8', 'RS-FSH8-104821', 'Lab CNS JATSC Lt. 1', 'KAN Lab Kalibrasi LIPI/BRIN', 'CERT-KAN-2026-0812', fmt(-110), fmt(255), 'ACTIVE', 'Digunakan untuk pengukuran harmonisa VHF/HF & DVOR.');
    insTool.run(bCgk, 'CAL-WIII-002', 'RF Directional Wattmeter / Thruline', 'RF', 'Bird Electronic', 'Model 43 + Slug 100C', 'BRD-43-88219', 'Lab CNS JATSC Lt. 1', 'Balai Kalibrasi Fasilitas Penerbangan', 'CERT-BKFP-2026-0411', fmt(-90), fmt(275), 'ACTIVE', 'Pengukuran TX Power & VSWR VHF/UHF.');
    insTool.run(bCgk, 'CAL-WIII-003', 'Digital Storage Oscilloscope 100MHz', 'GENERAL', 'Tektronix', 'TBS2104B', 'TEK-2104-55019', 'Workshop Elektronika JATSC', 'KAN Lab Kalibrasi', 'CERT-KAN-2026-0119', fmt(-347), fmt(18), 'ACTIVE', 'Segera jadwalkan re-kalibrasi tahunan (H-30).');
    insTool.run(bCgk, 'CAL-WIII-004', 'Digital Insulation & Grounding Tester', 'POWER', 'Fluke', '1507', 'FLK-1507-33104', 'Ruang Power House JATSC', 'KAN Lab Kalibrasi', 'CERT-KAN-2025-0991', fmt(-380), fmt(-15), 'ACTIVE', 'EXPIRED kalibrasi — dilarang dipakai sampai dikalibrasi ulang!');
    insTool.run(bSub, 'CAL-WARR-001', 'Site Master Cable & Antenna Analyzer', 'RF', 'Anritsu', 'S331L', 'ANR-331L-77210', 'Lab Teknik Cabang Juanda', 'Balai Kalibrasi Fasilitas Penerbangan', 'CERT-BKFP-2026-0522', fmt(-70), fmt(295), 'ACTIVE', 'Uji return loss & DTF feeder ILS/VHF.');
    insTool.run(bSub, 'CAL-WARR-002', 'True-RMS Industrial Multimeter', 'POWER', 'Fluke', '87V', 'FLK-87V-61209', 'Lab Teknik Cabang Juanda', 'KAN Lab Kalibrasi', 'CERT-KAN-2026-0210', fmt(-340), fmt(25), 'ACTIVE', 'Mendekati jatuh tempo kalibrasi tahunan.');
    insTool.run(bDps, 'CAL-WADD-001', 'ILS / VOR / Marker Navigation Test Set', 'RF', 'VIAVI / Aeroflex', 'IFR 4000', 'VVI-4000-29104', 'Lab Navigasi Ngurah Rai', 'Balai Kalibrasi Fasilitas Penerbangan', 'CERT-BKFP-2026-0603', fmt(-50), fmt(315), 'ACTIVE', 'Ground check parameter DDM, SDM & bearing DVOR/ILS.');
    insTool.run(bUpg, 'CAL-WAAA-001', 'OTDR & Optical Power Meter Dual Wavelength', 'OPTICAL', 'EXFO', 'MaxTester 715B', 'EXF-715B-40912', 'Data Center MATSC', 'KAN Lab Kalibrasi', 'CERT-KAN-2026-0718', fmt(-100), fmt(265), 'ACTIVE', 'Verifikasi fiber optic backbone TopSky-ATC.');
  }

  // 2. Seed AMO Tagging (CoC, Batch, Shelf-Life, Quarantine sample) on existing spare_parts where empty
  const needCoC = db.prepare("SELECT COUNT(*) c FROM spare_parts WHERE coc_number != ''").get().c;
  if (needCoC === 0) {
    const parts = db.prepare('SELECT id, part_code, name, category, stock_qty FROM spare_parts ORDER BY id ASC').all();
    const updSp = db.prepare(`
      UPDATE spare_parts
      SET amo_condition = ?, batch_lot_no = ?, coc_number = ?, shelf_life_until = ?,
          incoming_inspected_by = ?, incoming_inspected_at = ?
      WHERE id = ?
    `);
    for (const p of parts) {
      const lower = String(p.name || '').toLowerCase();
      const isBattery = lower.includes('baterai') || lower.includes('vrla') || lower.includes('filter');
      const shelfLife = isBattery ? fmt(45) : ''; // Battery/filter with H-60 shelf-life alert demo!
      const isQuarantineSample = p.part_code === 'SP-COM-002' || p.part_code === 'SP-SUB-001';
      const cond = p.stock_qty === 0 ? 'UNSERVICEABLE' : (isQuarantineSample ? 'QUARANTINE' : 'SERVICEABLE');
      updSp.run(
        cond,
        `LOT-2026-${String(p.id).padStart(3, '0')}`,
        isQuarantineSample ? '' : `COC-AN-2026-${String(p.id).padStart(4, '0')}`,
        shelfLife,
        isQuarantineSample ? '' : 'Ir. Hendra Wijaya, M.T.',
        isQuarantineSample ? null : fmt(-30),
        p.id
      );
    }
  }

  // 3. Seed sample Task Card (As-Found / As-Left) & Test Equipment link on first maintenance log if empty
  const sampleLog = db.prepare("SELECT id, task_measurements_json FROM maintenance_logs WHERE work_order_no = 'WO-2026-0211' LIMIT 1").get();
  if (sampleLog && (!sampleLog.task_measurements_json || sampleLog.task_measurements_json === '[]')) {
    const tool1 = db.prepare("SELECT id, tool_code, name, serial_number, cert_number, next_cal_due FROM test_equipment WHERE tool_code = 'CAL-WIII-001'").get();
    const tool2 = db.prepare("SELECT id, tool_code, name, serial_number, cert_number, next_cal_due FROM test_equipment WHERE tool_code = 'CAL-WIII-002'").get();
    const toolsJson = JSON.stringify([tool1, tool2].filter(Boolean));
    const taskJson = JSON.stringify([
      { param: 'RF Carrier Output Power', unit: 'Watt', tolerance: '45 - 55 W', as_found: '49.6', as_left: '50.1', result: 'PASS' },
      { param: 'Antenna VSWR', unit: 'Ratio', tolerance: '<= 1.50', as_found: '1.18', as_left: '1.15', result: 'PASS' },
      { param: 'Frequency Stability Error', unit: 'Hz', tolerance: '+/- 100 Hz', as_found: '+18', as_left: '+12', result: 'PASS' },
      { param: 'DC Backup Supply Voltage', unit: 'V DC', tolerance: '26.5 - 28.5 V', as_found: '27.6', as_left: '27.6', result: 'PASS' },
    ]);
    db.prepare(`
      UPDATE maintenance_logs
      SET doc_reference = ?, tools_used_json = ?, task_measurements_json = ?
      WHERE id = ?
    `).run('AMM-RS-M3TR-4200 Rev. 4.1 / SOP-CNS-VHF-01', toolsJson, taskJson, sampleLog.id);
  }
}

function ensureAmoPhase3Defaults() {
  const today = new Date();
  const fmt = (daysOffset) => addDays(today, daysOffset);

  // 1. Seed NOTAM numbers on existing major outage/calibration logs (idempotent)
  db.prepare("UPDATE maintenance_logs SET notam_number = 'A2741/26 NOTAMN' WHERE work_order_no = 'WO-2026-0244' AND (notam_number IS NULL OR notam_number = '')").run();
  db.prepare("UPDATE maintenance_logs SET notam_number = 'A2809/26 NOTAMN' WHERE work_order_no = 'WO-DPS-2026-088' AND (notam_number IS NULL OR notam_number = '')").run();

  // 2. Seed realistic BKFP Flight Calibration / Ground Check records per ICAO Doc 8071 (idempotent)
  const fcCount = db.prepare('SELECT COUNT(*) c FROM flight_calibrations').get().c;
  if (fcCount === 0) {
    const findEq = (code) => db.prepare('SELECT id, branch_id FROM equipment WHERE code = ?').get(code);
    const insFc = db.prepare(`
      INSERT INTO flight_calibrations (
        branch_id, equipment_id, cal_type, cal_date, next_due_date, interval_days,
        aircraft_reg, inspector_agency, report_number, result, key_parameters, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const ilsCgk = findEq('NAV-ILS-001');
    if (ilsCgk) {
      insFc.run(ilsCgk.branch_id, ilsCgk.id, 'FLIGHT_CHECK', fmt(-55), fmt(125), 180, 'PK-CAC (King Air 350i)', 'Balai Kalibrasi Fasilitas Penerbangan (BKFP)', 'FC-BKFP-2026-WIII-014', 'UNRESTRICTED', 'LOC Align: 0.002 DDM | GP Angle: 3.00 deg | Width: 0.71 deg — CAT I PASS', 'Lulus penuh kategori I tanpa pembatasan sektor.');
    }
    const dvorCgk = findEq('NAV-DVOR-001');
    if (dvorCgk) {
      insFc.run(dvorCgk.branch_id, dvorCgk.id, 'FLIGHT_CHECK', fmt(-160), fmt(20), 180, 'PK-CAD (King Air 350i)', 'Balai Kalibrasi Fasilitas Penerbangan (BKFP)', 'FC-BKFP-2026-WIII-008', 'RESTRICTED', 'TX-1 Max Bearing Err: 0.7 deg | TX-2 Observasi pasca ganti MSG Board', 'Jatuh tempo flight check berkala H-20 — jadwalkan pesawat kalibrasi BKFP.');
    }
    const mssrCgk = findEq('SUR-MSSR-001');
    if (mssrCgk) {
      insFc.run(mssrCgk.branch_id, mssrCgk.id, 'GROUND_CHECK', fmt(-40), fmt(140), 180, 'Ground Target / Transponder Test', 'Tim Evaluasi Radar AirNav Pusat', 'GC-AN-2026-WIII-021', 'UNRESTRICTED', 'Range Accuracy: +/- 42m | Azimuth Err: 0.04 deg | Mode-S Reply: 99.4%', 'Verifikasi ground target & coverage pasca PM triwulanan.');
    }
    const ilsSub = findEq('SUB-NAV-ILS-001');
    if (ilsSub) {
      insFc.run(ilsSub.branch_id, ilsSub.id, 'FLIGHT_CHECK', fmt(-190), fmt(-10), 180, 'PK-CAC (King Air 350i)', 'Balai Kalibrasi Fasilitas Penerbangan (BKFP)', 'FC-BKFP-2026-WARR-009', 'UNRESTRICTED', 'LOC Align: 0.003 DDM | GP Angle: 3.01 deg | CAT I PASS', 'OVERDUE 10 hari — koordinasi jadwal penerbangan kalibrasi BKFP segera!');
    }
    const dvorDps = findEq('DPS-NAV-DVOR-001');
    if (dvorDps) {
      insFc.run(dvorDps.branch_id, dvorDps.id, 'SPECIAL_FC', fmt(-120), fmt(60), 180, 'PK-CAD (King Air 350i)', 'Balai Kalibrasi Fasilitas Penerbangan (BKFP)', 'FC-BKFP-2026-WADD-011', 'RESTRICTED', 'DVOR Unrestricted | DME 435 perlu Special Flight Check pasca perbaikan RF Driver', 'Wajib Special Flight Check setelah modul DME selesai diperbaiki.');
    }
  }

  // 3. Seed realistic QA Audit Findings (NCR & CAPA) across branches (idempotent)
  const ncrCount = db.prepare('SELECT COUNT(*) c FROM ncr_capa').get().c;
  if (ncrCount === 0) {
    const getBr = (code) => db.prepare('SELECT id FROM branches WHERE code = ?').get(code)?.id || 1;
    const findEqId = (code) => db.prepare('SELECT id FROM equipment WHERE code = ?').get(code)?.id || null;
    const insNcr = db.prepare(`
      INSERT INTO ncr_capa (
        branch_id, equipment_id, ncr_no, source, severity, title, finding_description,
        regulatory_ref, root_cause, corrective_action, preventive_action,
        pic_name, due_date, status, closed_by, closed_at, verification_notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    insNcr.run(
      getBr('WADD'),
      findEqId('DPS-NAV-DVOR-001'),
      'NCR-WADD-2026-001',
      'OCCURRENCE',
      'MAJOR',
      'Stok Spare RF Driver Board DME 435 Kosong Saat Gangguan Operasional',
      'Saat terjadi shutdown otomatis pada DME 435 Ngurah Rai (WO-DPS-2026-088), stok spare RF Driver Board di gudang cabang kosong sehingga memperpanjang durasi NOTAM.',
      'CASR Part 171.045 / ICAO Annex 10 Vol. I (Availability 99.9%)',
      'Reorder level spare part kritis DME belum memperhitungkan lead time pengadaan modul import 90 hari.',
      'Kirim pinjaman modul RF Driver dari Gudang Cadangan Pusat/JATSC untuk pemulihan segera DME BLI.',
      'Tetapkan stok minimum wajib = 1 unit per cabang utama & aktifkan notifikasi low-stock otomatis di SIPAL AirNav.',
      'I Made Surya Darma, S.T.',
      fmt(7),
      'IN_PROGRESS',
      '',
      null,
      ''
    );

    insNcr.run(
      getBr('WIII'),
      null,
      'NCR-WIII-2026-002',
      'INTERNAL_AUDIT',
      'MINOR',
      'Alat Ukur Insulation Tester (CAL-WIII-004) Melewati Batas Kalibrasi Tahunan',
      'Audit QA internal menemukan 1 unit Fluke 1507 (S/N FLK-1507-33104) melewati tanggal jatuh tempo kalibrasi selama 15 hari.',
      'CASR Part 145.109 / ISO 9001:2015 Klausul 7.1.5',
      'Jadwal pengiriman kalibrasi ke lab KAN tertunda karena pergantian vendor kalibrasi tahunan.',
      'Pasang tag OUT_OF_SERVICE / blokir otomatis di SIPAL AirNav dan kirim unit ke Lab Kalibrasi KAN.',
      'Aktifkan pemantauan H-30 di menu Alat Ukur & Kalibrasi setiap awal bulan oleh Koordinator Lab.',
      'Andi Pratama, A.Md.T.',
      fmt(14),
      'VERIFICATION',
      '',
      null,
      'Unit sudah diblokir di sistem & PO kalibrasi KAN telah diterbitkan; menunggu sertifikat baru.'
    );

    insNcr.run(
      getBr('WARR'),
      findEqId('SUB-NAV-ILS-001'),
      'NCR-WARR-2026-003',
      'DJPU_AUDIT',
      'OBSERVATION',
      'Standardisasi Pencatatan Parameter As-Found & As-Left pada PM Mingguan ILS',
      'Inspektur DJPU merekomendasikan pencatatan nilai ukur As-Found dan As-Left secara terstruktur beserta nomor sertifikat alat ukur pada setiap E-Logbook PM.',
      'CASR Part 171 / MOS 171 Pemeliharaan Navigasi',
      'Format log sebelumnya masih berupa catatan teks bebas tanpa kolom khusus As-Found/As-Left.',
      'Terapkan form Task Card As-Found/As-Left dan Traceability Alat Ukur di SIPAL AirNav untuk seluruh cabang.',
      'Wajibkan verifikasi kelengkapan Task Card sebelum Inspektor menerbitkan Sertifikat RTS.',
      'Agus Wahyudi, S.T.',
      fmt(-5),
      'CLOSED',
      'Ir. Budi Santoso, M.T.',
      fmt(-3) + ' 14:20:00',
      'Telah diverifikasi implementasinya di SIPAL AirNav Tahap 2 & sertifikat RTS PDF. Temuan dinyatakan CLOSED.'
    );
  }
}

function ensureAirNavOpsDefaults() {
  const today = new Date();
  const fmt = (daysOffset) => addDays(today, daysOffset);
  const getBr = (code) => db.prepare('SELECT id FROM branches WHERE code = ?').get(code)?.id || 1;
  const findEq = (code) => db.prepare('SELECT id, branch_id, code, name FROM equipment WHERE code = ?').get(code);

  // 1. Initialize Redundancy (Channel A/B), Firmware & Genset Hour Meter defaults (idempotent)
  const hasFw = db.prepare("SELECT COUNT(*) c FROM equipment WHERE firmware_version != ''").get().c;
  if (hasFw === 0) {
    db.prepare("UPDATE equipment SET redundancy_mode = 'DUAL_ACTIVE_STANDBY', channel_a_status = 'NORMAL', channel_b_status = 'STANDBY', active_channel = 'A', firmware_version = 'R&S-4200 v4.12' WHERE code = 'COM-VHF-001'").run();
    db.prepare("UPDATE equipment SET redundancy_mode = 'DUAL_ACTIVE_ACTIVE', channel_a_status = 'NORMAL', channel_b_status = 'NORMAL', active_channel = 'BOTH', firmware_version = 'VCS-3020X R7.4' WHERE code = 'COM-VCCS-001'").run();
    db.prepare("UPDATE equipment SET redundancy_mode = 'DUAL_ACTIVE_STANDBY', channel_a_status = 'NORMAL', channel_b_status = 'DEGRADED', active_channel = 'A', firmware_version = 'Selex-1150A v3.8' WHERE code = 'NAV-DVOR-001'").run();
    db.prepare("UPDATE equipment SET redundancy_mode = 'DUAL_ACTIVE_STANDBY', channel_a_status = 'NORMAL', channel_b_status = 'STANDBY', active_channel = 'A', firmware_version = 'Thales-420 v5.2' WHERE code = 'NAV-ILS-001'").run();
    db.prepare("UPDATE equipment SET redundancy_mode = 'DUAL_ACTIVE_STANDBY', channel_a_status = 'NORMAL', channel_b_status = 'FAULT', active_channel = 'A', firmware_version = 'Indra-MSSR v6.1' WHERE code = 'SUR-MSSR-001'").run();
    db.prepare("UPDATE equipment SET redundancy_mode = 'DUAL_ACTIVE_ACTIVE', channel_a_status = 'NORMAL', channel_b_status = 'NORMAL', active_channel = 'BOTH', firmware_version = 'TopSky-ATC v9.3.2' WHERE code = 'UPG-ATM-SYS-001'").run();
    db.prepare("UPDATE equipment SET redundancy_mode = 'DUAL_ACTIVE_STANDBY', channel_a_status = 'FAULT', channel_b_status = 'FAULT', active_channel = 'A', firmware_version = 'Thales-432/435 v4.9' WHERE code = 'DPS-NAV-DVOR-001'").run();
    // Genset hour meters (250-hour PM cycle!)
    db.prepare("UPDATE equipment SET redundancy_mode = 'SINGLE', channel_a_status = 'STANDBY', channel_b_status = 'NONE', active_channel = 'A', current_running_hours = 1482, service_interval_hours = 250, next_service_hours = 1500 WHERE code = 'SUP-GEN-001'").run();
    db.prepare("UPDATE equipment SET redundancy_mode = 'SINGLE', channel_a_status = 'STANDBY', channel_b_status = 'NONE', active_channel = 'A', current_running_hours = 910, service_interval_hours = 250, next_service_hours = 1000 WHERE code = 'DPS-SUP-GEN-001'").run();
  }

  // 2. Seed sample Config / Firmware Change logs
  const cfgCount = db.prepare('SELECT COUNT(*) c FROM config_changes').get().c;
  if (cfgCount === 0) {
    const insCfg = db.prepare(`
      INSERT INTO config_changes (branch_id, equipment_id, change_date, change_type, version_before, version_after, change_reason, rollback_plan, performed_by, approved_by, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const vccs = findEq('COM-VCCS-001');
    if (vccs) insCfg.run(vccs.branch_id, vccs.id, fmt(-35), 'SOFTWARE', 'VCS-3020X R7.2', 'VCS-3020X R7.4', 'Patch keamanan VoIP ED-137 & optimasi failover Switch A/B.', 'Backup image R7.2 tersimpan di Switch B & NAS lokal.', 'Andi Pratama, A.Md.T.', 'Ir. Hendra Wijaya, M.T.', 'Uji operasional 48 jam stabil.');
    const atm = findEq('UPG-ATM-SYS-001');
    if (atm) insCfg.run(atm.branch_id, atm.id, fmt(-18), 'PARAMETER', 'Adaptasi AIRAC 2610', 'Adaptasi AIRAC 2611', 'Pembaruan data waypoint & sektor FIR Ujung Pandang sesuai siklus AIRAC.', 'Snapshot adaptasi AIRAC 2610 siap di server standby.', 'Arifuddin, A.Md.T.', 'Rahmat Hidayat, S.T., M.M.', 'Aktif sesuai tanggal efektif AIRAC.');
  }

  // 3. Seed sample Shift Handovers (Daily Patrol Check + Serah Terima Shift)
  const shiftCount = db.prepare('SELECT COUNT(*) c FROM shift_handovers').get().c;
  if (shiftCount === 0) {
    const bCgk = getBr('WIII');
    const bDps = getBr('WADD');
    const insShift = db.prepare(`
      INSERT INTO shift_handovers (branch_id, shift_date, shift_name, outgoing_tech, incoming_tech, equipment_checks_json, facility_checks_json, outstanding_issues, notes, status, confirmed_by, confirmed_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insShift.run(
      bCgk, fmt(-1), 'MALAM', 'Andi Pratama, A.Md.T.', 'Budi Santoso, S.T.',
      JSON.stringify([
        { code: 'COM-VHF-001', name: 'VHF TWR 118.1 MHz', ch_a: 'MAIN OK', ch_b: 'STBY OK', status: 'NORMAL', note: 'TX 50W, VSWR 1.15' },
        { code: 'NAV-DVOR-001', name: 'DVOR/DME Main', ch_a: 'MAIN OK', ch_b: 'DEGRADED', status: 'DEGRADED', note: 'TX-2 observasi pasca MSG Board' },
        { code: 'SUR-MSSR-001', name: 'Radar MSSR', ch_a: 'MAINT', ch_b: 'FAULT', status: 'MAINTENANCE', note: 'Overhaul rotary joint (NOTAM A2741/26)' },
        { code: 'SUP-UPS-001', name: 'UPS 40 kVA CNS', ch_a: 'ONLINE 48%', ch_b: 'OK', status: 'NORMAL', note: '542V DC, backup 52 mnt' },
      ]),
      JSON.stringify({ shelter_temp: '21.5°C', ups_load: '48%', pln_status: 'NORMAL', genset_ready: 'AUTO READY (Solar 82%)', comm_link: 'FO + VSAT OK', alarm_panel: '1 Alarm MSSR Maint' }),
      'MSSR masih dalam overhaul rotary joint (ADS-B aktif sebagai primary). Pantau suhu TX-2 DVOR.',
      'Kondisi cuaca cerah, shift malam berjalan lancar.',
      'CONFIRMED', 'Budi Santoso, S.T.', fmt(0) + ' 07:05:00'
    );
    insShift.run(
      bDps, fmt(0), 'PAGI', 'Putu Mahendra, A.Md.T.', '',
      JSON.stringify([
        { code: 'DPS-NAV-DVOR-001', name: 'DVOR/DME BLI', ch_a: 'DVOR OK', ch_b: 'DME FAULT', status: 'FAULT', note: 'Menunggu kiriman RF Driver dari JATSC' },
        { code: 'DPS-COM-VCCS-001', name: 'VCCS Tower Bali', ch_a: 'OK', ch_b: 'OK', status: 'NORMAL', note: '18 CWP aktif lancar' },
      ]),
      JSON.stringify({ shelter_temp: '22.0°C', ups_load: '44%', pln_status: 'NORMAL', genset_ready: 'AUTO READY (Solar 76%)', comm_link: 'OK', alarm_panel: 'DME 435 Shutdown (NOTAM A2809/26)' }),
      'Koordinasi pengiriman pinjam-pakai RF Driver Board DME 435 dari Cabang JATSC.',
      'Menunggu serah terima shift Siang.',
      'HANDED_OVER', '', null
    );
  }

  // 4. Seed sample ATC Trouble Tickets
  const ttCount = db.prepare('SELECT COUNT(*) c FROM trouble_tickets').get().c;
  if (ttCount === 0) {
    const insTt = db.prepare(`
      INSERT INTO trouble_tickets (branch_id, equipment_id, ticket_no, reported_by, reporter_unit, priority, title, description, reported_at, responded_at, resolved_at, response_minutes, resolution_minutes, switchover_done, assigned_to, status, resolution_notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const vhf = findEq('COM-VHF-001');
    if (vhf) insTt.run(vhf.branch_id, vhf.id, 'TT-WIII-2026-001', 'Rina Kusuma (ATC Tower)', 'Tower Control CGK', 'HIGH', 'Audio RX Frekuensi 118.1 MHz Terdengar Noise Ringan', 'ATC melaporkan adanya squelch break intermiten pada posisi TWR-1 saat pesawat approach RWY 07R.', fmt(-2) + 'T14:10', fmt(-2) + 'T14:16', fmt(-2) + 'T14:55', 6, 45, 1, 'Andi Pratama, A.Md.T.', 'CLOSED', 'Dialihkan ke RX Standby (switch-over 6 menit), konektor N-type feeder dibersihkan & dikencangkan. ATC konfirmasi audio jernih.');
    const dme = findEq('DPS-NAV-DVOR-001');
    if (dme) insTt.run(dme.branch_id, dme.id, 'TT-WADD-2026-002', 'Nyoman Arta (APP Bali)', 'Approach Control Ngurah Rai', 'CRITICAL', 'Indikasi DME BLI Off / Tidak Terbaca di Pesawat', 'Beberapa pilot melaporkan jarak DME 116.2 MHz tidak muncul di cockpit.', fmt(-1) + 'T06:40', fmt(-1) + 'T06:45', null, 5, null, 0, 'Putu Mahendra, A.Md.T.', 'IN_REPAIR', 'NOTAM A2809/26 diterbitkan; menunggu modul RF Driver pinjaman dari JATSC.');
  }

  // 5. Seed sample RMA Module Repairs & Inter-Branch Part Transfer
  const rmaCount = db.prepare('SELECT COUNT(*) c FROM rma_repairs').get().c;
  if (rmaCount === 0) {
    const insRma = db.prepare(`
      INSERT INTO rma_repairs (branch_id, equipment_id, rma_no, part_name, part_number, serial_number, destination_type, destination_name, shipment_no, sent_date, estimated_return_date, repair_cost, status, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const dvor = findEq('NAV-DVOR-001');
    if (dvor) insRma.run(dvor.branch_id, dvor.id, 'RMA-WIII-2026-001', 'Modulation Signal Generator Board (MSG)', 'SLX-MSG-30HZ-04', 'SLX-MSG-2020-0118', 'WORKSHOP_YIA', 'Fasilitas Maintenance AirNav YIA (Workshop Pusat)', 'SJ-WIII-2026-0412', fmt(-38), fmt(12), 14500000, 'IN_REPAIR', 'Penggantian kapasitor presisi & alignment osilator 30Hz di Workshop YIA.');
    const mssr = findEq('SUR-MSSR-001');
    if (mssr) insRma.run(mssr.branch_id, mssr.id, 'RMA-WIII-2026-002', 'Rotary Joint Dual Channel L-Band', 'IND-RJ-MSSR-02', 'RJ-IND-2019-0041', 'VENDOR_OEM', 'PT. Indra Sistemas Indonesia (OEM)', 'AWB-88120491', fmt(-10), fmt(45), 28000000, 'RECEIVED_AT_VENDOR', 'Overhaul seal & bearing presisi di bengkel OEM.');
  }

  const trfCount = db.prepare('SELECT COUNT(*) c FROM part_transfers').get().c;
  if (trfCount === 0) {
    const bCgk = getBr('WIII');
    const bDps = getBr('WADD');
    const spMsg = db.prepare("SELECT id, name, part_number, unit FROM spare_parts WHERE branch_id = ? LIMIT 1").get(bCgk);
    db.prepare(`
      INSERT INTO part_transfers (transfer_no, from_branch_id, to_branch_id, spare_part_id, part_name, part_number, quantity, unit, transfer_type, urgency, shipment_no, requested_by, approved_by, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'PINJAM_PAKAI', 'EMERGENCY', 'CARGO-GA-2026-881', 'Putu Mahendra, A.Md.T.', 'Ir. Hendra Wijaya, M.T.', 'APPROVED_SHIPPED', 'Pinjam-pakai darurat untuk pemulihan segera fasilitas navigasi Cabang Denpasar.')
    `).run('TRF-2026-001', bCgk, bDps, spMsg?.id || null, spMsg?.name || 'RF Driver Board DME 435', spMsg?.part_number || 'THL-DME-RFDRV-02', spMsg?.unit || 'Modul');
  }

  // 6. Seed sample Genset Hour Meter & Fuel logs
  const hmCount = db.prepare('SELECT COUNT(*) c FROM hour_meter_logs').get().c;
  if (hmCount === 0) {
    const insHm = db.prepare(`
      INSERT INTO hour_meter_logs (branch_id, equipment_id, recorded_at, running_hours, hours_delta, fuel_level_pct, fuel_added_liters, recorded_by, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const gen1 = findEq('SUP-GEN-001');
    if (gen1) {
      insHm.run(gen1.branch_id, gen1.id, fmt(-14) + 'T09:00', 1468, 8, 70, 0, 'Andi Pratama, A.Md.T.', 'Warming-up mingguan & uji AMF 30 menit.');
      insHm.run(gen1.branch_id, gen1.id, fmt(-2) + 'T09:30', 1482, 14, 82, 200, 'Andi Pratama, A.Md.T.', 'Backup pemeliharaan gardu PLN 2 jam + isi solar 200L. Mendekati servis 1500 jam (sisa 18 jam)!');
    }
    const gen2 = findEq('DPS-SUP-GEN-001');
    if (gen2) {
      insHm.run(gen2.branch_id, gen2.id, fmt(-5) + 'T08:15', 910, 6, 76, 0, 'Putu Mahendra, A.Md.T.', 'Warming-up mingguan lancar, tekanan oli 4.8 Bar.');
    }
  }
}

/**
 * Ensures the official AirNav HQ Central Warehouse ("HQ") exists with national buffer spare parts.
 */
function ensureCentralWarehouse() {
  let hq = db.prepare("SELECT id, code FROM branches WHERE is_central_warehouse = 1 OR code = 'HQ' LIMIT 1").get();
  if (!hq) {
    const info = db
      .prepare(`
        INSERT INTO branches (code, name, region, address, phone, email, manager_name, is_active, is_central_warehouse)
        VALUES ('HQ', 'Gudang & Workshop Pusat AirNav', 'Kantor Pusat (Tangerang / YIA)', 'Gedung Kantor Pusat Perum LPPNPI (AirNav Indonesia), Jl. Ir. H. Juanda No. 1, Tangerang', '021-55915000', 'logistik.pusat@airnavindonesia.co.id', 'VP Logistik & Pemeliharaan Pusat', 1, 1)
      `)
      .run();
    hq = { id: Number(info.lastInsertRowid), code: 'HQ' };
  } else {
    db.prepare('UPDATE branches SET is_central_warehouse = 1 WHERE id = ?').run(hq.id);
  }

  const hqPartCount = db.prepare('SELECT COUNT(*) c FROM spare_parts WHERE branch_id = ?').get(hq.id).c;
  if (hqPartCount === 0) {
    const fmt = (offsetDays) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
    const insPart = db.prepare(`
      INSERT OR IGNORE INTO spare_parts (
        branch_id, part_code, part_number, name, category, brand, compatible_equipment,
        storage_location, stock_qty, min_stock, unit, unit_price,
        expected_life_days, reminder_before_days, durability_notes, notes,
        amo_condition, batch_lot_no, coc_number, shelf_life_until, incoming_inspected_by, incoming_inspected_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
    `);
    const insMov = db.prepare(`
      INSERT INTO stock_movements (spare_part_id, movement_type, quantity, reference_type, notes, created_by)
      VALUES (?, 'IN', ?, 'INITIAL', 'Stok buffer nasional Gudang Pusat AirNav', 1)
    `);

    const seedHqParts = [
      [
        'HQ-PA-VHF4200', 'RS-4200-PA50W', 'Power Amplifier Module 50W VHF R&S 4200 (Buffer Nasional)', 'COM',
        'Rohde & Schwarz', 'VHF Air-Ground R&S Series 4200 (Seluruh Cabang)', 'Gudang Pusat Rak A-01',
        4, 2, 'Modul', 48500000, 1825, 60, 'Modul PA siap kirim darurat bila cabang mengalami NOTAM VHF.',
        'Stok Buffer Strategis Kantor Pusat', 'SERVICEABLE', 'HQ-LOT-2026-01', 'EASA-F1-RS-2026-411', '',
      ],
      [
        'HQ-PSU-DVOR432', 'THL-DVOR-PSU28V', 'DC Power Supply Unit 28V DVOR/DME Thales 432', 'NAV',
        'Thales ATM', 'DVOR 432 / DME 435 Nasional', 'Gudang Pusat Rak B-03',
        3, 1, 'Modul', 36000000, 1460, 60, 'Unit PSU siap distribusi/pinjam-pakai antar cabang.',
        'Stok Buffer Navigasi Pusat', 'SERVICEABLE', 'HQ-LOT-2026-02', 'COC-THL-2026-209', '',
      ],
      [
        'HQ-BATT-100AH', 'PAN-LC-P12100ST-HQ', 'Baterai VRLA 12V 100Ah Buffer Nasional UPS/Shelter', 'SUP',
        'Panasonic', 'UPS 10-40 kVA & Rectifier Shelter CNS', 'Gudang Pusat Zona Power C-01',
        16, 6, 'Unit', 3450000, 1095, 60, 'Pantau shelf-life gudang; lakukan recharge berkala tiap 6 bulan.',
        'Stok Buffer Power Kantor Pusat', 'SERVICEABLE', 'HQ-LOT-2026-03', 'COC-PAN-2026-772', fmt(320),
      ],
      [
        'HQ-FAN-MSSR', 'EBM-W2E250-HQ', 'High-Flow Blower Fan Cabinet Radar MSSR/PSR', 'SUR',
        'ebm-papst', 'Indra MSSR / Thales RSM970S', 'Gudang Pusat Rak D-02',
        5, 2, 'Unit', 4200000, 730, 45, 'Stok cadangan cepat untuk shelter radar regional.',
        'Menunggu verifikasi fisik & CoC oleh QA Pusat', 'QUARANTINE', 'HQ-LOT-2026-04', 'COC-EBM-2026-091', '',
      ],
    ];

    for (const p of seedHqParts) {
      const info = insPart.run(hq.id, ...p, p[16] === 'SERVICEABLE' ? 'Ir. Hendra Wijaya, M.T.' : '');
      if (info.changes > 0) {
        insMov.run(Number(info.lastInsertRowid), p[7]);
      }
    }
  }
}

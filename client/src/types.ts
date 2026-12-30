export type Role = 'hq_admin' | 'hq_viewer' | 'branch_admin' | 'branch_lead' | 'technician' | 'viewer';
export type EquipmentCategory = 'COM' | 'NAV' | 'SUR' | 'ATM' | 'SUP';
export type EquipmentStatus = 'NORMAL' | 'DEGRADED' | 'MAINTENANCE' | 'FAULT' | 'DECOMMISSIONED';
export type MaintenanceType = 'PREVENTIVE' | 'CORRECTIVE' | 'CALIBRATION' | 'INSPECTION' | 'INSTALLATION';
export type PartReason = 'RUSAK' | 'UMUR_PAKAI' | 'PREVENTIVE' | 'UPGRADE' | 'LAINNYA';
export type PartDisposition = 'SCRAP' | 'KIRIM_REPAIR' | 'KALIBRASI' | 'DISIMPAN';
export type FrequencyType = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUAL' | 'ANNUAL' | 'CUSTOM';
export type DocType = 'FOTO_ALAT' | 'FOTO_KERUSAKAN' | 'FOTO_PERBAIKAN' | 'BERITA_ACARA' | 'MANUAL' | 'KALIBRASI' | 'LAINNYA';
export type AmoStatus = 'OPEN' | 'PENDING_INSPECTION' | 'RELEASED' | 'REJECTED';
export type AtsepComplianceStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'NO_LICENSE';
export type PartAmoCondition = 'SERVICEABLE' | 'QUARANTINE' | 'UNSERVICEABLE';
export type ToolCategory = 'RF' | 'POWER' | 'OPTICAL' | 'AUDIO' | 'GENERAL';
export type ToolCalStatus = 'VALID' | 'DUE_SOON' | 'EXPIRED' | 'IN_CALIBRATION' | 'OUT_OF_SERVICE';

export interface ToolUsedSnapshot {
  id: number;
  tool_code: string;
  name: string;
  serial_number: string;
  cert_number: string;
  next_cal_due: string;
}

export interface TaskMeasurementRow {
  param: string;
  unit: string;
  tolerance: string;
  as_found: string;
  as_left: string;
  result: 'PASS' | 'FAIL' | 'NA';
}

export interface TestEquipment {
  id: number;
  branch_id?: number | null;
  branch_code?: string;
  branch_name?: string;
  tool_code: string;
  name: string;
  category: ToolCategory;
  brand: string;
  model: string;
  serial_number: string;
  location: string;
  calibration_lab: string;
  cert_number: string;
  last_cal_date: string | null;
  next_cal_due: string | null;
  status: 'ACTIVE' | 'IN_CALIBRATION' | 'OUT_OF_SERVICE';
  notes: string;
  cal_status: ToolCalStatus;
  cal_days_remaining: number | null;
}

export interface Branch {
  id: number;
  code: string;
  name: string;
  region: string;
  address: string;
  phone: string;
  email: string;
  manager_name: string;
  is_active: number;
  is_central_warehouse?: number;
  created_at?: string;
  equipment_total?: number;
  equipment_normal?: number;
  equipment_fault?: number;
  equipment_attention?: number;
  availability_pct?: number;
  spare_part_types?: number;
  spare_part_units?: number;
  user_count?: number;
  pm_overdue?: number;
  low_stock_count?: number;
}

export interface User {
  id: number;
  username: string;
  full_name: string;
  nip: string;
  role: Role;
  branch_id?: number | null;
  branch_code?: string | null;
  branch_name?: string | null;
  branch_region?: string | null;
  is_hq?: boolean;
  unit: string;
  atsep_license_no?: string;
  atsep_ratings?: string;
  atsep_valid_until?: string;
  inspector_auth?: number;
  is_active?: number;
  created_at?: string;
}

export interface AppSettings {
  org_name?: string;
  branch_name?: string;
  branch_code?: string;
  company_address?: string;
  company_phone?: string;
  company_email?: string;
  company_website?: string;
  company_profile?: string;
  company_logo?: string;
  company_profile_doc?: string;
  company_profile_doc_name?: string;
  hide_demo_accounts?: boolean;
}

export interface Equipment {
  id: number;
  branch_id?: number | null;
  branch_code?: string;
  branch_name?: string;
  code: string;
  name: string;
  category: EquipmentCategory;
  sub_category: string;
  brand: string;
  model: string;
  serial_number: string;
  asset_number: string;
  location: string;
  unit_branch: string;
  status: EquipmentStatus;
  purchase_date: string | null;
  purchase_price: number;
  vendor: string;
  po_number: string;
  warranty_until: string | null;
  install_date: string | null;
  commissioning_date: string | null;
  ba_install_number: string;
  expected_life_years: number;
  frequency: string;
  power_rating: string;
  specs_notes: string;
  redundancy_mode?: 'SINGLE' | 'DUAL_ACTIVE_STANDBY' | 'DUAL_ACTIVE_ACTIVE';
  channel_a_status?: 'NORMAL' | 'STANDBY' | 'DEGRADED' | 'FAULT';
  channel_b_status?: 'NORMAL' | 'STANDBY' | 'DEGRADED' | 'FAULT' | 'NONE';
  active_channel?: 'A' | 'B' | 'BOTH';
  firmware_version?: string;
  current_running_hours?: number;
  service_interval_hours?: number;
  next_service_hours?: number;
  created_at: string;
  updated_at: string;
  maintenance_count?: number;
  replacement_count?: number;
  last_maintenance_date?: string | null;
  next_pm_date?: string | null;
}

export interface MaintenanceLog {
  id: number;
  equipment_id: number;
  schedule_id: number | null;
  work_order_no: string;
  type: MaintenanceType;
  title: string;
  start_date: string;
  end_date: string | null;
  downtime_minutes: number;
  symptoms: string;
  root_cause: string;
  actions_taken: string;
  measurements: string;
  condition_before: string;
  condition_after: string;
  technician_name: string;
  supervisor_name: string;
  cost: number;
  notes: string;
  created_at: string;
  equipment_code?: string;
  equipment_name?: string;
  equipment_category?: EquipmentCategory;
  equipment_location?: string;
  branch_code?: string;
  branch_name?: string;
  parts_replaced_count?: number;
  attachments_count?: number;
  replaced_parts?: Partial<PartReplacement>[];
  amo_status?: AmoStatus;
  rts_cert_no?: string;
  technician_user_id?: number | null;
  technician_license_no?: string;
  inspector_user_id?: number | null;
  inspector_name?: string;
  inspector_license_no?: string;
  inspected_at?: string | null;
  inspection_notes?: string;
  is_locked?: number;
  created_by?: number | null;
  doc_reference?: string;
  notam_number?: string;
  tools_used?: ToolUsedSnapshot[];
  task_measurements?: TaskMeasurementRow[];
}

export interface SparePart {
  id: number;
  branch_id?: number | null;
  branch_code?: string;
  branch_name?: string;
  part_code: string;
  part_number: string;
  name: string;
  category: EquipmentCategory | 'GENERAL';
  brand: string;
  compatible_equipment: string;
  storage_location: string;
  stock_qty: number;
  min_stock: number;
  unit: string;
  unit_price: number;
  expected_life_days?: number;
  reminder_before_days?: number;
  durability_notes?: string;
  amo_condition?: PartAmoCondition;
  batch_lot_no?: string;
  coc_number?: string;
  shelf_life_until?: string;
  shelf_life_status?: 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'NONE';
  shelf_life_days_remaining?: number | null;
  incoming_inspected_by?: string;
  incoming_inspected_at?: string | null;
  notes: string;
  updated_at: string;
  usage_count?: number;
}

export type DurabilityStatus = 'EXPIRED' | 'REMINDER' | 'HEALTHY' | 'UNTRACKED' | 'REPLACED';

export interface PartReplacement {
  id: number;
  equipment_id: number;
  maintenance_id: number | null;
  spare_part_id: number | null;
  replacement_date: string;
  part_name: string;
  part_brand?: string;
  part_number: string;
  quantity: number;
  unit: string;
  old_serial_number: string;
  new_serial_number: string;
  reason: PartReason;
  old_part_disposition: PartDisposition;
  unit_cost: number;
  expected_life_days?: number;
  reminder_before_days?: number;
  durability_notes?: string;
  next_service_due?: string | null;
  is_active_installed?: number;
  days_used?: number | null;
  days_remaining?: number | null;
  usage_pct?: number | null;
  durability_status?: DurabilityStatus;
  technician_name: string;
  notes: string;
  created_at: string;
  equipment_code?: string;
  equipment_name?: string;
  equipment_category?: EquipmentCategory;
  equipment_location?: string;
  branch_code?: string;
  branch_name?: string;
  spare_part_code?: string;
  maintenance_wo?: string;
}

export interface PmSchedule {
  id: number;
  equipment_id: number;
  title: string;
  frequency_type: FrequencyType;
  interval_days: number;
  checklist: string[];
  last_done_date: string | null;
  next_due_date: string;
  assigned_to: string;
  is_active: number;
  notes: string;
  equipment_code?: string;
  equipment_name?: string;
  equipment_category?: EquipmentCategory;
  equipment_location?: string;
  equipment_status?: EquipmentStatus;
  branch_code?: string;
  branch_name?: string;
  due_status?: 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK' | 'INACTIVE';
}

export interface Attachment {
  id: number;
  equipment_id: number;
  maintenance_id: number | null;
  doc_type: DocType;
  title: string;
  original_name: string;
  stored_name: string;
  mime_type: string;
  file_size: number;
  uploaded_by_name?: string;
  uploaded_at: string;
}

export interface TimelineItem {
  id: string;
  date: string;
  kind: 'PURCHASE' | 'INSTALL' | 'COMMISSIONING' | 'MAINTENANCE' | 'PART_REPLACEMENT';
  subkind?: string;
  title: string;
  subtitle: string;
  details: string;
  meta?: {
    condition_before?: string;
    condition_after?: string;
    downtime_minutes?: number;
    measurements?: string;
  };
  ref_id?: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  total_pages: number;
  low_total?: number;
  alert_total?: number;
  counts?: {
    all: number;
    overdue: number;
    due_soon: number;
    on_track: number;
  };
  amo_counts?: {
    open: number;
    pending_inspection: number;
    released: number;
    rejected: number;
  };
  amo_summary?: {
    serviceable: number;
    quarantine: number;
    unserviceable: number;
    shelf_alert: number;
  };
}

export interface AuditLog {
  id: number;
  created_at: string;
  branch_id: number | null;
  branch_code: string;
  user_id: number | null;
  username: string;
  user_full_name: string;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  entity_code: string;
  summary: string;
  before_json: string;
  after_json: string;
  ip_address: string;
}

export interface AtsepPersonnelItem extends User {
  ratings_list: string[];
  atsep_status: AtsepComplianceStatus;
  days_remaining: number | null;
}

export interface FlightCalibration {
  id: number;
  branch_id?: number | null;
  branch_code?: string;
  branch_name?: string;
  equipment_id: number;
  equipment_code?: string;
  equipment_name?: string;
  equipment_category?: EquipmentCategory;
  equipment_location?: string;
  cal_type: 'FLIGHT_CHECK' | 'GROUND_CHECK' | 'COMMISSIONING_FC' | 'SPECIAL_FC';
  cal_date: string;
  next_due_date: string;
  interval_days: number;
  aircraft_reg: string;
  inspector_agency: string;
  report_number: string;
  result: 'UNRESTRICTED' | 'RESTRICTED' | 'UNUSABLE';
  key_parameters: string;
  notes: string;
  days_remaining: number | null;
  due_status: 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK';
}

export interface NcrCapaItem {
  id: number;
  branch_id?: number | null;
  branch_code?: string;
  branch_name?: string;
  equipment_id?: number | null;
  equipment_code?: string;
  equipment_name?: string;
  ncr_no: string;
  source: 'INTERNAL_AUDIT' | 'DJPU_AUDIT' | 'OCCURRENCE' | 'INSPECTION' | 'SMS_HAZARD';
  severity: 'MAJOR' | 'MINOR' | 'OBSERVATION';
  title: string;
  finding_description: string;
  regulatory_ref: string;
  root_cause: string;
  corrective_action: string;
  preventive_action: string;
  pic_name: string;
  due_date: string | null;
  status: 'OPEN' | 'IN_PROGRESS' | 'VERIFICATION' | 'CLOSED';
  closed_by: string;
  closed_at: string | null;
  verification_notes: string;
  days_remaining: number | null;
  is_overdue: boolean;
}

export interface ConfigChangeLog {
  id: number;
  equipment_id: number;
  change_date: string;
  change_type: 'FIRMWARE' | 'SOFTWARE' | 'PARAMETER' | 'HARDWARE_MOD';
  version_before: string;
  version_after: string;
  change_reason: string;
  rollback_plan: string;
  performed_by: string;
  approved_by: string;
  notes: string;
}

export interface ShiftHandover {
  id: number;
  branch_id?: number | null;
  branch_code?: string;
  branch_name?: string;
  shift_date: string;
  shift_name: 'PAGI' | 'SIANG' | 'MALAM';
  outgoing_tech: string;
  incoming_tech: string;
  equipment_checks: { code: string; name: string; ch_a: string; ch_b: string; status: string; note: string }[];
  facility_checks: Record<string, string>;
  outstanding_issues: string;
  notes: string;
  status: 'DRAFT' | 'HANDED_OVER' | 'CONFIRMED';
  confirmed_by: string;
  confirmed_at: string | null;
}

export interface TroubleTicket {
  id: number;
  branch_id?: number | null;
  branch_code?: string;
  branch_name?: string;
  equipment_id?: number | null;
  equipment_code?: string;
  equipment_name?: string;
  ticket_no: string;
  reported_by: string;
  reporter_unit: string;
  priority: 'CRITICAL' | 'HIGH' | 'NORMAL';
  title: string;
  description: string;
  reported_at: string;
  responded_at: string | null;
  resolved_at: string | null;
  response_minutes: number | null;
  resolution_minutes: number | null;
  switchover_done: number;
  linked_maintenance_id: number | null;
  linked_wo_no?: string;
  assigned_to: string;
  status: 'OPEN' | 'RESPONDED' | 'IN_REPAIR' | 'RESOLVED' | 'CLOSED';
  resolution_notes: string;
}

export interface RmaRepair {
  id: number;
  branch_id?: number | null;
  branch_code?: string;
  equipment_id?: number | null;
  equipment_code?: string;
  equipment_name?: string;
  rma_no: string;
  part_name: string;
  part_number: string;
  serial_number: string;
  destination_type: 'WORKSHOP_YIA' | 'VENDOR_OEM' | 'LAB_KALIBRASI';
  destination_name: string;
  shipment_no: string;
  sent_date: string;
  estimated_return_date: string | null;
  returned_date: string | null;
  repair_cost: number;
  status: 'SENT' | 'RECEIVED_AT_VENDOR' | 'IN_REPAIR' | 'RETURNED' | 'COMPLETED_SERVICEABLE' | 'BER_SCRAP';
  notes: string;
}

export interface PartTransfer {
  id: number;
  transfer_no: string;
  from_branch_id: number;
  to_branch_id: number;
  from_branch_code?: string;
  from_branch_name?: string;
  to_branch_code?: string;
  to_branch_name?: string;
  spare_part_id?: number | null;
  part_name: string;
  part_number: string;
  quantity: number;
  unit: string;
  transfer_type: 'PINJAM_PAKAI' | 'MUTASI_PERMANEN';
  urgency: 'EMERGENCY' | 'NORMAL';
  shipment_no: string;
  requested_by: string;
  approved_by: string;
  received_by: string;
  status: 'REQUESTED' | 'APPROVED_SHIPPED' | 'RECEIVED' | 'RETURNED' | 'REJECTED';
  notes: string;
  created_at: string;
}

export interface HourMeterEquipment {
  id: number;
  code: string;
  name: string;
  category: EquipmentCategory;
  branch_code?: string;
  location: string;
  current_running_hours: number;
  service_interval_hours: number;
  next_service_hours: number;
  hours_remaining: number | null;
  hm_status: 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK' | 'UNTRACKED';
}

export interface HourMeterLog {
  id: number;
  equipment_id: number;
  equipment_code?: string;
  equipment_name?: string;
  branch_code?: string;
  recorded_at: string;
  running_hours: number;
  hours_delta: number;
  fuel_level_pct: number | null;
  fuel_added_liters: number;
  recorded_by: string;
  notes: string;
}

export interface EquipmentOption {
  id: number;
  code: string;
  name: string;
  category: EquipmentCategory;
  location: string;
  status: EquipmentStatus;
  branch_id?: number;
  branch_code?: string;
}

export interface EquipmentDetailResponse {
  equipment: Equipment;
  maintenance: MaintenanceLog[];
  replacements: PartReplacement[];
  schedules: PmSchedule[];
  attachments: Attachment[];
  config_changes?: ConfigChangeLog[];
  timeline: TimelineItem[];
  summary: {
    maintenance_count: number;
    replacement_count: number;
    attachment_count: number;
    total_downtime_minutes: number;
    total_maintenance_cost: number;
  };
}

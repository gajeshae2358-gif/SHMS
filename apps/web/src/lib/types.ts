export interface VitalReading {
  id: string;
  metric: string;
  value: number | { systolic: number; diastolic: number };
  unit: string;
  measured_at: string;
  source_type: string;
  status: "normal" | "at_risk" | "critical" | "insufficient_data";
  status_message?: string;
}

export interface VitalSummary {
  vitals: Record<string, VitalReading>;
  open_alerts_count: number;
  freshness: string;
  date: string;
}

export interface TrendPoint {
  measured_at: string;
  value: number | { systolic: number; diastolic: number };
  source_type: string;
}

export interface MetricTrend {
  metric: string;
  period: string;
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  direction: "up" | "down" | "stable";
  points: TrendPoint[];
}

export interface MedicationItem {
  id: string;
  name: string;
  strength: string;
  form: string;
  time: string;
  status: "taken" | "due" | "missed";
  acted_at?: string;
}

export interface MealItem {
  id: string;
  name: string;
  meal_type: string;
  time: string;
  calories: number;
  carbs_g: number;
  protein_g: number;
  fat_g: number;
}

export interface EmergencyContact {
  id: string;
  name: string;
  phone: string;
  relationship: string;
  priority: number;
}

export interface DevicePermission {
  metric_code: string;
  granted: boolean;
  updated_at?: string | null;
}

export interface SyncRunItem {
  id: string;
  trigger: string;
  started_at: string | null;
  finished_at: string | null;
  accepted: number;
  duplicates: number;
  rejected: number;
  error_code?: string | null;
}

export interface DeviceCapabilities {
  route: string;
  adapter: string;
  supported_metrics: string[];
  unsupported_metrics: string[];
  ble_service_uuids?: string[];
  requires_companion_app?: boolean;
  companion_apps?: string[];
  oauth_required?: boolean;
  oauth_configured?: boolean;
  integration_notes?: string;
}

export interface DeviceItem {
  id: string;
  user_id: string;
  registry_id?: string | null;
  display_name: string;
  brand?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  platform?: string | null;
  route: string;
  priority: number;
  status: "connected" | "syncing" | "disconnected" | "error" | string;
  connection_status: string;
  permission_status: "granted" | "partial" | "none" | string;
  last_sync_at?: string | null;
  removed_at?: string | null;
  companion_app?: string | null;
  ble_device_id?: string | null;
  ble_services?: string[];
  supported_metrics: string[];
  unsupported_metrics: string[];
  capabilities: DeviceCapabilities;
  permissions: DevicePermission[];
  latest_sync_run?: SyncRunItem | null;
  sync_runs?: SyncRunItem[];
}

export interface DeviceCatalogItem {
  id?: string | null;
  brand: string;
  model: string;
  platform: string;
  route: string;
  support_level: "supported" | "partial" | "unsupported" | "unverified" | string;
  metrics: string[];
  supported_metrics: string[];
  unsupported_metrics: string[];
  companion_apps: string[];
  requires_companion_app: boolean;
  ble_service_uuids: string[];
  limitations: string;
  evidence?: string | null;
}

export interface CompatibilityCheckResult {
  id?: string | null;
  brand: string;
  model: string;
  platform: string;
  route: string;
  support_level: string;
  metrics: string[];
  supported_metrics: string[];
  unsupported_metrics: string[];
  companion_apps: string[];
  requires_companion_app: boolean;
  limitations: string;
  evidence?: string | null;
}

export interface DeviceSyncBatchResult {
  sync_run_id: string;
  accepted: number;
  duplicates: number;
  rejected: Array<{ index: number; metric: string; reason: string; message?: string }>;
  alerts_triggered: number;
  open_alerts_count: number;
  device_status: string;
  last_sync_at: string;
  idempotent_replay?: boolean;
}

export interface ReportItem {
  id: string;
  kind: "daily" | "weekly" | "monthly" | string;
  period_start: string;
  period_end: string;
  language: string;
  completeness?: {
    bp_days?: number;
    hr_samples?: number;
    adherence_pct?: number;
    status?: string;
  } | null;
  created_at: string;
}

export interface ReportShareResult {
  share_token: string;
  share_url: string;
  expires_at: string;
  message: string;
}

export interface MedicationScheduleRecord {
  id: string;
  dose_text: string;
  times_local: string[];
  days_of_week: number[];
}

export interface MedicationRecord {
  id: string;
  name: string;
  strength_text?: string | null;
  form?: string | null;
  quantity_on_hand?: number | null;
  active: boolean;
  schedules: MedicationScheduleRecord[];
}

export interface DoseEventItem {
  id: string;
  medication_name: string;
  strength?: string | null;
  form?: string | null;
  due_at: string;
  status: "pending" | "taken" | "skipped" | "missed" | string;
  acted_at?: string | null;
  reason?: string | null;
}

export interface MedicationAdherence {
  period: string;
  adherence_rate: number;
  taken: number;
  skipped: number;
  missed: number;
  total_doses: number;
}

export interface UserSettingsData {
  language: string;
  theme: string;
  font_scale: number;
  high_contrast: boolean;
  simple_mode: boolean;
  units?: Record<string, string>;
}

export interface DataExportJob {
  job_id: string;
  status: string;
  estimated_completion_minutes: number;
  download_url?: string;
}

export interface FoodCatalogItem {
  id: string;
  name: string;
  source: string;
  per_100g: {
    kcal?: number;
    protein_g?: number;
    carbs_g?: number;
    fat_g?: number;
    fiber_g?: number;
  };
}

export interface PlatformStatus {
  status: string;
  database: string;
  dialect?: string;
  api_version?: string;
  environment?: string;
}

export interface DeviceHealthReading {
  id: string;
  metric: string;
  value: number | { systolic: number; diastolic: number };
  unit: string;
  source_type: string;
  quality?: string | null;
  origin_app?: string | null;
  measured_at: string;
}


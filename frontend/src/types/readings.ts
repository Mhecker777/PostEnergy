import type {
  EfficiencyClass,
  OfficeStatus,
  ResourceType,
  TaskStatus,
  TaskTypeCode,
} from "@/lib/labels";

export interface OfficeSelectOption {
  id: number;
  postal_code: string;
  name: string;
  region_id: number;
  region_name: string;
  address: string;
  efficiency_class: EfficiencyClass;
  status: OfficeStatus;
}

export interface MyOfficeDetail {
  id: number;
  postal_code: string;
  name: string;
  region_id: number;
  region_name: string;
  office_type_code: string;
  address: string;
  area_m2: number;
  work_schedule: string;
  heating_type: string;
  manager_name: string | null;
  engineer_name: string | null;
  efficiency_class: EfficiencyClass;
  status: OfficeStatus;
  is_safety_alert: boolean;
  open_anomalies_count: number;
  latest_kpis: {
    period_year: number;
    period_month: number;
    cost_rub_month: number;
    cost_per_m2: number;
    cost_per_visitor: number;
    potential_saving_rub_month: number;
  };
}

export type MeterVerificationStatus = "ok" | "due_soon" | "overdue";

export interface MeterItem {
  id: number;
  post_office_id: number;
  resource_type: ResourceType | string;
  serial_number: string;
  unit: string;
  installed_at: string;
  verification_interval_months: number;
  next_verification_date: string;
  is_active: boolean;
  last_reading_value: number | null;
  last_reading_date: string | null;
  days_to_verification: number;
  verification_status: MeterVerificationStatus;
}

export type ReadingSource = "manual" | "csv" | "photo_ai" | "seed";

export interface ReadingItem {
  id: number;
  meter_id: number;
  post_office_id: number;
  postal_code: string | null;
  post_office_name: string | null;
  resource_type: string | null;
  unit: string | null;
  period_year: number;
  period_month: number;
  reading_date: string;
  value_cumulative: number;
  consumption: number;
  cost_rub: number;
  is_counter_reset: boolean;
  validation_status: string;
  validation_note: string | null;
  source: string;
  created_at: string;
}

export interface ReadingListResponse {
  items: ReadingItem[];
  total: number;
}

export interface ReadingCreatePayload {
  meter_id: number;
  period_year: number;
  period_month: number;
  reading_date: string;
  value_cumulative: number;
  is_counter_reset: boolean;
  confirm_anomaly: boolean;
  validation_note: string | null;
  source: ReadingSource;
}

export interface RecalculatedAnomaly {
  id: number;
  post_office_id: number;
  resource_type: string;
  period_year: number;
  period_month: number;
  anomaly_type: string;
  severity: string;
  is_safety_alert: boolean;
  deviation_pct: number;
  overpay_rub_month: number;
  explanation_text: string;
  norm_ref: string;
  status: string;
}

export interface ReadingCreateResponse {
  reading: ReadingItem;
  recalculated_anomalies: RecalculatedAnomaly[];
}

export interface PossibleTypoDetail {
  code: string;
  message: string;
  calculated_consumption: number | null;
  avg_6m: number | null;
}

export interface OcrDetectedMeter {
  label: string;
  resource_type: string;
  recognized_value: number;
  confidence: number;
  raw_text: string;
}

export interface OcrPhotoResponse {
  recognized_value: number;
  confidence: number;
  raw_text: string;
  mode: "llm" | "fallback";
  meters?: OcrDetectedMeter[];
}

export interface ImportPreviewValidRow {
  row: number;
  post_office_id: number;
  postal_code: string;
  meter_id: number;
  resource_type: string;
  period_year: number;
  period_month: number;
  reading_date: string;
  value_cumulative: number;
  calculated_consumption: number;
  estimated_cost_rub: number;
  is_counter_reset: boolean;
  confirm_anomaly: boolean;
  validation_note: string | null;
  warning: string | null;
}

export interface ImportPreviewErrorRow {
  row: number;
  errors: string[];
  raw: Record<string, string>;
}

export interface ImportPreviewResponse {
  valid_rows: ImportPreviewValidRow[];
  error_rows: ImportPreviewErrorRow[];
  preview_token: string;
}

export interface ImportCommitRow {
  meter_id: number;
  period_year: number;
  period_month: number;
  reading_date: string;
  value_cumulative: number;
  is_counter_reset: boolean;
  confirm_anomaly: boolean;
  validation_note: string | null;
}

export interface ImportCommitResponse {
  imported_count: number;
  anomalies_created: number;
}

export interface TaskItem {
  id: number;
  post_office_id: number;
  postal_code: string | null;
  post_office_name: string | null;
  meter_id: number | null;
  task_type_code: TaskTypeCode | string;
  title: string;
  description: string | null;
  contractor_name: string | null;
  status: TaskStatus | string;
  due_date: string;
  completed_at: string | null;
  recurrence_rule: string | null;
  estimated_cost_rub: number | null;
  actual_cost_rub: number | null;
  proof_photo_url: string | null;
  custom_fields: Record<string, unknown>;
  created_by: number | null;
  created_at: string;
}

export interface TaskCreatePayload {
  post_office_id: number;
  meter_id?: number | null;
  task_type_code: TaskTypeCode;
  title: string;
  description?: string | null;
  contractor_name?: string | null;
  status?: TaskStatus;
  due_date: string;
  estimated_cost_rub?: number | null;
}

export interface TaskUpdatePayload {
  status?: TaskStatus;
  completed_at?: string | null;
  actual_cost_rub?: number | null;
}

export interface HrRatingItem {
  rank: number;
  post_office_id: number;
  postal_code: string;
  name: string;
  region_name: string;
  efficiency_class: string;
  total_score: number;
  energy_score: number;
  sla_score: number;
  discipline_score: number;
  yoy_energy_delta_pct: number;
}

export interface HrRatingResponse {
  saved_staff_hours_month: number;
  ranking: HrRatingItem[];
}

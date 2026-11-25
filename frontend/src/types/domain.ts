import type { EfficiencyClass, OfficeStatus } from "@/lib/labels";

export type EntityType = "post_office" | "equipment" | "maintenance_task";
export type CustomFieldType = "text" | "number" | "date" | "boolean" | "dictionary";
export type CustomFieldValue = string | number | boolean | null | undefined;

export interface DictionaryItemOut {
  id: number;
  dictionary_id: number;
  code: string;
  label: string;
  meta_json: Record<string, unknown>;
  is_active: boolean;
  sort_order: number;
}

export interface DictionaryOut {
  id: number;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  created_at: string;
  items: DictionaryItemOut[];
}

export interface CustomFieldDefOut {
  id: number;
  entity_type: EntityType;
  field_key: string;
  label: string;
  field_type: CustomFieldType;
  dictionary_id: number | null;
  unit: string | null;
  is_required: boolean;
  is_filterable: boolean;
  is_active: boolean;
}

export interface OfficeLatestKPIs {
  period_year: number;
  period_month: number;
  cost_rub_month: number;
  cost_per_m2: number;
  cost_per_visitor: number;
  potential_saving_rub_month: number;
}

export interface MeterOut {
  id: number;
  post_office_id?: number;
  resource_type: string;
  serial_number: string;
  unit: string;
  installed_at: string;
  verification_interval_months: number;
  next_verification_date: string;
  is_active: boolean;
  last_reading_value?: number | null;
  last_reading_date?: string | null;
  days_to_verification?: number;
  verification_status?: "ok" | "due_soon" | "overdue";
}

export interface EquipmentShortOut {
  id: number;
  equipment_type_code: string;
  name: string;
  power_kw: number | null;
  install_year: number | null;
  status: string;
  custom_fields: Record<string, CustomFieldValue>;
}

export interface OfficeListItem {
  id: number;
  postal_code: string;
  name: string;
  region_id: number;
  region_name: string;
  office_type_code: string;
  address: string;
  lat: number;
  lon: number;
  area_m2: number;
  floors: number;
  monthly_visitors: number;
  heating_type: string;
  efficiency_class: EfficiencyClass | string;
  status: OfficeStatus;
  is_safety_alert: boolean;
  cost_rub_month: number;
  cost_per_m2: number;
  open_anomalies_count: number;
  custom_fields: Record<string, CustomFieldValue>;
}

export interface OfficeListResponse {
  items: OfficeListItem[];
  total: number;
}

export interface MeterCreatePayload {
  resource_type: "electricity" | "heat" | "water" | "gas";
  serial_number: string;
  unit: string;
  installed_at: string;
  verification_interval_months: number;
  next_verification_date: string;
}

export interface OfficeStaffOut {
  id: number;
  email: string;
  full_name: string;
  role: "staff" | "manager" | "ops" | "regional" | "admin";
  region_id: number | null;
  post_office_id: number | null;
  is_demo: boolean;
  demo_password: string | null;
  created_at: string;
}

export interface OfficeStaffCreatePayload {
  full_name: string;
  role: "staff" | "manager";
  email?: string;
  password?: string;
}

export interface OfficeStaffCredentialsOut {
  user: OfficeStaffOut;
  email: string;
  password: string;
}

export interface OfficeCreatePayload {
  postal_code: string;
  name: string;
  region_id: number;
  office_type_code: string;
  address: string;
  lat: number;
  lon: number;
  area_m2: number;
  floors: number;
  work_schedule: string;
  monthly_visitors: number;
  heating_type: "central" | "gas_boiler" | "electric";
  manager_name?: string | null;
  engineer_name?: string | null;
  custom_fields: Record<string, CustomFieldValue>;
  initial_meters?: MeterCreatePayload[];
}

export interface OfficeUpdatePayload {
  name?: string;
  office_type_code?: string;
  address?: string;
  lat?: number;
  lon?: number;
  area_m2?: number;
  floors?: number;
  work_schedule?: string;
  monthly_visitors?: number;
  heating_type?: "central" | "gas_boiler" | "electric";
  manager_name?: string | null;
  engineer_name?: string | null;
  custom_fields?: Record<string, CustomFieldValue>;
}

export interface OfficeDetail {
  id: number;
  postal_code: string;
  name: string;
  region_id: number;
  region_name: string;
  office_type_code: string;
  address: string;
  lat: number;
  lon: number;
  area_m2: number;
  floors: number;
  work_schedule: string;
  monthly_visitors: number;
  heating_type: string;
  manager_name: string | null;
  engineer_name: string | null;
  photos_json: string[];
  custom_fields: Record<string, CustomFieldValue>;
  created_at: string;
  efficiency_class: EfficiencyClass | string;
  status: OfficeStatus;
  is_safety_alert: boolean;
  open_anomalies_count: number;
  latest_kpis: OfficeLatestKPIs;
  meters: MeterOut[];
  equipment: EquipmentShortOut[];
}

export interface ReadingOut {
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
  items: ReadingOut[];
  total: number;
}

export interface TaskOut {
  id: number;
  post_office_id: number;
  postal_code: string | null;
  post_office_name: string | null;
  meter_id: number | null;
  task_type_code: string;
  title: string;
  description: string | null;
  contractor_name: string | null;
  status: string;
  due_date: string;
  completed_at: string | null;
  recurrence_rule: string | null;
  estimated_cost_rub: number | null;
  actual_cost_rub: number | null;
  proof_photo_url: string | null;
  custom_fields: Record<string, CustomFieldValue>;
  created_by: number | null;
  created_at: string;
}

export interface AnomalyOut {
  id: number;
  post_office_id: number;
  postal_code: string | null;
  post_office_name: string | null;
  resource_type: string;
  period_year: number;
  period_month: number;
  anomaly_type: string;
  severity: string;
  is_safety_alert: boolean;
  actual_value: number;
  baseline_value: number;
  deviation_pct: number;
  overpay_rub_month: number;
  explanation_text: string;
  norm_ref: string;
  status: string;
  created_at: string;
}

export interface RecommendationOut {
  id: number;
  post_office_id: number;
  postal_code: string | null;
  post_office_name: string | null;
  anomaly_id: number | null;
  measure_code: string;
  title: string;
  explanation_text: string;
  action_steps_json: string[];
  saving_rub_month: number;
  saving_rub_year: number;
  capex_rub: number;
  payback_months: number | null;
  norm_ref: string;
  status: string;
  created_at: string;
}

export interface MonthlySeriesPoint {
  period: string;
  year: number;
  month: number;
  electricity_cost_rub: number;
  heat_cost_rub: number;
  water_cost_rub: number;
  gas_cost_rub: number;
  total_cost_rub: number;
  electricity_qty: number;
  heat_qty: number;
  water_qty: number;
  gas_qty: number;
}

export interface NetworkKPIs {
  total_cost_rub: number;
  yoy_delta_pct: number;
  cost_per_m2: number;
  cost_per_visitor: number;
  fz261_target_pct: number;
  fz261_actual_pct: number;
  fz261_on_track: boolean;
  open_anomalies: number;
  safety_alerts: number;
  potential_saving_rub_year: number;
}

export interface ResourceBreakdownItem {
  resource_type: string;
  cost_rub: number;
  consumption: number;
  share_pct: number;
}

export interface RegionBreakdownItem {
  region_id: number;
  region_code: string;
  region_name: string;
  offices_count: number;
  total_cost_rub: number;
  cost_per_m2: number;
  open_anomalies: number;
}

export interface OfficeHighlightItem {
  post_office_id: number;
  postal_code: string;
  name: string;
  region_name: string;
  efficiency_class: string;
  cost_per_m2: number;
  yoy_delta_pct: number;
  open_anomalies: number;
  potential_saving_rub_month: number;
}

export interface NetworkAnalyticsResponse {
  kpis: NetworkKPIs;
  monthly_series: MonthlySeriesPoint[];
  resource_breakdown: ResourceBreakdownItem[];
  region_breakdown: RegionBreakdownItem[];
  top_problem_offices: OfficeHighlightItem[];
  top_green_offices: OfficeHighlightItem[];
}

export interface OfficeKPIsDetail {
  period_year: number;
  period_month: number;
  total_cost_rub: number;
  yoy_delta_pct: number;
  cost_per_m2: number;
  cost_per_visitor: number;
  electricity_per_m2: number;
  heat_per_m2_gsop: number;
  open_anomalies_count: number;
}

export interface ClusterBenchmark {
  cluster_label: string;
  office_cost_per_m2: number;
  cluster_median_cost_per_m2: number;
  deviation_pct: number;
}

export interface OfficeAnalyticsResponse {
  office_kpis: OfficeKPIsDetail;
  efficiency_class: string;
  gsop_verdict_text: string;
  monthly_series_by_resource: MonthlySeriesPoint[];
  cluster_benchmark: ClusterBenchmark;
  anomalies: AnomalyOut[];
  recommendations: RecommendationOut[];
}

export interface RegionSummary {
  id: number;
  code: string;
  name: string;
  center_lat: number;
  center_lon: number;
  zoom_level: number;
}

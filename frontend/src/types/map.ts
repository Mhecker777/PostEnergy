import type { EfficiencyClass, OfficeStatus } from "@/lib/labels";

export interface RegionOut {
  id: number;
  code: string;
  name: string;
  center_lat: number;
  center_lon: number;
  default_zoom: number;
}

export interface MapOfficePoint {
  id: number;
  postal_code: string;
  name: string;
  address: string;
  region_id: number;
  office_type_code: string;
  lat: number;
  lon: number;
  efficiency_class: EfficiencyClass | string;
  status: OfficeStatus;
  is_safety_alert: boolean;
  cost_rub_month: number;
  cost_per_m2: number;
  top_problem_title: string | null;
  potential_saving_rub_month: number;
}

export interface MapSummary {
  total: number;
  critical: number;
  warning: number;
  ok: number;
}

export interface MapOfficesResponse {
  regions: RegionOut[];
  offices: MapOfficePoint[];
  summary: MapSummary;
}

export interface MapQueryParams {
  region_id?: number | null;
  office_type_code?: string | null;
  resource_type?: string | null;
  only_problems?: boolean;
  period_year?: number;
  period_month?: number;
}

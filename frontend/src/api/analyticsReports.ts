import { apiClient, getAccessToken } from "@/api/client";
import { emitToast } from "@/components/ui/toast";
import type {
  AnomalyOut,
  OfficeListItem,
  RecommendationOut,
  RegionSummary,
} from "@/types/domain";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export interface CompareOfficeRow {
  post_office_id: number;
  postal_code: string;
  name: string;
  region_id: number;
  region_name: string;
  office_type_code: string;
  heating_type: string;
  area_m2: number;
  efficiency_class: string;
  electricity_per_m2: number;
  heat_per_m2_gsop: number;
  cost_per_m2: number;
  cost_per_visitor: number;
  yoy_delta_pct: number;
  total_cost_rub: number;
}

export interface WhatIfMeasures {
  led_upgrade: number;
  night_heating: number;
  fix_leaks: number;
  motion_sensors: number;
  pc_signage_schedule: number;
}

export interface WhatIfRequestPayload {
  scope: "network" | "region" | "office";
  region_id: number | null;
  post_office_id: number | null;
  measures: WhatIfMeasures;
}

export interface WhatIfResourceResult {
  resource_type: string;
  baseline_year_rub: number;
  projected_year_rub: number;
  saving_year_rub: number;
  saving_pct: number;
}

export interface WhatIfResponse {
  baseline_cost_year_rub: number;
  projected_cost_year_rub: number;
  saving_year_rub: number;
  saving_pct: number;
  capex_rub: number;
  payback_months: number | null;
  fz261_achieved: boolean;
  by_resource: WhatIfResourceResult[];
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

export async function fetchRegionsAndOffices(): Promise<{
  regions: RegionSummary[];
  offices: OfficeListItem[];
}> {
  const [mapRes, officesRes] = await Promise.all([
    apiClient.get<{ regions: RegionSummary[] }>("/map/offices"),
    apiClient.get<{ items: OfficeListItem[]; total: number }>("/offices?limit=100"),
  ]);
  return {
    regions: mapRes.regions ?? [],
    offices: officesRes.items ?? [],
  };
}

export async function fetchCompareOffices(params: {
  region_id?: number | null;
  office_type_code?: string;
  year?: number;
  month?: number;
} = {}): Promise<CompareOfficeRow[]> {
  const search = new URLSearchParams();
  if (params.region_id) {
    search.set("region_id", String(params.region_id));
  }
  if (params.office_type_code) {
    search.set("office_type_code", params.office_type_code);
  }
  if (params.year) {
    search.set("year", String(params.year));
  }
  if (params.month) {
    search.set("month", String(params.month));
  }
  const qs = search.toString();
  return apiClient.get<CompareOfficeRow[]>(
    qs ? `/analytics/compare?${qs}` : "/analytics/compare",
  );
}

export async function fetchAnomaliesList(params: {
  post_office_id?: number | null;
  severity?: string;
  status?: string;
} = {}): Promise<AnomalyOut[]> {
  const search = new URLSearchParams();
  if (params.post_office_id) {
    search.set("post_office_id", String(params.post_office_id));
  }
  if (params.severity) {
    search.set("severity", params.severity);
  }
  if (params.status) {
    search.set("status", params.status);
  }
  const qs = search.toString();
  return apiClient.get<AnomalyOut[]>(
    qs ? `/analytics/anomalies?${qs}` : "/analytics/anomalies",
  );
}

export async function updateAnomalyStatus(
  anomalyId: number,
  status: "acknowledged" | "resolved",
): Promise<AnomalyOut> {
  return apiClient.patch<AnomalyOut>(`/analytics/anomalies/${anomalyId}`, {
    status,
  });
}

export async function fetchRecommendationsList(params: {
  post_office_id?: number | null;
  status?: string;
} = {}): Promise<RecommendationOut[]> {
  const search = new URLSearchParams();
  if (params.post_office_id) {
    search.set("post_office_id", String(params.post_office_id));
  }
  if (params.status) {
    search.set("status", params.status);
  }
  const qs = search.toString();
  return apiClient.get<RecommendationOut[]>(
    qs ? `/analytics/recommendations?${qs}` : "/analytics/recommendations",
  );
}

export async function updateRecommendationStatus(
  recommendationId: number,
  status: "new" | "in_progress" | "implemented" | "dismissed",
): Promise<RecommendationOut> {
  return apiClient.patch<RecommendationOut>(
    `/analytics/recommendations/${recommendationId}`,
    { status },
  );
}

export async function simulateWhatIf(
  payload: WhatIfRequestPayload,
): Promise<WhatIfResponse> {
  return apiClient.post<WhatIfResponse>("/analytics/what-if", payload);
}

export async function fetchHrRatingList(
  regionId?: number | null,
): Promise<HrRatingResponse> {
  const qs = regionId ? `?region_id=${regionId}` : "";
  return apiClient.get<HrRatingResponse>(`/analytics/hr-rating${qs}`);
}

export async function downloadRecommendationsXlsx(): Promise<void> {
  const token = getAccessToken();
  const response = await fetch(`${API_BASE_URL}/export/recommendations.xlsx`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    emitToast({
      title: "Ошибка экспорта",
      description: "Не удалось выгрузить рекомендации в Excel",
      variant: "error",
    });
    return;
  }
  const blob = await response.blob();
  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = "recommendations_export.xlsx";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(objectUrl);
}

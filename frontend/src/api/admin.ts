import { apiClient, getAccessToken } from "@/api/client";
import { emitToast } from "@/components/ui/toast";
import type {
  AnomalyOut,
  CustomFieldDefOut,
  CustomFieldType,
  DictionaryItemOut,
  DictionaryOut,
  EntityType,
  RegionSummary,
} from "@/types/domain";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export interface TariffOut {
  id: number;
  region_id: number;
  region_code: string | null;
  region_name: string | null;
  resource_type: string;
  unit: string;
  rate_rub: number;
  effective_from: string;
  effective_to: string | null;
}

export interface TariffCreatePayload {
  region_id: number;
  resource_type: "electricity" | "heat" | "water" | "gas";
  unit: string;
  rate_rub: number;
  effective_from: string;
  effective_to?: string | null;
}

export interface WeatherOut {
  id: number;
  region_id: number;
  region_code: string | null;
  region_name: string | null;
  year: number;
  month: number;
  avg_temp_c: number;
  days_in_month: number;
  hdd_gsop: number;
  source: string;
}

export interface WeatherUpsertPayload {
  region_id: number;
  year: number;
  month: number;
  avg_temp_c: number;
  days_in_month: number;
  source?: "seed" | "open_meteo" | "manual";
}

export interface WeatherSyncResponse {
  year: number;
  month: number;
  synced_regions: number;
  fallback_regions: number;
  mode: "open_meteo" | "fallback";
}

export interface AuditLogOut {
  id: number;
  user_id: number | null;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  diff_json: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
}

export interface VerificationRiskItem {
  meter_id: number;
  post_office_id: number;
  postal_code: string;
  post_office_name: string;
  resource_type: string;
  serial_number: string;
  next_verification_date: string;
  days_left: number;
  severity: "warning" | "critical";
  risk_rub_month: number;
}

export interface VerificationRiskResponse {
  total_risk_rub_month: number;
  items: VerificationRiskItem[];
}

export interface OneCAccrualItem {
  postal_code: string;
  post_office_name: string;
  region_code: string;
  resource_type: string;
  unit: string;
  consumption: number;
  amount_rub: number;
  meters_count: number;
}

export interface OneCAccrualsResponse {
  period: string;
  total_amount_rub: number;
  items: OneCAccrualItem[];
}

export async function fetchConstructorFields(
  entityType?: EntityType,
  includeInactive = true,
): Promise<CustomFieldDefOut[]> {
  const search = new URLSearchParams();
  if (entityType) {
    search.set("entity_type", entityType);
  }
  if (includeInactive) {
    search.set("include_inactive", "true");
  }
  const qs = search.toString();
  return apiClient.get<CustomFieldDefOut[]>(
    qs ? `/constructor/fields?${qs}` : "/constructor/fields",
  );
}

export async function createCustomFieldDef(payload: {
  entity_type: EntityType;
  field_key: string;
  label: string;
  field_type: CustomFieldType;
  dictionary_id: number | null;
  unit: string | null;
  is_required: boolean;
  is_filterable: boolean;
}): Promise<CustomFieldDefOut> {
  return apiClient.post<CustomFieldDefOut>("/constructor/fields", payload);
}

export async function updateCustomFieldDef(
  fieldId: number,
  payload: {
    label?: string;
    is_required?: boolean;
    is_filterable?: boolean;
    is_active?: boolean;
  },
): Promise<CustomFieldDefOut> {
  return apiClient.patch<CustomFieldDefOut>(
    `/constructor/fields/${fieldId}`,
    payload,
  );
}

export async function createDictionary(payload: {
  code: string;
  name: string;
  description?: string | null;
}): Promise<DictionaryOut> {
  return apiClient.post<DictionaryOut>("/constructor/dictionaries", payload);
}

export async function createDictionaryItem(
  dictionaryId: number,
  payload: {
    code: string;
    label: string;
    sort_order: number;
  },
): Promise<DictionaryItemOut> {
  return apiClient.post<DictionaryItemOut>(
    `/constructor/dictionaries/${dictionaryId}/items`,
    payload,
  );
}

export async function updateDictionaryItem(
  itemId: number,
  payload: {
    label?: string;
    is_active?: boolean;
    sort_order?: number;
  },
): Promise<DictionaryItemOut> {
  return apiClient.patch<DictionaryItemOut>(
    `/constructor/dictionaries/items/${itemId}`,
    payload,
  );
}

export async function fetchAdminRegions(): Promise<RegionSummary[]> {
  const res = await apiClient.get<{ regions: RegionSummary[] }>("/map/offices");
  return res.regions ?? [];
}

export async function fetchTariffs(regionId?: number | null): Promise<TariffOut[]> {
  const qs = regionId ? `?region_id=${regionId}` : "";
  return apiClient.get<TariffOut[]>(`/admin/tariffs${qs}`);
}

export async function createTariff(
  payload: TariffCreatePayload,
): Promise<TariffOut> {
  return apiClient.post<TariffOut>("/admin/tariffs", payload);
}

export async function fetchWeatherRecords(
  regionId?: number | null,
): Promise<WeatherOut[]> {
  const qs = regionId ? `?region_id=${regionId}` : "";
  return apiClient.get<WeatherOut[]>(`/admin/weather${qs}`);
}

export async function upsertWeatherRecord(
  payload: WeatherUpsertPayload,
): Promise<WeatherOut> {
  return apiClient.post<WeatherOut>("/admin/weather", payload);
}

export async function syncOpenMeteoWeather(): Promise<WeatherSyncResponse> {
  return apiClient.post<WeatherSyncResponse>("/admin/weather/sync-open-meteo");
}

export async function fetchAuditLogs(params: {
  entity_type?: string;
  user_role?: string;
  limit?: number;
} = {}): Promise<AuditLogOut[]> {
  const search = new URLSearchParams();
  if (params.entity_type) {
    search.set("entity_type", params.entity_type);
  }
  if (params.user_role) {
    search.set("user_role", params.user_role);
  }
  if (params.limit) {
    search.set("limit", String(params.limit));
  }
  const qs = search.toString();
  return apiClient.get<AuditLogOut[]>(
    qs ? `/admin/audit-logs?${qs}` : "/admin/audit-logs",
  );
}

export async function fetchSecurityAnomalies(): Promise<AnomalyOut[]> {
  return apiClient.get<AnomalyOut[]>("/analytics/anomalies");
}

export async function updateAnomalyStatusAdmin(
  anomalyId: number,
  status: "acknowledged" | "resolved",
): Promise<AnomalyOut> {
  return apiClient.patch<AnomalyOut>(`/analytics/anomalies/${anomalyId}`, {
    status,
  });
}

export async function fetchVerificationRisksAdmin(): Promise<VerificationRiskResponse> {
  return apiClient.get<VerificationRiskResponse>("/tasks/verifications-risk");
}

export async function fetchOneCAccruals(params: {
  year?: number;
  month?: number;
} = {}): Promise<OneCAccrualsResponse> {
  const search = new URLSearchParams();
  if (params.year) {
    search.set("year", String(params.year));
  }
  if (params.month) {
    search.set("month", String(params.month));
  }
  const qs = search.toString();
  return apiClient.get<OneCAccrualsResponse>(
    qs ? `/integrations/1c/accruals?${qs}` : "/integrations/1c/accruals",
  );
}

export async function downloadAuthenticatedExport(
  path: string,
  filename: string,
): Promise<void> {
  const token = getAccessToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    emitToast({
      title: "Ошибка выгрузки",
      description: `Не удалось скачать ${filename}`,
      variant: "error",
    });
    return;
  }
  const blob = await response.blob();
  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(objectUrl);
}

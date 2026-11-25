import { apiClient, getAccessToken } from "@/api/client";
import { emitToast } from "@/components/ui/toast";
import type {
  MeterCreatePayload,
  MeterOut,
  OfficeCreatePayload,
  OfficeDetail,
  OfficeListResponse,
  OfficeStaffCreatePayload,
  OfficeStaffCredentialsOut,
  OfficeStaffOut,
  OfficeUpdatePayload,
  RegionSummary,
} from "@/types/domain";

export interface OfficesQueryParams {
  search?: string;
  region_id?: number | null;
  office_type_code?: string;
  efficiency_class?: string;
  status?: string;
  customFilters?: Record<string, string>;
  page?: number;
  limit?: number;
}

function buildOfficesQueryString(params: OfficesQueryParams): string {
  const search = new URLSearchParams();
  if (params.search && params.search.trim()) {
    search.set("search", params.search.trim());
  }
  if (params.region_id !== undefined && params.region_id !== null) {
    search.set("region_id", String(params.region_id));
  }
  if (params.office_type_code) {
    search.set("office_type_code", params.office_type_code);
  }
  if (params.efficiency_class) {
    search.set("efficiency_class", params.efficiency_class);
  }
  if (params.status) {
    search.set("status", params.status);
  }
  if (params.customFilters) {
    for (const [key, value] of Object.entries(params.customFilters)) {
      if (value !== undefined && value !== "") {
        search.set(`cf_${key}`, value);
      }
    }
  }
  if (params.page !== undefined) {
    search.set("page", String(params.page));
  }
  if (params.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  return search.toString();
}

export async function fetchOffices(
  params: OfficesQueryParams = {},
): Promise<OfficeListResponse> {
  const qs = buildOfficesQueryString(params);
  return apiClient.get<OfficeListResponse>(qs ? `/offices?${qs}` : "/offices");
}

export async function createOffice(
  payload: OfficeCreatePayload,
): Promise<OfficeDetail> {
  return apiClient.post<OfficeDetail>("/offices", payload);
}

export async function fetchOfficeDetail(officeId: number): Promise<OfficeDetail> {
  return apiClient.get<OfficeDetail>(`/offices/${officeId}`);
}

export async function updateOffice(
  officeId: number,
  payload: OfficeUpdatePayload,
): Promise<OfficeDetail> {
  return apiClient.patch<OfficeDetail>(`/offices/${officeId}`, payload);
}

export async function uploadOfficePhoto(
  officeId: number,
  file: File,
): Promise<{ url: string; photos: string[] }> {
  const formData = new FormData();
  formData.append("file", file);
  return apiClient.upload<{ url: string; photos: string[] }>(
    `/offices/${officeId}/photos`,
    formData,
  );
}

export async function fetchOfficeMeters(officeId: number): Promise<MeterOut[]> {
  return apiClient.get<MeterOut[]>(`/offices/${officeId}/meters`);
}

export async function createOfficeMeter(
  officeId: number,
  payload: MeterCreatePayload,
): Promise<MeterOut> {
  return apiClient.post<MeterOut>(`/offices/${officeId}/meters`, payload);
}

export async function fetchOfficeStaff(
  officeId: number,
): Promise<OfficeStaffOut[]> {
  return apiClient.get<OfficeStaffOut[]>(`/offices/${officeId}/staff`);
}

export async function createOfficeStaff(
  officeId: number,
  payload: OfficeStaffCreatePayload,
): Promise<OfficeStaffCredentialsOut> {
  return apiClient.post<OfficeStaffCredentialsOut>(
    `/offices/${officeId}/staff`,
    payload,
  );
}

export async function resetOfficeStaffPassword(
  officeId: number,
  userId: number,
  password?: string,
): Promise<OfficeStaffCredentialsOut> {
  return apiClient.post<OfficeStaffCredentialsOut>(
    `/offices/${officeId}/staff/${userId}/reset-password`,
    password ? { password } : {},
  );
}

export async function downloadOfficesXlsx(
  params: OfficesQueryParams = {},
): Promise<void> {
  const baseUrl = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";
  const qs = buildOfficesQueryString(params);
  const url = qs
    ? `${baseUrl}/export/offices.xlsx?${qs}`
    : `${baseUrl}/export/offices.xlsx`;

  const token = getAccessToken();
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    emitToast({
      title: "Ошибка экспорта",
      description: "Не удалось выгрузить реестр ОПС в Excel",
      variant: "error",
    });
    return;
  }
  const blob = await response.blob();
  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = "offices_export.xlsx";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(objectUrl);
}

export async function fetchRegions(): Promise<RegionSummary[]> {
  const res = await apiClient.get<{ regions: RegionSummary[] }>("/map/offices");
  return res.regions ?? [];
}

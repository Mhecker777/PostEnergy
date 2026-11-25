import { apiClient } from "@/api/client";
import type {
  NetworkAnalyticsResponse,
  OfficeAnalyticsResponse,
  ReadingListResponse,
  TaskOut,
} from "@/types/domain";

export async function fetchNetworkAnalytics(params: {
  year?: number;
  month?: number;
  region_id?: number | null;
  normalize_gsop?: boolean;
}): Promise<NetworkAnalyticsResponse> {
  const search = new URLSearchParams();
  if (params.year !== undefined) search.set("year", String(params.year));
  if (params.month !== undefined) search.set("month", String(params.month));
  if (params.region_id !== undefined && params.region_id !== null) {
    search.set("region_id", String(params.region_id));
  }
  if (params.normalize_gsop !== undefined) {
    search.set("normalize_gsop", String(params.normalize_gsop));
  }
  const qs = search.toString();
  return apiClient.get<NetworkAnalyticsResponse>(
    qs ? `/analytics/network?${qs}` : "/analytics/network",
  );
}

export async function fetchOfficeAnalytics(
  officeId: number,
  params: { year?: number; month?: number; normalize_gsop?: boolean } = {},
): Promise<OfficeAnalyticsResponse> {
  const search = new URLSearchParams();
  if (params.year !== undefined) search.set("year", String(params.year));
  if (params.month !== undefined) search.set("month", String(params.month));
  if (params.normalize_gsop !== undefined) {
    search.set("normalize_gsop", String(params.normalize_gsop));
  }
  const qs = search.toString();
  return apiClient.get<OfficeAnalyticsResponse>(
    qs ? `/analytics/office/${officeId}?${qs}` : `/analytics/office/${officeId}`,
  );
}

export async function fetchOfficeReadings(
  officeId: number,
): Promise<ReadingListResponse> {
  return apiClient.get<ReadingListResponse>(
    `/readings?post_office_id=${officeId}&limit=100`,
  );
}

export async function fetchOfficeTasks(officeId: number): Promise<TaskOut[]> {
  return apiClient.get<TaskOut[]>(`/tasks?post_office_id=${officeId}`);
}

export async function createTaskFromRecommendation(payload: {
  post_office_id: number;
  task_type_code: "cleaning" | "to" | "verification" | "repair";
  title: string;
  description: string;
  due_date: string;
  estimated_cost_rub: number;
}): Promise<TaskOut> {
  return apiClient.post<TaskOut>("/tasks", payload);
}

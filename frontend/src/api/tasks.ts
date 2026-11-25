import { apiClient } from "@/api/client";
import type {
  CustomFieldValue,
  MeterOut,
  OfficeListResponse,
  TaskOut,
} from "@/types/domain";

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

export interface TasksQueryParams {
  post_office_id?: number | null;
  task_type_code?: string;
  status?: string;
  date_from?: string;
  date_to?: string;
  contractor_name?: string;
}

export interface TaskCreatePayload {
  post_office_id: number;
  meter_id?: number | null;
  task_type_code: "cleaning" | "to" | "verification" | "repair";
  title: string;
  description?: string | null;
  contractor_name?: string | null;
  status?: "planned" | "in_progress" | "done" | "overdue";
  due_date: string;
  recurrence_rule?: string | null;
  estimated_cost_rub?: number | null;
  custom_fields?: Record<string, CustomFieldValue>;
}

export interface TaskUpdatePayload {
  title?: string;
  description?: string | null;
  contractor_name?: string | null;
  status?: "planned" | "in_progress" | "done" | "overdue";
  due_date?: string;
  estimated_cost_rub?: number | null;
  actual_cost_rub?: number | null;
  custom_fields?: Record<string, CustomFieldValue>;
}

export async function fetchTasks(params: TasksQueryParams = {}): Promise<TaskOut[]> {
  const search = new URLSearchParams();
  if (params.post_office_id) {
    search.set("post_office_id", String(params.post_office_id));
  }
  if (params.task_type_code) {
    search.set("task_type_code", params.task_type_code);
  }
  if (params.status) {
    search.set("status", params.status);
  }
  if (params.date_from) {
    search.set("date_from", params.date_from);
  }
  if (params.date_to) {
    search.set("date_to", params.date_to);
  }
  if (params.contractor_name && params.contractor_name.trim()) {
    search.set("contractor_name", params.contractor_name.trim());
  }
  const qs = search.toString();
  return apiClient.get<TaskOut[]>(qs ? `/tasks?${qs}` : "/tasks");
}

export async function fetchVerificationsRisk(): Promise<VerificationRiskResponse> {
  return apiClient.get<VerificationRiskResponse>("/tasks/verifications-risk");
}

export async function createTask(payload: TaskCreatePayload): Promise<TaskOut> {
  return apiClient.post<TaskOut>("/tasks", payload);
}

export async function updateTask(
  taskId: number,
  payload: TaskUpdatePayload,
): Promise<TaskOut> {
  return apiClient.patch<TaskOut>(`/tasks/${taskId}`, payload);
}

export async function uploadTaskProofPhoto(
  taskId: number,
  file: File,
): Promise<{ proof_photo_url: string }> {
  const formData = new FormData();
  formData.append("file", file);
  return apiClient.upload<{ proof_photo_url: string }>(
    `/tasks/${taskId}/proof-photo`,
    formData,
  );
}

export async function fetchOfficesOptions(): Promise<OfficeListResponse> {
  return apiClient.get<OfficeListResponse>("/offices?limit=100");
}

export async function fetchMetersForOffice(officeId: number): Promise<MeterOut[]> {
  return apiClient.get<MeterOut[]>(`/offices/${officeId}/meters`);
}

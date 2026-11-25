import { apiClient, getAccessToken } from "@/api/client";
import { emitToast } from "@/components/ui/toast";
import type {
  HrRatingResponse,
  ImportCommitResponse,
  ImportCommitRow,
  ImportPreviewResponse,
  MeterItem,
  MyOfficeDetail,
  OcrPhotoResponse,
  OfficeSelectOption,
  ReadingCreatePayload,
  ReadingCreateResponse,
  ReadingListResponse,
  TaskCreatePayload,
  TaskItem,
  TaskUpdatePayload,
} from "@/types/readings";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export async function fetchOfficesForSelect(): Promise<OfficeSelectOption[]> {
  const res = await apiClient.get<{ items: OfficeSelectOption[]; total: number }>(
    "/offices?limit=100",
  );
  return res.items;
}

export async function fetchMyOfficeDetail(officeId: number): Promise<MyOfficeDetail> {
  return apiClient.get<MyOfficeDetail>(`/offices/${officeId}`);
}

export async function fetchOfficeMetersList(officeId: number): Promise<MeterItem[]> {
  return apiClient.get<MeterItem[]>(`/offices/${officeId}/meters`);
}

export interface ReadingsFilterParams {
  post_office_id?: number | null;
  meter_id?: number | null;
  resource_type?: string;
  year?: number | null;
  month?: number | null;
  page?: number;
  limit?: number;
}

export async function fetchReadingsList(
  params: ReadingsFilterParams = {},
): Promise<ReadingListResponse> {
  const search = new URLSearchParams();
  if (params.post_office_id) {
    search.set("post_office_id", String(params.post_office_id));
  }
  if (params.meter_id) {
    search.set("meter_id", String(params.meter_id));
  }
  if (params.resource_type) {
    search.set("resource_type", params.resource_type);
  }
  if (params.year) {
    search.set("year", String(params.year));
  }
  if (params.month) {
    search.set("month", String(params.month));
  }
  if (params.page) {
    search.set("page", String(params.page));
  }
  if (params.limit) {
    search.set("limit", String(params.limit));
  }
  const qs = search.toString();
  return apiClient.get<ReadingListResponse>(qs ? `/readings?${qs}` : "/readings");
}

export async function submitReading(
  payload: ReadingCreatePayload,
): Promise<ReadingCreateResponse> {
  return apiClient.post<ReadingCreateResponse>("/readings", payload, {
    suppressStatuses: [409],
  });
}

export async function ocrMeterPhoto(file: File): Promise<OcrPhotoResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return apiClient.upload<OcrPhotoResponse>("/readings/ocr-photo", formData);
}

async function downloadAuthenticatedFile(
  path: string,
  filename: string,
  errorTitle: string,
  errorDescription: string,
): Promise<void> {
  const token = getAccessToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    emitToast({
      title: errorTitle,
      description: errorDescription,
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

export async function downloadReadingsTemplate(): Promise<void> {
  await downloadAuthenticatedFile(
    "/readings/import/template",
    "readings_template.xlsx",
    "Ошибка скачивания шаблона",
    "Не удалось скачать шаблон импорта показаний",
  );
}

export async function previewReadingsImport(
  file: File,
): Promise<ImportPreviewResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return apiClient.upload<ImportPreviewResponse>(
    "/readings/import/preview",
    formData,
  );
}

export async function commitReadingsImport(
  rows: ImportCommitRow[],
): Promise<ImportCommitResponse> {
  return apiClient.post<ImportCommitResponse>("/readings/import/commit", {
    rows,
  });
}

export async function downloadReadings1cCsv(params: {
  year?: number | null;
  month?: number | null;
  region_id?: number | null;
} = {}): Promise<void> {
  const search = new URLSearchParams();
  if (params.year) {
    search.set("year", String(params.year));
  }
  if (params.month) {
    search.set("month", String(params.month));
  }
  if (params.region_id) {
    search.set("region_id", String(params.region_id));
  }
  const qs = search.toString();
  await downloadAuthenticatedFile(
    qs ? `/export/readings-1c.csv?${qs}` : "/export/readings-1c.csv",
    "readings_1c.csv",
    "Ошибка выгрузки 1С",
    "Не удалось выгрузить показания в CSV для 1С",
  );
}

export async function fetchTasksList(params: {
  post_office_id?: number | null;
  status?: string;
} = {}): Promise<TaskItem[]> {
  const search = new URLSearchParams();
  if (params.post_office_id) {
    search.set("post_office_id", String(params.post_office_id));
  }
  if (params.status) {
    search.set("status", params.status);
  }
  const qs = search.toString();
  return apiClient.get<TaskItem[]>(qs ? `/tasks?${qs}` : "/tasks");
}

export async function createTaskItem(
  payload: TaskCreatePayload,
): Promise<TaskItem> {
  return apiClient.post<TaskItem>("/tasks", payload);
}

export async function updateTaskItem(
  taskId: number,
  payload: TaskUpdatePayload,
): Promise<TaskItem> {
  return apiClient.patch<TaskItem>(`/tasks/${taskId}`, payload);
}

export async function fetchHrRating(
  regionId?: number | null,
): Promise<HrRatingResponse> {
  const qs = regionId ? `?region_id=${regionId}` : "";
  return apiClient.get<HrRatingResponse>(`/analytics/hr-rating${qs}`);
}

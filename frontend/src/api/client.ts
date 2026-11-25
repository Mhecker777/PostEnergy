import { emitToast } from "@/components/ui/toast";

const TOKEN_STORAGE_KEY = "post_energy_access_token";
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export function getAccessToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAccessToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function clearAccessToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  detail?: unknown;

  constructor(message: string, status: number, code?: string, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  silent?: boolean;
  suppressStatuses?: number[];
  signal?: AbortSignal;
}

interface ErrorPayload {
  detail?: unknown;
  message?: unknown;
  code?: unknown;
}

function resolveRussianErrorMessage(status: number, payload: unknown): {
  message: string;
  code?: string;
} {
  if (payload && typeof payload === "object") {
    const typed = payload as ErrorPayload;
    const code = typeof typed.code === "string" ? typed.code : undefined;
    if (typeof typed.message === "string" && typed.message.trim().length > 0) {
      return { message: typed.message, code };
    }
    if (typeof typed.detail === "string" && typed.detail.trim().length > 0) {
      return { message: typed.detail, code };
    }
    if (typed.detail && typeof typed.detail === "object") {
      const nested = typed.detail as ErrorPayload;
      const nestedCode = typeof nested.code === "string" ? nested.code : code;
      if (typeof nested.message === "string" && nested.message.trim().length > 0) {
        return { message: nested.message, code: nestedCode };
      }
    }
  }

  switch (status) {
    case 400:
      return { message: "Некорректные параметры запроса" };
    case 401:
      return { message: "Требуется авторизация. Выполните вход заново" };
    case 403:
      return { message: "Недостаточно прав для выполнения действия" };
    case 404:
      return { message: "Запрашиваемый ресурс не найден" };
    case 409:
      return { message: "Конфликт данных. Проверьте введённые значения" };
    case 422:
      return { message: "Ошибка проверки данных формы" };
    default:
      return {
        message:
          status >= 500
            ? "Внутренняя ошибка сервера. Попробуйте позже"
            : "Не удалось выполнить запрос",
      };
  }
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const {
    method = "GET",
    body,
    headers = {},
    silent = false,
    suppressStatuses = [],
    signal,
  } = options;

  const token = getAccessToken();
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const requestHeaders: Record<string, string> = {
    ...headers,
  };

  if (token) {
    requestHeaders.Authorization = `Bearer ${token}`;
  }
  if (!isFormData && body !== undefined && !requestHeaders["Content-Type"]) {
    requestHeaders["Content-Type"] = "application/json";
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: requestHeaders,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? (body as FormData)
            : JSON.stringify(body),
      signal,
    });
  } catch {
    const networkMsg = "Нет соединения с сервером API";
    if (!silent) {
      emitToast({
        title: "Ошибка сети",
        description: networkMsg,
        variant: "error",
      });
    }
    throw new ApiError(networkMsg, 0);
  }

  const contentType = response.headers.get("content-type") ?? "";
  let parsedPayload: unknown = null;
  if (response.status !== 204) {
    if (contentType.includes("application/json")) {
      try {
        parsedPayload = await response.json();
      } catch {
        parsedPayload = null;
      }
    } else {
      parsedPayload = await response.text();
    }
  }

  if (!response.ok) {
    const { message, code } = resolveRussianErrorMessage(
      response.status,
      parsedPayload,
    );
    if (response.status === 401) {
      clearAccessToken();
    }
    if (!silent && !suppressStatuses.includes(response.status)) {
      emitToast({
        title: `Ошибка (${response.status})`,
        description: message,
        variant: "error",
      });
    }
    throw new ApiError(message, response.status, code, parsedPayload);
  }

  return parsedPayload as T;
}

export const apiClient = {
  get: <T>(path: string, options?: Omit<ApiRequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "GET" }),
  post: <T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, "method" | "body">,
  ) => apiRequest<T>(path, { ...options, method: "POST", body }),
  patch: <T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, "method" | "body">,
  ) => apiRequest<T>(path, { ...options, method: "PATCH", body }),
  del: <T>(path: string, options?: Omit<ApiRequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "DELETE" }),
  upload: <T>(
    path: string,
    formData: FormData,
    options?: Omit<ApiRequestOptions, "method" | "body">,
  ) => apiRequest<T>(path, { ...options, method: "POST", body: formData }),
};

import { apiClient } from "@/api/client";
import type { AuthTokenResponse, LoginPayload, User, UserRole } from "@/types/auth";

export async function loginRequest(
  payload: LoginPayload,
): Promise<AuthTokenResponse> {
  return apiClient.post<AuthTokenResponse>("/auth/login", payload);
}

export async function demoSwitchRequest(
  role: UserRole,
): Promise<AuthTokenResponse> {
  return apiClient.post<AuthTokenResponse>("/auth/demo-switch", { role });
}

export async function getMeRequest(): Promise<User> {
  return apiClient.get<User>("/auth/me", { silent: true });
}

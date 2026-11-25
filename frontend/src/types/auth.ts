export type UserRole = "staff" | "manager" | "ops" | "regional" | "admin";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  region_id: number | null;
  post_office_id: number | null;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export type ScreenContextFilters = Record<
  string,
  string | number | boolean | null | undefined
>;

export interface ScreenContext {
  page: string;
  office_id?: number | null;
  region_id?: number | null;
  filters?: ScreenContextFilters;
  period?: string;
}

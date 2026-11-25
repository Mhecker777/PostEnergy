import type { UserRole } from "@/types/auth";

export type NavSection = "main" | "admin";

export type NavIconName =
  | "building-2"
  | "layout-dashboard"
  | "map-pin"
  | "building"
  | "gauge"
  | "calendar-check"
  | "bar-chart-3"
  | "award"
  | "sliders-horizontal"
  | "thermometer"
  | "shield-alert"
  | "file-spreadsheet";

export interface NavItem {
  id: string;
  label: string;
  path: string;
  icon: NavIconName;
  section: NavSection;
  roles: readonly UserRole[];
  screenPage: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: "my-office",
    label: "Моё отделение",
    path: "/my-office",
    icon: "building-2",
    section: "main",
    roles: ["staff", "manager"],
    screenPage: "my_office",
  },
  {
    id: "dashboard",
    label: "Сводный дашборд",
    path: "/dashboard",
    icon: "layout-dashboard",
    section: "main",
    roles: ["ops", "regional", "admin"],
    screenPage: "dashboard",
  },
  {
    id: "map",
    label: "Карта сети",
    path: "/map",
    icon: "map-pin",
    section: "main",
    roles: ["ops", "regional", "admin"],
    screenPage: "map",
  },
  {
    id: "offices",
    label: "Реестр отделений",
    path: "/offices",
    icon: "building",
    section: "main",
    roles: ["ops", "regional", "admin"],
    screenPage: "offices",
  },
  {
    id: "readings",
    label: "Показания счётчиков",
    path: "/readings",
    icon: "gauge",
    section: "main",
    roles: ["staff", "manager", "ops", "regional", "admin"],
    screenPage: "readings",
  },
  {
    id: "tasks",
    label: "Календарь работ",
    path: "/tasks",
    icon: "calendar-check",
    section: "main",
    roles: ["staff", "manager", "ops", "regional", "admin"],
    screenPage: "tasks",
  },
  {
    id: "analytics",
    label: "Аналитика и «Что если»",
    path: "/analytics",
    icon: "bar-chart-3",
    section: "main",
    roles: ["ops", "regional", "admin"],
    screenPage: "analytics",
  },
  {
    id: "hr-rating",
    label: "HR-рейтинг ОПС",
    path: "/hr-rating",
    icon: "award",
    section: "main",
    roles: ["manager", "ops", "regional", "admin"],
    screenPage: "hr_rating",
  },
  {
    id: "constructor",
    label: "Конструктор полей",
    path: "/constructor",
    icon: "sliders-horizontal",
    section: "admin",
    roles: ["admin"],
    screenPage: "constructor",
  },
  {
    id: "admin-tariffs",
    label: "Тарифы и ГСОП",
    path: "/admin/tariffs",
    icon: "thermometer",
    section: "admin",
    roles: ["admin"],
    screenPage: "admin_tariffs",
  },
  {
    id: "admin-audit",
    label: "Алерты ИБ и Аудит",
    path: "/admin/audit",
    icon: "shield-alert",
    section: "admin",
    roles: ["ops", "regional", "admin"],
    screenPage: "audit_security",
  },
  {
    id: "integrations",
    label: "Экспорт и 1С",
    path: "/integrations",
    icon: "file-spreadsheet",
    section: "admin",
    roles: ["regional", "admin"],
    screenPage: "integrations",
  },
];

export function filterNavItemsByRole(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function getDefaultRouteForRole(role: UserRole): string {
  switch (role) {
    case "staff":
    case "manager":
      return "/my-office";
    case "ops":
      return "/map";
    case "regional":
    case "admin":
      return "/dashboard";
  }
}

export function getBreadcrumbTitle(pathname: string): string {
  if (pathname.startsWith("/offices/")) {
    return "Карточка отделения";
  }
  const matched = NAV_ITEMS.find((item) => item.path === pathname);
  return matched ? matched.label : "Обзор";
}

export const AVAILABLE_PERIODS: readonly string[] = [
  "2026-11",
  "2026-10",
  "2026-09",
  "2026-08",
  "2026-07",
  "2026-06",
  "2026-05",
  "2026-04",
  "2026-03",
  "2026-02",
  "2026-01",
  "2025-12",
  "2025-11",
  "2025-10",
];

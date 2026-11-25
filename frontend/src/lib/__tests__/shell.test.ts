import { describe, expect, it } from "vitest";

import {
  formatDate,
  formatNum,
  formatPeriod,
  formatRub,
  formatUnitValue,
} from "@/lib/format";
import {
  ANOMALY_TYPE_LABELS,
  RESOURCE_COLORS,
  RESOURCE_LABELS,
  ROLE_LABELS,
  TASK_STATUS_LABELS,
  getLabel,
} from "@/lib/labels";
import {
  filterNavItemsByRole,
  getBreadcrumbTitle,
  getDefaultRouteForRole,
} from "@/lib/navigation";
import type { UserRole } from "@/types/auth";

describe("format.ts", () => {
  it("formats rubles and numbers using Russian locale conventions", () => {
    expect(formatRub(142500)).toBe("142 500 ₽");
    expect(formatRub(0)).toBe("0 ₽");
    expect(formatRub(null)).toBe("—");
    expect(formatNum(18.456, 1)).toBe("18,5");
    expect(formatUnitValue(18.4, "кВт·ч/м²", 1)).toBe("18,4 кВт·ч/м²");
  });

  it("formats ISO dates and YYYY-MM periods in Russian", () => {
    expect(formatDate("2026-11-24")).toBe("24.11.2026");
    expect(formatDate(null)).toBe("—");
    expect(formatPeriod("2026-11")).toBe("Ноябрь 2026");
    expect(formatPeriod("2025-10")).toBe("Октябрь 2025");
  });
});

describe("labels.ts", () => {
  it("translates all enum keys into Russian without raw keys leaking", () => {
    expect(getLabel(ANOMALY_TYPE_LABELS, "heat_overheat_gsop")).toBe(
      "Перетоп сверх ГСОП",
    );
    expect(getLabel(TASK_STATUS_LABELS, "in_progress")).toBe("В работе");
    expect(getLabel(RESOURCE_LABELS, "electricity")).toBe("Электроэнергия");
    expect(getLabel(ROLE_LABELS, "ops")).toBe("Инженер эксплуатации");
    expect(getLabel(RESOURCE_LABELS, "unknown_key", "Неизвестно")).toBe(
      "Неизвестно",
    );
    expect(RESOURCE_COLORS.electricity).toBe("#2563EB");
    expect(RESOURCE_COLORS.heat).toBe("#EA580C");
    expect(RESOURCE_COLORS.water).toBe("#0891B2");
    expect(RESOURCE_COLORS.gas).toBe("#7C3AED");
  });
});

describe("navigation.ts — role-based menu filtering and start routes", () => {
  it("gives staff exactly 3 sidebar items and /my-office start route", () => {
    const staffItems = filterNavItemsByRole("staff");
    expect(staffItems.map((i) => i.id)).toEqual([
      "my-office",
      "readings",
      "tasks",
    ]);
    expect(getDefaultRouteForRole("staff")).toBe("/my-office");
  });

  it("gives manager office + readings + tasks + hr-rating and /my-office start route", () => {
    const managerItems = filterNavItemsByRole("manager");
    expect(managerItems.map((i) => i.id)).toEqual([
      "my-office",
      "readings",
      "tasks",
      "hr-rating",
    ]);
    expect(getDefaultRouteForRole("manager")).toBe("/my-office");
  });

  it("gives ops network modules + security audit and /map start route", () => {
    const opsItems = filterNavItemsByRole("ops");
    const ids = opsItems.map((i) => i.id);
    expect(ids).toContain("map");
    expect(ids).toContain("dashboard");
    expect(ids).toContain("admin-audit");
    expect(ids).not.toContain("constructor");
    expect(ids).not.toContain("my-office");
    expect(getDefaultRouteForRole("ops")).toBe("/map");
  });

  it("gives regional network + audit + integrations and /dashboard start route", () => {
    const regionalItems = filterNavItemsByRole("regional");
    const ids = regionalItems.map((i) => i.id);
    expect(ids).toContain("dashboard");
    expect(ids).toContain("integrations");
    expect(ids).not.toContain("admin-tariffs");
    expect(getDefaultRouteForRole("regional")).toBe("/dashboard");
  });

  it("gives admin all network and administration modules and /dashboard start route", () => {
    const adminItems = filterNavItemsByRole("admin");
    const adminSectionIds = adminItems
      .filter((i) => i.section === "admin")
      .map((i) => i.id);
    expect(adminSectionIds).toEqual([
      "constructor",
      "admin-tariffs",
      "admin-audit",
      "integrations",
    ]);
    expect(getDefaultRouteForRole("admin")).toBe("/dashboard");
  });

  it("resolves Russian breadcrumb titles for every role's default route", () => {
    const roles: UserRole[] = ["staff", "manager", "ops", "regional", "admin"];
    for (const role of roles) {
      const title = getBreadcrumbTitle(getDefaultRouteForRole(role));
      expect(title).not.toBe("Обзор");
    }
    expect(getBreadcrumbTitle("/offices/14")).toBe("Карточка отделения");
  });
});

import type { MapOfficePoint, RegionOut } from "@/types/map";

export type MapColorMode = "status" | "cost_per_m2" | "efficiency_class";
export type MapMarkerTone = "green" | "amber" | "red";

export interface MarkerVisual {
  tone: MapMarkerTone;
  hex: string;
  pulse: boolean;
  legendLabel: string;
}

export const NETWORK_DEFAULT_VIEW = {
  center: [55.75, 37.61] as [number, number],
  zoom: 5,
};

export const REGION_SHORT_NAMES: Record<string, string> = {
  MSK: "Москва",
  SPB: "СПб",
  EKB: "Екатеринбург",
  KRD: "Краснодар",
};

export function computeMedianCostPerM2(
  offices: readonly MapOfficePoint[],
): number {
  const values = offices
    .map((o) => o.cost_per_m2)
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);

  if (values.length === 0) {
    return 0;
  }
  const mid = Math.floor(values.length / 2);
  if (values.length % 2 === 0) {
    return (values[mid - 1] + values[mid]) / 2;
  }
  return values[mid];
}

export function getMarkerVisual(
  point: MapOfficePoint,
  mode: MapColorMode,
  medianCostPerM2: number,
): MarkerVisual {
  if (mode === "efficiency_class") {
    if (
      point.efficiency_class === "A++" ||
      point.efficiency_class === "A+" ||
      point.efficiency_class === "A"
    ) {
      return {
        tone: "green",
        hex: "#059669",
        pulse: false,
        legendLabel: "Классы A++ / A+ / A",
      };
    }
    if (point.efficiency_class === "B" || point.efficiency_class === "C") {
      return {
        tone: "amber",
        hex: "#D97706",
        pulse: false,
        legendLabel: "Классы B / C",
      };
    }
    return {
      tone: "red",
      hex: "#DC2626",
      pulse: point.efficiency_class === "E" || point.is_safety_alert,
      legendLabel: "Классы D / E",
    };
  }

  if (mode === "cost_per_m2") {
    if (medianCostPerM2 <= 0) {
      return {
        tone: "green",
        hex: "#059669",
        pulse: false,
        legendLabel: "Низкие удельные затраты",
      };
    }
    if (point.cost_per_m2 > medianCostPerM2 * 1.15) {
      return {
        tone: "red",
        hex: "#DC2626",
        pulse: point.status === "critical",
        legendLabel: "Выше медианы >15%",
      };
    }
    if (point.cost_per_m2 > medianCostPerM2 * 0.95) {
      return {
        tone: "amber",
        hex: "#D97706",
        pulse: false,
        legendLabel: "Около медианы",
      };
    }
    return {
      tone: "green",
      hex: "#059669",
      pulse: false,
      legendLabel: "Ниже медианы",
    };
  }

  if (point.status === "critical") {
    return {
      tone: "red",
      hex: "#DC2626",
      pulse: true,
      legendLabel: "Критичная аномалия / ИБ-алерт",
    };
  }
  if (point.status === "warning") {
    return {
      tone: "amber",
      hex: "#D97706",
      pulse: false,
      legendLabel: "Требует внимания",
    };
  }
  return {
    tone: "green",
    hex: "#059669",
    pulse: false,
    legendLabel: "Норма",
  };
}

export function filterMapPoints(
  offices: readonly MapOfficePoint[],
  filters: {
    regionId?: number | null;
    officeTypeCode?: string | null;
    onlyProblems?: boolean;
  },
): MapOfficePoint[] {
  return offices.filter((point) => {
    if (
      filters.regionId !== undefined &&
      filters.regionId !== null &&
      point.region_id !== filters.regionId
    ) {
      return false;
    }
    if (
      filters.officeTypeCode &&
      point.office_type_code !== filters.officeTypeCode
    ) {
      return false;
    }
    if (filters.onlyProblems && point.status === "ok") {
      return false;
    }
    return true;
  });
}

export function getRegionTargetView(
  regionId: number | null,
  regions: readonly RegionOut[],
): { center: [number, number]; zoom: number } {
  if (regionId === null) {
    return NETWORK_DEFAULT_VIEW;
  }
  const matched = regions.find((r) => r.id === regionId);
  if (!matched) {
    return NETWORK_DEFAULT_VIEW;
  }
  return {
    center: [matched.center_lat, matched.center_lon],
    zoom: matched.default_zoom || 10,
  };
}

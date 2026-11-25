import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { OfficePopup } from "@/components/map/OfficePopup";
import {
  NETWORK_DEFAULT_VIEW,
  computeMedianCostPerM2,
  filterMapPoints,
  getMarkerVisual,
  getRegionTargetView,
} from "@/lib/mapUtils";
import type { MapOfficePoint, RegionOut } from "@/types/map";

const SAMPLE_OFFICES: MapOfficePoint[] = [
  {
    id: 1,
    postal_code: "101000",
    name: "ОПС №101000 Главпочтамт",
    address: "г. Москва, ул. Мясницкая, 26",
    region_id: 1,
    office_type_code: "flagship",
    lat: 55.7623,
    lon: 37.6383,
    efficiency_class: "D",
    status: "critical",
    is_safety_alert: false,
    cost_rub_month: 85000,
    cost_per_m2: 293.1,
    top_problem_title: "Перерасход электроэнергии (+34.0%)",
    potential_saving_rub_month: 14200,
  },
  {
    id: 2,
    postal_code: "350000",
    name: "ОПС №350000 Краснодар",
    address: "г. Краснодар, ул. Красная, 72",
    region_id: 4,
    office_type_code: "flagship",
    lat: 45.0328,
    lon: 38.9762,
    efficiency_class: "B",
    status: "warning",
    is_safety_alert: false,
    cost_rub_month: 41000,
    cost_per_m2: 178.2,
    top_problem_title: "Риск просрочки поверки (261-ФЗ) (+50.0%)",
    potential_saving_rub_month: 3200,
  },
  {
    id: 3,
    postal_code: "125009",
    name: "ОПС №125009 Тверское",
    address: "г. Москва, ул. Тверская, 9",
    region_id: 1,
    office_type_code: "urban",
    lat: 55.7604,
    lon: 37.6095,
    efficiency_class: "A++",
    status: "ok",
    is_safety_alert: false,
    cost_rub_month: 14000,
    cost_per_m2: 103.7,
    top_problem_title: null,
    potential_saving_rub_month: 0,
  },
];

const SAMPLE_REGIONS: RegionOut[] = [
  {
    id: 1,
    code: "MSK",
    name: "Москва и область",
    center_lat: 55.7558,
    center_lon: 37.6173,
    default_zoom: 10,
  },
];

describe("mapUtils.ts — marker color mapping, filtering and flyTo views", () => {
  it("maps status mode colors with pulsing red for critical", () => {
    const median = computeMedianCostPerM2(SAMPLE_OFFICES);
    expect(median).toBeCloseTo(178.2, 1);

    const critical = getMarkerVisual(SAMPLE_OFFICES[0], "status", median);
    expect(critical.tone).toBe("red");
    expect(critical.pulse).toBe(true);

    const warning = getMarkerVisual(SAMPLE_OFFICES[1], "status", median);
    expect(warning.tone).toBe("amber");
    expect(warning.pulse).toBe(false);

    const ok = getMarkerVisual(SAMPLE_OFFICES[2], "status", median);
    expect(ok.tone).toBe("green");
    expect(ok.pulse).toBe(false);
  });

  it("maps efficiency_class and cost_per_m2 modes accurately", () => {
    const median = computeMedianCostPerM2(SAMPLE_OFFICES);

    expect(
      getMarkerVisual(SAMPLE_OFFICES[2], "efficiency_class", median).tone,
    ).toBe("green");
    expect(
      getMarkerVisual(SAMPLE_OFFICES[1], "efficiency_class", median).tone,
    ).toBe("amber");
    expect(
      getMarkerVisual(SAMPLE_OFFICES[0], "efficiency_class", median).tone,
    ).toBe("red");

    expect(getMarkerVisual(SAMPLE_OFFICES[0], "cost_per_m2", median).tone).toBe(
      "red",
    );
    expect(getMarkerVisual(SAMPLE_OFFICES[1], "cost_per_m2", median).tone).toBe(
      "amber",
    );
    expect(getMarkerVisual(SAMPLE_OFFICES[2], "cost_per_m2", median).tone).toBe(
      "green",
    );
  });

  it("filters map points by region, type, and onlyProblems", () => {
    expect(filterMapPoints(SAMPLE_OFFICES, { onlyProblems: true })).toHaveLength(
      2,
    );
    expect(
      filterMapPoints(SAMPLE_OFFICES, { regionId: 1, officeTypeCode: "urban" }),
    ).toHaveLength(1);
    expect(getRegionTargetView(null, SAMPLE_REGIONS)).toEqual(
      NETWORK_DEFAULT_VIEW,
    );
    expect(getRegionTargetView(1, SAMPLE_REGIONS)).toEqual({
      center: [55.7558, 37.6173],
      zoom: 10,
    });
  });
});

describe("OfficePopup.tsx", () => {
  it("renders office details and triggers open and AI actions", () => {
    const onOpenOffice = vi.fn();
    const onAnalyzeWithAI = vi.fn();

    render(
      <OfficePopup
        point={SAMPLE_OFFICES[0]}
        onOpenOffice={onOpenOffice}
        onAnalyzeWithAI={onAnalyzeWithAI}
      />,
    );

    expect(screen.getByText("ОПС №101000 Главпочтамт")).toBeInTheDocument();
    expect(screen.getByText("Класс D")).toBeInTheDocument();
    expect(
      screen.getByText("Перерасход электроэнергии (+34.0%)"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Открыть отделение"));
    expect(onOpenOffice).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByText("Разобрать с ИИ"));
    expect(onAnalyzeWithAI).toHaveBeenCalledWith(SAMPLE_OFFICES[0]);
  });
});

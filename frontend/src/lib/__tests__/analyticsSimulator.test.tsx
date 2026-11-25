import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as analyticsReportsApi from "@/api/analyticsReports";
import { ToastProvider } from "@/components/ui/toast";
import { AIProvider } from "@/context/AIContext";
import { AnalyticsPage } from "@/pages/AnalyticsPage";
import { HrRatingPage } from "@/pages/HrRatingPage";

vi.mock("@/components/charts/EChartBox", () => ({
  EChartBox: ({ className }: { className?: string }) => (
    <div data-testid="echart-mock" className={className} />
  ),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: 1,
      email: "regional@post-energy.ru",
      full_name: "Елена Волкова",
      role: "admin" as const,
      region_id: null,
      post_office_id: null,
    },
    isLoading: false,
    isAuthenticated: true,
    login: vi.fn(),
    demoSwitch: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("@/api/analyticsReports", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/analyticsReports")>();
  return {
    ...actual,
    fetchRegionsAndOffices: vi.fn(),
    fetchCompareOffices: vi.fn(),
    fetchAnomaliesList: vi.fn(),
    fetchRecommendationsList: vi.fn(),
    simulateWhatIf: vi.fn(),
    fetchHrRatingList: vi.fn(),
  };
});

describe("What-If Simulator & HR Rating UI (T-18)", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("updates What-If simulator KPIs and 261-FZ badge when sliders change", async () => {
    vi.mocked(analyticsReportsApi.fetchRegionsAndOffices).mockResolvedValue({
      regions: [
        {
          id: 1,
          code: "MSK",
          name: "Москва",
          center_lat: 55.75,
          center_lon: 37.61,
          zoom_level: 10,
        },
      ],
      offices: [],
    });
    vi.mocked(analyticsReportsApi.fetchCompareOffices).mockResolvedValue([]);

    vi.mocked(analyticsReportsApi.simulateWhatIf)
      .mockResolvedValueOnce({
        baseline_cost_year_rub: 22000000,
        projected_cost_year_rub: 20790000,
        saving_year_rub: 1210000,
        saving_pct: 5.5,
        capex_rub: 2420000,
        payback_months: 24.0,
        fz261_achieved: true,
        by_resource: [
          {
            resource_type: "electricity",
            baseline_year_rub: 12000000,
            projected_year_rub: 11000000,
            saving_year_rub: 1000000,
            saving_pct: 8.3,
          },
        ],
      })
      .mockResolvedValueOnce({
        baseline_cost_year_rub: 22000000,
        projected_cost_year_rub: 21560000,
        saving_year_rub: 440000,
        saving_pct: 2.0,
        capex_rub: 950000,
        payback_months: 25.9,
        fz261_achieved: false,
        by_resource: [
          {
            resource_type: "electricity",
            baseline_year_rub: 12000000,
            projected_year_rub: 11560000,
            saving_year_rub: 440000,
            saving_pct: 3.7,
          },
        ],
      });

    render(
      <MemoryRouter initialEntries={["/analytics?tab=what-if"]}>
        <ToastProvider>
          <AIProvider>
            <AnalyticsPage />
          </AIProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const savingRub = await screen.findByTestId("what-if-saving-rub");
    expect(savingRub).toHaveTextContent(/1\s*210\s*000\s*₽/i);
    expect(screen.getByTestId("what-if-saving-pct")).toHaveTextContent(/−5,5%/i);
    expect(screen.getByText(/Цель 261-ФЗ достигнута/i)).toBeInTheDocument();

    const ledSlider = screen.getByLabelText(/Замена освещения на LED/i);
    fireEvent.change(ledSlider, { target: { value: "10" } });

    await waitFor(() => {
      expect(analyticsReportsApi.simulateWhatIf).toHaveBeenCalledTimes(2);
    });

    expect(analyticsReportsApi.simulateWhatIf).toHaveBeenLastCalledWith(
      expect.objectContaining({
        scope: "network",
        measures: expect.objectContaining({
          led_upgrade: 10,
        }),
      }),
    );

    expect(await screen.findByTestId("what-if-saving-rub")).toHaveTextContent(
      /440\s*000\s*₽/i,
    );
    expect(screen.getByTestId("what-if-saving-pct")).toHaveTextContent(/−2%/i);
    expect(screen.getByText(/Цель −3% не достигнута/i)).toBeInTheDocument();
  });

  it("renders HR rating podium Top-3, saved staff hours widget and score table", async () => {
    vi.mocked(analyticsReportsApi.fetchRegionsAndOffices).mockResolvedValue({
      regions: [
        {
          id: 1,
          code: "MSK",
          name: "Москва",
          center_lat: 55.75,
          center_lon: 37.61,
          zoom_level: 10,
        },
      ],
      offices: [],
    });

    vi.mocked(analyticsReportsApi.fetchHrRatingList).mockResolvedValue({
      saved_staff_hours_month: 48,
      ranking: [
        {
          rank: 1,
          post_office_id: 1,
          postal_code: "101000",
          name: "Флагман Москва",
          region_name: "Москва",
          efficiency_class: "A++",
          total_score: 96.4,
          energy_score: 98.0,
          sla_score: 95.0,
          discipline_score: 94.5,
          yoy_energy_delta_pct: -8.2,
        },
        {
          rank: 2,
          post_office_id: 2,
          postal_code: "190000",
          name: "ОПС Невский",
          region_name: "Санкт-Петербург",
          efficiency_class: "A+",
          total_score: 92.1,
          energy_score: 93.0,
          sla_score: 91.0,
          discipline_score: 91.5,
          yoy_energy_delta_pct: -5.4,
        },
        {
          rank: 3,
          post_office_id: 3,
          postal_code: "620000",
          name: "ОПС Ленина",
          region_name: "Екатеринбург",
          efficiency_class: "A",
          total_score: 88.7,
          energy_score: 89.0,
          sla_score: 88.0,
          discipline_score: 89.0,
          yoy_energy_delta_pct: -4.1,
        },
      ],
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <AIProvider>
            <HrRatingPage />
          </AIProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const hours = await screen.findByTestId("saved-staff-hours");
    expect(hours).toHaveTextContent(/48\s*ч\s*\/\s*мес/i);
    expect(screen.getByText(/1 место · Лидер сети/i)).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: /Энергия \(50%\)/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: /SLA \(30%\)/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: /Дисциплина \(20%\)/i }),
    ).toBeInTheDocument();
  });
});

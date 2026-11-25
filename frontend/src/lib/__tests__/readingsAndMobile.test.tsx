import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/client";
import * as readingsApi from "@/api/readings";
import { ToastProvider } from "@/components/ui/toast";
import { AIProvider } from "@/context/AIContext";
import { MyOfficePage } from "@/pages/MyOfficePage";
import {
  ReadingsPage,
  calculateReadingPreview,
  extractPossibleTypoError,
} from "@/pages/ReadingsPage";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: 10,
      email: "staff@post-energy.ru",
      full_name: "Иван Петров",
      role: "staff" as const,
      region_id: 1,
      post_office_id: 1,
    },
    isLoading: false,
    isAuthenticated: true,
    login: vi.fn(),
    demoSwitch: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("@/api/readings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/readings")>();
  return {
    ...actual,
    fetchOfficesForSelect: vi.fn(),
    fetchMyOfficeDetail: vi.fn(),
    fetchOfficeMetersList: vi.fn(),
    fetchReadingsList: vi.fn(),
    submitReading: vi.fn(),
    ocrMeterPhoto: vi.fn(),
    fetchTasksList: vi.fn(),
    createTaskItem: vi.fn(),
    updateTaskItem: vi.fn(),
    fetchHrRating: vi.fn(),
  };
});

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <AIProvider>{ui}</AIProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe("Readings calculations and 409 POSSIBLE_TYPO handling", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("calculates live delta and estimated rub cost and catches negative delta", () => {
    const ok = calculateReadingPreview("10500,5", 10000, false, 6.5);
    expect(ok.parsedValue).toBe(10500.5);
    expect(ok.delta).toBe(500.5);
    expect(ok.estimatedCostRub).toBe(3253.25);
    expect(ok.isNegativeWithoutReset).toBe(false);

    const negative = calculateReadingPreview("9900", 10000, false, 6.5);
    expect(negative.isNegativeWithoutReset).toBe(true);
    expect(negative.estimatedCostRub).toBeNull();

    const reset = calculateReadingPreview("120", 10000, true, 6.5);
    expect(reset.isNegativeWithoutReset).toBe(false);
    expect(reset.delta).toBe(120);
    expect(reset.estimatedCostRub).toBe(780);
  });

  it("extracts POSSIBLE_TYPO payload from ApiError(409)", () => {
    const err = new ApiError(
      "Расход в 5.4 раза выше среднего",
      409,
      "POSSIBLE_TYPO",
      {
        code: "POSSIBLE_TYPO",
        message: "Расход (5400) в 5.4 раза выше среднего за 6 мес (1000).",
        calculated_consumption: 5400,
        avg_6m: 1000,
      },
    );
    const parsed = extractPossibleTypoError(err);
    expect(parsed).toEqual({
      code: "POSSIBLE_TYPO",
      message: "Расход (5400) в 5.4 раза выше среднего за 6 мес (1000).",
      calculated_consumption: 5400,
      avg_6m: 1000,
    });
  });

  it("handles HTTP 409 POSSIBLE_TYPO on ReadingsPage with checkbox, reason and retry submit", async () => {
    vi.mocked(readingsApi.fetchOfficesForSelect).mockResolvedValue([
      {
        id: 1,
        postal_code: "101000",
        name: "Главпочтамт Москва",
        region_id: 1,
        region_name: "Москва",
        address: "Мясницкая ул., 26",
        efficiency_class: "B",
        status: "ok",
      },
    ]);

    vi.mocked(readingsApi.fetchOfficeMetersList).mockResolvedValue([
      {
        id: 11,
        post_office_id: 1,
        resource_type: "electricity",
        serial_number: "EL-101-A",
        unit: "кВт·ч",
        installed_at: "2023-01-10",
        verification_interval_months: 72,
        next_verification_date: "2029-01-10",
        is_active: true,
        last_reading_value: 10000,
        last_reading_date: "2026-10-25",
        days_to_verification: 1142,
        verification_status: "ok",
      },
    ]);

    vi.mocked(readingsApi.fetchReadingsList).mockResolvedValue({
      items: [
        {
          id: 1,
          meter_id: 11,
          post_office_id: 1,
          postal_code: "101000",
          post_office_name: "Главпочтамт Москва",
          resource_type: "electricity",
          unit: "кВт·ч",
          period_year: 2026,
          period_month: 10,
          reading_date: "2026-10-25",
          value_cumulative: 10000,
          consumption: 1000,
          cost_rub: 6500,
          is_counter_reset: false,
          validation_status: "valid",
          validation_note: null,
          source: "manual",
          created_at: "2026-10-25T10:00:00Z",
        },
      ],
      total: 1,
    });

    vi.mocked(readingsApi.submitReading)
      .mockRejectedValueOnce(
        new ApiError("Возможна опечатка", 409, "POSSIBLE_TYPO", {
          code: "POSSIBLE_TYPO",
          message: "Расход (5400.000) в 5.4 раза выше среднего за 6 мес (1000.000).",
          calculated_consumption: 5400,
          avg_6m: 1000,
        }),
      )
      .mockResolvedValueOnce({
        reading: {
          id: 99,
          meter_id: 11,
          post_office_id: 1,
          postal_code: "101000",
          post_office_name: "Главпочтамт Москва",
          resource_type: "electricity",
          unit: "кВт·ч",
          period_year: 2026,
          period_month: 11,
          reading_date: "2026-11-25",
          value_cumulative: 15400,
          consumption: 5400,
          cost_rub: 35100,
          is_counter_reset: false,
          validation_status: "confirmed_anomaly",
          validation_note: "Включены тепловые завесы",
          source: "manual",
          created_at: "2026-11-25T12:00:00Z",
        },
        recalculated_anomalies: [],
      });

    renderWithProviders(<ReadingsPage />);

    const input = await screen.findByLabelText(/Текущее показание/i);
    fireEvent.change(input, { target: { value: "15400" } });

    expect(screen.getByTestId("live-reading-preview")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Передать показание/i }));

    const typoCard = await screen.findByTestId("possible-typo-card");
    expect(typoCard).toBeInTheDocument();
    expect(typoCard).toHaveTextContent(/5\.4 раза выше среднего/i);

    const confirmBtn = screen.getByRole("button", {
      name: /Отправить с подтверждением/i,
    });
    expect(confirmBtn).toBeDisabled();

    fireEvent.click(
      screen.getByRole("checkbox", { name: /Подтверждаю, что показание/i }),
    );
    fireEvent.change(screen.getByLabelText(/Причина повышенного расхода/i), {
      target: { value: "Включены тепловые завесы" },
    });

    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(readingsApi.submitReading).toHaveBeenCalledTimes(2);
    });

    expect(readingsApi.submitReading).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        meter_id: 11,
        value_cumulative: 15400,
        confirm_anomaly: true,
        validation_note: "Включены тепловые завесы",
      }),
    );

    expect(
      await screen.findByText(/Последняя отправка принята/i),
    ).toBeInTheDocument();
  });

  it("displays selectable meter chips when OCR detects two water meters on a photo", async () => {
    vi.mocked(readingsApi.fetchOfficesForSelect).mockResolvedValue([
      {
        id: 1,
        postal_code: "101000",
        name: "Главпочтамт Москва",
        region_id: 1,
        region_name: "Москва",
        address: "Мясницкая ул., 26",
        efficiency_class: "D",
        status: "critical",
      },
    ]);
    vi.mocked(readingsApi.fetchOfficeMetersList).mockResolvedValue([
      {
        id: 12,
        post_office_id: 1,
        resource_type: "water",
        serial_number: "WT-101000-02",
        unit: "м³",
        installed_at: "2023-03-01",
        verification_interval_months: 48,
        next_verification_date: "2028-06-15",
        is_active: true,
        last_reading_value: 100,
        last_reading_date: "2026-10-24",
        days_to_verification: 560,
        verification_status: "ok",
      },
    ]);
    vi.mocked(readingsApi.fetchReadingsList).mockResolvedValue({
      items: [],
      total: 0,
    });
    vi.mocked(readingsApi.ocrMeterPhoto).mockResolvedValue({
      recognized_value: 142.5,
      confidence: 0.98,
      raw_text: "00142.5",
      mode: "llm",
      meters: [
        {
          label: "Холодная вода",
          resource_type: "water",
          recognized_value: 142.5,
          confidence: 0.98,
          raw_text: "00142.5",
        },
        {
          label: "Горячая вода",
          resource_type: "water",
          recognized_value: 89.3,
          confidence: 0.97,
          raw_text: "00089.3",
        },
      ],
    });

    const { container } = renderWithProviders(<ReadingsPage />);
    await screen.findByLabelText(/Текущее показание/i);

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array([137, 80, 78, 71])], "meters.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [file] } });

    const hotBtn = await screen.findByRole("button", {
      name: /Горячая вода/i,
    });
    expect(screen.getByLabelText(/Текущее показание/i)).toHaveValue("142.5");

    fireEvent.click(hotBtn);
    expect(screen.getByLabelText(/Текущее показание/i)).toHaveValue("89.3");
  });
});

describe("MyOfficePage mobile layout (390px) and task workflows", () => {
  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 390,
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders without horizontal overflow classes and supports completing a task and reporting a fault", async () => {
    const today = new Date();
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

    vi.mocked(readingsApi.fetchMyOfficeDetail).mockResolvedValue({
      id: 1,
      postal_code: "101000",
      name: "ОПС Мясницкая",
      region_id: 1,
      region_name: "Москва",
      office_type_code: "urban",
      address: "ул. Мясницкая, д. 26",
      area_m2: 140,
      work_schedule: "Пн-Сб 08:00-20:00",
      heating_type: "central",
      manager_name: "А. Сидорова",
      engineer_name: "В. Кузнецов",
      efficiency_class: "A",
      status: "ok",
      is_safety_alert: false,
      open_anomalies_count: 0,
      latest_kpis: {
        period_year: 2026,
        period_month: 11,
        cost_rub_month: 24500,
        cost_per_m2: 175,
        cost_per_visitor: 4.5,
        potential_saving_rub_month: 1200,
      },
    });

    vi.mocked(readingsApi.fetchOfficeMetersList).mockResolvedValue([
      {
        id: 11,
        post_office_id: 1,
        resource_type: "electricity",
        serial_number: "EL-101-A",
        unit: "кВт·ч",
        installed_at: "2023-01-10",
        verification_interval_months: 72,
        next_verification_date: "2029-01-10",
        is_active: true,
        last_reading_value: 10000,
        last_reading_date: "2026-10-25",
        days_to_verification: 1142,
        verification_status: "ok",
      },
    ]);

    vi.mocked(readingsApi.fetchTasksList).mockResolvedValue([
      {
        id: 501,
        post_office_id: 1,
        postal_code: "101000",
        post_office_name: "ОПС Мясницкая",
        meter_id: null,
        task_type_code: "cleaning",
        title: "Уборка клиентского зала и контроль закрытия дверей",
        description: null,
        contractor_name: null,
        status: "planned",
        due_date: todayIso,
        completed_at: null,
        recurrence_rule: null,
        estimated_cost_rub: null,
        actual_cost_rub: null,
        proof_photo_url: null,
        custom_fields: {},
        created_by: 1,
        created_at: "2026-11-25T08:00:00Z",
      },
    ]);

    vi.mocked(readingsApi.fetchHrRating).mockResolvedValue({
      saved_staff_hours_month: 48,
      ranking: [
        {
          rank: 3,
          post_office_id: 1,
          postal_code: "101000",
          name: "ОПС Мясницкая",
          region_name: "Москва",
          efficiency_class: "A",
          total_score: 91.4,
          energy_score: 94.0,
          sla_score: 90.0,
          discipline_score: 88.0,
          yoy_energy_delta_pct: -6.2,
        },
      ],
    });

    vi.mocked(readingsApi.updateTaskItem).mockResolvedValue({
      id: 501,
      post_office_id: 1,
      postal_code: "101000",
      post_office_name: "ОПС Мясницкая",
      meter_id: null,
      task_type_code: "cleaning",
      title: "Уборка клиентского зала и контроль закрытия дверей",
      description: null,
      contractor_name: null,
      status: "done",
      due_date: todayIso,
      completed_at: "2026-11-25T15:00:00Z",
      recurrence_rule: null,
      estimated_cost_rub: null,
      actual_cost_rub: null,
      proof_photo_url: null,
      custom_fields: {},
      created_by: 1,
      created_at: "2026-11-25T08:00:00Z",
    });

    vi.mocked(readingsApi.createTaskItem).mockResolvedValue({
      id: 502,
      post_office_id: 1,
      postal_code: "101000",
      post_office_name: "ОПС Мясницкая",
      meter_id: null,
      task_type_code: "repair",
      title: "Подтекает кран в санузле",
      description: "Нужен сантехник",
      contractor_name: null,
      status: "planned",
      due_date: todayIso,
      completed_at: null,
      recurrence_rule: null,
      estimated_cost_rub: null,
      actual_cost_rub: null,
      proof_photo_url: null,
      custom_fields: {},
      created_by: 10,
      created_at: "2026-11-25T15:10:00Z",
    });

    renderWithProviders(<MyOfficePage />);

    const pageRoot = await screen.findByTestId("my-office-page");
    expect(pageRoot.className).toContain("overflow-x-hidden");
    expect(pageRoot.className).toContain("min-w-0");
    expect(pageRoot.className).toContain("w-full");
    expect(pageRoot.innerHTML).not.toMatch(/min-w-\[/);

    expect(screen.getByText(/ОПС №101000 · ОПС Мясницкая/i)).toBeInTheDocument();
    expect(screen.getByText("#3")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Передать показания счётчиков/i }),
    ).toBeInTheDocument();

    // Mark today's task done
    fireEvent.click(screen.getByRole("button", { name: /Выполнено/i }));
    await waitFor(() => {
      expect(readingsApi.updateTaskItem).toHaveBeenCalledWith(501, {
        status: "done",
      });
    });

    // Report fault modal
    fireEvent.click(
      screen.getByRole("button", { name: /Сообщить о неисправности/i }),
    );
    fireEvent.change(screen.getByLabelText(/Что произошло/i), {
      target: { value: "Подтекает кран в санузле" },
    });
    fireEvent.change(screen.getByLabelText(/Комментарий для инженера/i), {
      target: { value: "Нужен сантехник" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Отправить заявку/i }));

    await waitFor(() => {
      expect(readingsApi.createTaskItem).toHaveBeenCalledWith(
        expect.objectContaining({
          post_office_id: 1,
          task_type_code: "repair",
          title: "Подтекает кран в санузле",
        }),
      );
    });
  });
});

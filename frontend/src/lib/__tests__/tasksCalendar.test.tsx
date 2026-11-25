import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as constructorApi from "@/api/constructor";
import * as tasksApi from "@/api/tasks";
import { ToastProvider } from "@/components/ui/toast";
import { AIProvider } from "@/context/AIContext";
import {
  TasksPage,
  buildCalendarMonthGrid,
  canUndoTaskCompletion,
  isTaskOverdue,
} from "@/pages/TasksPage";
import type { TaskOut } from "@/types/domain";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: 1,
      email: "ops@post-energy.ru",
      full_name: "Дмитрий Соколов",
      role: "ops" as const,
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

vi.mock("@/api/tasks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/tasks")>();
  return {
    ...actual,
    fetchTasks: vi.fn(),
    fetchVerificationsRisk: vi.fn(),
    fetchOfficesOptions: vi.fn(),
    fetchMetersForOffice: vi.fn(),
    createTask: vi.fn(),
    updateTask: vi.fn(),
    uploadTaskProofPhoto: vi.fn(),
  };
});

vi.mock("@/api/constructor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/constructor")>();
  return {
    ...actual,
    fetchCustomFields: vi.fn(),
    fetchDictionaries: vi.fn(),
  };
});

function makeTask(partial: Partial<TaskOut> & { id: number; due_date: string }): TaskOut {
  return {
    post_office_id: 1,
    postal_code: "101000",
    post_office_name: "Главпочтамт Москва",
    meter_id: null,
    task_type_code: "to",
    title: `Задача #${partial.id}`,
    description: null,
    contractor_name: "ООО «Сервис»",
    status: "planned",
    completed_at: null,
    recurrence_rule: null,
    estimated_cost_rub: 5000,
    actual_cost_rub: null,
    proof_photo_url: null,
    custom_fields: {},
    created_by: 1,
    created_at: "2026-11-01T08:00:00Z",
    ...partial,
  };
}

function renderTasksPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <AIProvider>
          <TasksPage />
        </AIProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe("Calendar month grouping & 261-FZ risk banner (T-17)", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("groups tasks accurately by calendar day cells (Monday-first grid)", () => {
    const sampleTasks: TaskOut[] = [
      makeTask({ id: 1, due_date: "2026-11-05", title: "ТО ИТП" }),
      makeTask({ id: 2, due_date: "2026-11-05", title: "Уборка зала" }),
      makeTask({ id: 3, due_date: "2026-11-18", title: "Поверка счётчика" }),
    ];

    // November 2026: 1 Nov is Sunday (6 leading days from October: 26..31)
    const cells = buildCalendarMonthGrid(2026, 11, sampleTasks);
    expect(cells.length).toBe(42);
    expect(cells[0].dateIso).toBe("2026-10-26");
    expect(cells[0].inCurrentMonth).toBe(false);
    expect(cells[6].dateIso).toBe("2026-11-01");
    expect(cells[6].inCurrentMonth).toBe(true);

    const nov5 = cells.find((c) => c.dateIso === "2026-11-05");
    expect(nov5?.tasks.map((t) => t.id)).toEqual([1, 2]);

    const nov18 = cells.find((c) => c.dateIso === "2026-11-18");
    expect(nov18?.tasks.map((t) => t.id)).toEqual([3]);

    const nov12 = cells.find((c) => c.dateIso === "2026-11-12");
    expect(nov12?.tasks).toEqual([]);
  });

  it("detects overdue tasks by status or past due_date", () => {
    expect(
      isTaskOverdue({ status: "overdue", due_date: "2026-11-30" }, "2026-11-25"),
    ).toBe(true);
    expect(
      isTaskOverdue({ status: "planned", due_date: "2026-11-10" }, "2026-11-25"),
    ).toBe(true);
    expect(
      isTaskOverdue({ status: "done", due_date: "2026-11-10" }, "2026-11-25"),
    ).toBe(false);
    expect(
      isTaskOverdue({ status: "planned", due_date: "2026-11-28" }, "2026-11-25"),
    ).toBe(false);
  });

  it("renders 261-FZ verification risk banner, highlights overdue tasks in red, and filters verification tasks", async () => {
    vi.mocked(tasksApi.fetchOfficesOptions).mockResolvedValue({
      items: [
        {
          id: 1,
          postal_code: "101000",
          name: "Главпочтамт Москва",
          region_id: 1,
          region_name: "Москва",
          office_type_code: "flagship",
          address: "Мясницкая, 26",
          lat: 55.76,
          lon: 37.63,
          area_m2: 1200,
          floors: 3,
          monthly_visitors: 18000,
          heating_type: "central",
          efficiency_class: "B",
          status: "warning",
          is_safety_alert: false,
          cost_rub_month: 85000,
          cost_per_m2: 70.8,
          open_anomalies_count: 1,
          custom_fields: {},
        },
      ],
      total: 1,
    });

    vi.mocked(constructorApi.fetchCustomFields).mockResolvedValue([]);
    vi.mocked(constructorApi.fetchDictionaries).mockResolvedValue([]);

    vi.mocked(tasksApi.fetchVerificationsRisk).mockResolvedValue({
      total_risk_rub_month: 11400,
      items: [
        {
          meter_id: 7,
          post_office_id: 1,
          postal_code: "101000",
          post_office_name: "Главпочтамт Москва",
          resource_type: "heat",
          serial_number: "HT-900",
          next_verification_date: "2026-11-10",
          days_left: -15,
          severity: "critical",
          risk_rub_month: 7400,
        },
        {
          meter_id: 8,
          post_office_id: 1,
          postal_code: "101000",
          post_office_name: "Главпочтамт Москва",
          resource_type: "water",
          serial_number: "WT-220",
          next_verification_date: "2026-12-05",
          days_left: 10,
          severity: "warning",
          risk_rub_month: 4000,
        },
      ],
    });

    vi.mocked(tasksApi.fetchTasks).mockResolvedValue([
      makeTask({
        id: 101,
        due_date: "2026-11-10",
        task_type_code: "verification",
        status: "overdue",
        title: "Просроченная поверка теплосчётчика",
      }),
      makeTask({
        id: 102,
        due_date: "2026-11-26",
        task_type_code: "to",
        status: "planned",
        title: "Плановое ТО вентиляции",
      }),
    ]);

    renderTasksPage();

    const banner = await screen.findByTestId("verifications-risk-banner");
    expect(banner).toHaveTextContent(/11\s*400\s*₽/i);
    expect(banner).toHaveTextContent(/Приборов в риске:\s*2/i);

    const overdueBtn = await screen.findByRole("button", {
      name: /Просроченная поверка теплосчётчика/i,
    });
    expect(overdueBtn.className).toContain("text-red-700");
    expect(overdueBtn.className).toContain("bg-red-50");

    // Filter verification risk tasks
    const filterBtn = screen.getByRole("button", {
      name: /Отфильтровать поверки \(2\)/i,
    });
    fireEvent.click(filterBtn);

    await waitFor(() => {
      expect(tasksApi.fetchTasks).toHaveBeenLastCalledWith(
        expect.objectContaining({
          task_type_code: "verification",
        }),
      );
    });
  });

  it("enforces 15-minute undo window in canUndoTaskCompletion and renders undo button in list view", async () => {
    const nowMs = Date.now();
    const recentIso = new Date(nowMs - 5 * 60 * 1000).toISOString();
    const expiredIso = new Date(nowMs - 20 * 60 * 1000).toISOString();

    expect(canUndoTaskCompletion({ status: "done", completed_at: recentIso }, nowMs)).toBe(
      true,
    );
    expect(canUndoTaskCompletion({ status: "done", completed_at: expiredIso }, nowMs)).toBe(
      false,
    );

    vi.mocked(tasksApi.fetchOfficesOptions).mockResolvedValue({
      items: [],
      total: 0,
    });
    vi.mocked(tasksApi.fetchVerificationsRisk).mockResolvedValue({
      total_risk_rub_month: 0,
      items: [],
    });
    vi.mocked(tasksApi.fetchTasks).mockResolvedValue([
      makeTask({
        id: 501,
        due_date: "2026-11-24",
        title: "Свежая выполненная задача",
        status: "done",
        completed_at: recentIso,
      }),
      makeTask({
        id: 502,
        due_date: "2026-11-24",
        title: "Старая выполненная задача",
        status: "done",
        completed_at: expiredIso,
      }),
    ]);
    vi.mocked(tasksApi.updateTask).mockResolvedValue(
      makeTask({
        id: 501,
        due_date: "2026-11-24",
        title: "Свежая выполненная задача",
        status: "in_progress",
        completed_at: null,
      }),
    );

    renderTasksPage();

    fireEvent.click(await screen.findByRole("button", { name: /Список задач/i }));

    const undoButtons = await screen.findAllByRole("button", {
      name: /Отменить выполнение/i,
    });
    expect(undoButtons).toHaveLength(1);

    fireEvent.click(undoButtons[0]);

    await waitFor(() => {
      expect(tasksApi.updateTask).toHaveBeenCalledWith(501, {
        status: "in_progress",
      });
    });
  });
});

import * as React from "react";
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  List,
  Plus,
  ShieldAlert,
  Wrench,
  X,
} from "lucide-react";

import { fetchCustomFields, fetchDictionaries } from "@/api/constructor";
import {
  createTask,
  fetchMetersForOffice,
  fetchOfficesOptions,
  fetchTasks,
  fetchVerificationsRisk,
  updateTask,
  uploadTaskProofPhoto,
  type VerificationRiskItem,
  type VerificationRiskResponse,
} from "@/api/tasks";
import { DynamicFieldsRenderer } from "@/components/dynamic/DynamicFieldsRenderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import { useAuth } from "@/context/AuthContext";
import { formatDate, formatNum, formatOfficeName, formatPeriod, formatRub } from "@/lib/format";
import {
  RESOURCE_LABELS,
  TASK_STATUS_LABELS,
  TASK_TYPE_LABELS,
  getLabel,
  type ResourceType,
  type TaskStatus,
  type TaskTypeCode,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type {
  CustomFieldDefOut,
  CustomFieldValue,
  DictionaryOut,
  MeterOut,
  OfficeListItem,
  TaskOut,
} from "@/types/domain";

export type TasksViewMode = "calendar" | "list";

export interface CalendarDayCell {
  dateIso: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  tasks: TaskOut[];
}

const WEEKDAY_HEADERS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] as const;

const TASK_TYPES: readonly TaskTypeCode[] = [
  "cleaning",
  "to",
  "verification",
  "repair",
];

const TASK_STATUSES: readonly TaskStatus[] = [
  "planned",
  "in_progress",
  "done",
  "overdue",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function isTaskOverdue(
  task: Pick<TaskOut, "status" | "due_date">,
  todayIso: string = getTodayIsoDate(),
): boolean {
  return (
    task.status === "overdue" ||
    (task.status !== "done" && task.due_date < todayIso)
  );
}

export const TASK_UNDO_WINDOW_MS = 15 * 60 * 1000;

export function canUndoTaskCompletion(
  task: Pick<TaskOut, "status" | "completed_at">,
  nowMs: number = Date.now(),
): boolean {
  if (task.status !== "done" || !task.completed_at) {
    return false;
  }
  const completedMs = new Date(task.completed_at).getTime();
  if (!Number.isFinite(completedMs)) {
    return false;
  }
  const elapsedMs = nowMs - completedMs;
  return elapsedMs >= 0 && elapsedMs <= TASK_UNDO_WINDOW_MS;
}

/**
 * Группирует задачи по дням выбранного месяца в 7-колоночную сетку (Пн..Вс).
 */
export function buildCalendarMonthGrid(
  year: number,
  month: number,
  tasks: readonly TaskOut[],
): CalendarDayCell[] {
  const tasksByDate = new Map<string, TaskOut[]>();
  for (const task of tasks) {
    const list = tasksByDate.get(task.due_date);
    if (list) {
      list.push(task);
    } else {
      tasksByDate.set(task.due_date, [task]);
    }
  }

  const firstDayOfMonth = new Date(year, month - 1, 1);
  // 0 = Monday .. 6 = Sunday
  const leadingEmptyDays = (firstDayOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalSlots = Math.ceil((leadingEmptyDays + daysInMonth) / 7) * 7;

  const prevMonthDate = new Date(year, month - 1, 0);
  const prevMonthYear = prevMonthDate.getFullYear();
  const prevMonthNum = prevMonthDate.getMonth() + 1;
  const daysInPrevMonth = prevMonthDate.getDate();

  const nextMonthDate = new Date(year, month, 1);
  const nextMonthYear = nextMonthDate.getFullYear();
  const nextMonthNum = nextMonthDate.getMonth() + 1;

  const cells: CalendarDayCell[] = [];
  for (let idx = 0; idx < totalSlots; idx++) {
    if (idx < leadingEmptyDays) {
      const dayNumber = daysInPrevMonth - leadingEmptyDays + idx + 1;
      const dateIso = formatIsoDate(prevMonthYear, prevMonthNum, dayNumber);
      cells.push({
        dateIso,
        dayNumber,
        inCurrentMonth: false,
        tasks: tasksByDate.get(dateIso) ?? [],
      });
    } else if (idx < leadingEmptyDays + daysInMonth) {
      const dayNumber = idx - leadingEmptyDays + 1;
      const dateIso = formatIsoDate(year, month, dayNumber);
      cells.push({
        dateIso,
        dayNumber,
        inCurrentMonth: true,
        tasks: tasksByDate.get(dateIso) ?? [],
      });
    } else {
      const dayNumber = idx - (leadingEmptyDays + daysInMonth) + 1;
      const dateIso = formatIsoDate(nextMonthYear, nextMonthNum, dayNumber);
      cells.push({
        dateIso,
        dayNumber,
        inCurrentMonth: false,
        tasks: tasksByDate.get(dateIso) ?? [],
      });
    }
  }

  return cells;
}

function parsePeriodYearMonth(period: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) {
    return { year: 2026, month: 11 };
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

function resolveTaskChipClasses(task: TaskOut, todayIso: string): string {
  if (isTaskOverdue(task, todayIso)) {
    return "border-red-300 bg-red-50 text-red-700 hover:bg-red-100";
  }
  if (task.status === "done") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100";
  }
  if (task.status === "in_progress") {
    return "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100";
  }
  return "border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100";
}

function resolveProofPhotoSrc(url: string): string {
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return url;
  }
  return url.startsWith("/") ? url : `/${url}`;
}

export function TasksPage() {
  const { user } = useAuth();
  const { period, setScreenContext } = useAI();
  const { showToast } = useToast();

  const todayIso = React.useMemo(() => getTodayIsoDate(), []);
  const initialYm = React.useMemo(() => parsePeriodYearMonth(period), [period]);

  const [viewMode, setViewMode] = React.useState<TasksViewMode>("calendar");
  const [calYear, setCalYear] = React.useState<number>(initialYm.year);
  const [calMonth, setCalMonth] = React.useState<number>(initialYm.month);

  // Filters
  const [officeFilter, setOfficeFilter] = React.useState<number | null>(
    user?.post_office_id ?? null,
  );
  const [typeFilter, setTypeFilter] = React.useState<string>("");
  const [statusFilter, setStatusFilter] = React.useState<string>("");
  const [contractorFilter, setContractorFilter] = React.useState<string>("");
  const [onlyRiskVerifications, setOnlyRiskVerifications] =
    React.useState<boolean>(false);
  const [showRiskDetails, setShowRiskDetails] = React.useState<boolean>(false);

  // Data
  const [tasks, setTasks] = React.useState<TaskOut[]>([]);
  const [riskData, setRiskData] =
    React.useState<VerificationRiskResponse | null>(null);
  const [offices, setOffices] = React.useState<OfficeListItem[]>([]);
  const [customFieldsDefs, setCustomFieldsDefs] = React.useState<
    CustomFieldDefOut[]
  >([]);
  const [dictionaries, setDictionaries] = React.useState<DictionaryOut[]>([]);
  const [loading, setLoading] = React.useState<boolean>(true);

  // Create modal
  const [createOpen, setCreateOpen] = React.useState<boolean>(false);
  const [creating, setCreating] = React.useState<boolean>(false);
  const [newOfficeId, setNewOfficeId] = React.useState<number>(
    user?.post_office_id ?? 1,
  );
  const [newOfficeMeters, setNewOfficeMeters] = React.useState<MeterOut[]>([]);
  const [newMeterId, setNewMeterId] = React.useState<string>("");
  const [newTaskType, setNewTaskType] = React.useState<TaskTypeCode>(
    user?.role === "staff" ? "repair" : "to",
  );
  const [newTitle, setNewTitle] = React.useState<string>("");
  const [newDueDate, setNewDueDate] = React.useState<string>(todayIso);
  const [newContractor, setNewContractor] = React.useState<string>("");
  const [newEstimatedCost, setNewEstimatedCost] = React.useState<string>("");
  const [newDescription, setNewDescription] = React.useState<string>("");
  const [newCustomFields, setNewCustomFields] = React.useState<
    Record<string, CustomFieldValue>
  >({});

  // Drawer view/complete task
  const [selectedTask, setSelectedTask] = React.useState<TaskOut | null>(null);
  const [drawerActualCost, setDrawerActualCost] = React.useState<string>("");
  const [updatingTask, setUpdatingTask] = React.useState<boolean>(false);
  const [uploadingPhoto, setUploadingPhoto] = React.useState<boolean>(false);
  const proofInputRef = React.useRef<HTMLInputElement | null>(null);

  const isStaff = user?.role === "staff" || user?.role === "manager";
  const [undoingTaskId, setUndoingTaskId] = React.useState<number | null>(null);

  // Load dictionaries, custom fields for maintenance_task, offices, risks
  React.useEffect(() => {
    Promise.all([
      fetchOfficesOptions(),
      fetchCustomFields("maintenance_task"),
      fetchDictionaries(),
      fetchVerificationsRisk(),
    ])
      .then(([officesRes, fieldsRes, dictsRes, riskRes]) => {
        setOffices(officesRes.items);
        if (officesRes.items.length > 0) {
          setNewOfficeId((prev) =>
            officesRes.items.some((o) => o.id === prev)
              ? prev
              : officesRes.items[0].id,
          );
        }
        setCustomFieldsDefs(fieldsRes);
        setDictionaries(dictsRes);
        setRiskData(riskRes);
      })
      .catch(() => {
        // Ошибка показана в Toast
      });
  }, []);

  // Load meters for office selected in create modal
  React.useEffect(() => {
    if (!createOpen || !newOfficeId) {
      return;
    }
    fetchMetersForOffice(newOfficeId)
      .then((list) => setNewOfficeMeters(list.filter((m) => m.is_active)))
      .catch(() => setNewOfficeMeters([]));
  }, [createOpen, newOfficeId]);

  const loadTasksAndRisks = React.useCallback(() => {
    setLoading(true);
    Promise.all([
      fetchTasks({
        post_office_id: officeFilter,
        task_type_code: onlyRiskVerifications
          ? "verification"
          : typeFilter || undefined,
        status: statusFilter || undefined,
        contractor_name: contractorFilter || undefined,
      }),
      fetchVerificationsRisk(),
    ])
      .then(([tasksRes, riskRes]) => {
        setTasks(tasksRes);
        setRiskData(riskRes);
      })
      .catch(() => {
        // Ошибка показана в Toast
      })
      .finally(() => setLoading(false));
  }, [
    contractorFilter,
    officeFilter,
    onlyRiskVerifications,
    statusFilter,
    typeFilter,
  ]);

  React.useEffect(() => {
    loadTasksAndRisks();
  }, [loadTasksAndRisks]);

  // Sync AI ScreenContext
  React.useEffect(() => {
    setScreenContext({
      page: "tasks",
      office_id: selectedTask?.post_office_id ?? officeFilter,
      region_id: user?.region_id ?? null,
      period,
      filters: {
        viewMode,
        task_type_code: onlyRiskVerifications
          ? "verification"
          : typeFilter || undefined,
        status: statusFilter || undefined,
        onlyRiskVerifications,
      },
    });
  }, [
    officeFilter,
    onlyRiskVerifications,
    period,
    selectedTask?.post_office_id,
    setScreenContext,
    statusFilter,
    typeFilter,
    user?.region_id,
    viewMode,
  ]);

  const riskOfficeIds = React.useMemo(
    () => new Set((riskData?.items ?? []).map((item) => item.post_office_id)),
    [riskData],
  );

  const displayedTasks = React.useMemo(() => {
    if (!onlyRiskVerifications) {
      return tasks;
    }
    return tasks.filter(
      (task) =>
        task.task_type_code === "verification" &&
        (riskOfficeIds.size === 0 || riskOfficeIds.has(task.post_office_id)),
    );
  }, [onlyRiskVerifications, riskOfficeIds, tasks]);

  const calendarCells = React.useMemo(
    () => buildCalendarMonthGrid(calYear, calMonth, displayedTasks),
    [calMonth, calYear, displayedTasks],
  );

  const openTaskDrawer = (task: TaskOut) => {
    setSelectedTask(task);
    setDrawerActualCost(
      task.actual_cost_rub !== null
        ? String(task.actual_cost_rub)
        : task.estimated_cost_rub !== null
          ? String(task.estimated_cost_rub)
          : "",
    );
  };

  const openCreateFromRiskItem = (item: VerificationRiskItem) => {
    setNewOfficeId(item.post_office_id);
    setNewMeterId(String(item.meter_id));
    setNewTaskType("verification");
    setNewTitle(
      `Поверка счётчика ${getLabel(
        RESOURCE_LABELS,
        item.resource_type as ResourceType,
        item.resource_type,
      )} (№${item.serial_number})`,
    );
    setNewDueDate(item.next_verification_date);
    setNewContractor("ООО «Метрология-Сервис»");
    setCreateOpen(true);
  };

  const handleToggleRiskFilter = () => {
    setOnlyRiskVerifications((prev) => {
      const next = !prev;
      if (next) {
        setTypeFilter("verification");
      } else if (typeFilter === "verification") {
        setTypeFilter("");
      }
      return next;
    });
  };

  const handlePrevMonth = () => {
    if (calMonth === 1) {
      setCalYear((y) => y - 1);
      setCalMonth(12);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calMonth === 12) {
      setCalYear((y) => y + 1);
      setCalMonth(1);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  const handleCreateTask = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim() || !newOfficeId) {
      return;
    }
    setCreating(true);
    try {
      const created = await createTask({
        post_office_id: newOfficeId,
        meter_id: newMeterId ? Number(newMeterId) : null,
        task_type_code: isStaff ? "repair" : newTaskType,
        title: newTitle.trim(),
        description: newDescription.trim() || null,
        contractor_name: newContractor.trim() || null,
        status: "planned",
        due_date: newDueDate || todayIso,
        estimated_cost_rub: newEstimatedCost
          ? Number(newEstimatedCost)
          : null,
        custom_fields: newCustomFields,
      });

      setCreateOpen(false);
      setNewTitle("");
      setNewDescription("");
      setNewContractor("");
      setNewEstimatedCost("");
      setNewMeterId("");
      setNewCustomFields({});

      showToast({
        title: "Работа добавлена в график",
        description: created.title,
        variant: "success",
      });
      loadTasksAndRisks();
    } catch {
      // Toast показан через apiClient
    } finally {
      setCreating(false);
    }
  };

  const handleCompleteSelectedTask = async (nextStatus: TaskStatus) => {
    if (!selectedTask) {
      return;
    }
    setUpdatingTask(true);
    try {
      const parsedCost =
        drawerActualCost.trim() !== ""
          ? Number(drawerActualCost.replace(",", "."))
          : undefined;
      const updated = await updateTask(selectedTask.id, {
        status: nextStatus,
        actual_cost_rub:
          parsedCost !== undefined && Number.isFinite(parsedCost)
            ? parsedCost
            : undefined,
      });
      setSelectedTask(updated);
      setTasks((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      showToast({
        title:
          nextStatus === "done" ? "Работа отмечена выполненной" : "Статус обновлён",
        description: updated.title,
        variant: "success",
      });
      fetchVerificationsRisk()
        .then(setRiskData)
        .catch(() => {});
    } catch {
      // Toast показан через apiClient
    } finally {
      setUpdatingTask(false);
    }
  };

  const handleUndoTaskCompletion = async (task: TaskOut) => {
    setUndoingTaskId(task.id);
    try {
      const updated = await updateTask(task.id, { status: "in_progress" });
      setTasks((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      if (selectedTask?.id === updated.id) {
        setSelectedTask(updated);
      }
      showToast({
        title: "Выполнение отменено",
        description: `${updated.title} — возвращена в работу`,
        variant: "success",
      });
      fetchVerificationsRisk()
        .then(setRiskData)
        .catch(() => {});
    } catch {
      // Toast показан через apiClient
    } finally {
      setUndoingTaskId(null);
    }
  };

  const handleProofPhotoChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !selectedTask) {
      return;
    }
    setUploadingPhoto(true);
    try {
      const res = await uploadTaskProofPhoto(selectedTask.id, file);
      const updatedTask: TaskOut = {
        ...selectedTask,
        proof_photo_url: res.proof_photo_url,
      };
      setSelectedTask(updatedTask);
      setTasks((prev) =>
        prev.map((item) => (item.id === updatedTask.id ? updatedTask : item)),
      );
      showToast({
        title: "Фото-подтверждение загружено",
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setUploadingPhoto(false);
    }
  };

  const overdueRiskCount = (riskData?.items ?? []).filter(
    (item) => item.severity === "critical",
  ).length;
  const dueSoonRiskCount = (riskData?.items ?? []).length - overdueRiskCount;

  const calPeriodLabel = formatPeriod(`${calYear}-${pad2(calMonth)}`);

  return (
    <div className="space-y-5">
      {/* Заголовок и основные кнопки */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Календарь работ и поверки 261-ФЗ
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Планирование ТО, уборок, ремонтов и контроль сроков поверки приборов учёта.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                viewMode === "calendar"
                  ? "bg-blue-700 text-white"
                  : "text-slate-600 hover:bg-slate-100",
              )}
            >
              <Calendar className="h-4 w-4" strokeWidth={1.75} />
              Календарь (месяц)
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                viewMode === "list"
                  ? "bg-blue-700 text-white"
                  : "text-slate-600 hover:bg-slate-100",
              )}
            >
              <List className="h-4 w-4" strokeWidth={1.75} />
              Список задач
            </button>
          </div>

          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            {isStaff ? "Заявка на ремонт" : "Создать работу"}
          </Button>
        </div>
      </div>

      {/* Верхний алерт-баннер рисков 261-ФЗ */}
      {riskData && riskData.items.length > 0 ? (
        <div
          data-testid="verifications-risk-banner"
          className={cn(
            "rounded-xl border p-4",
            overdueRiskCount > 0
              ? "border-red-200 bg-red-50/80 text-red-950"
              : "border-amber-200 bg-amber-50/80 text-amber-950",
          )}
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              {overdueRiskCount > 0 ? (
                <ShieldAlert
                  className="mt-0.5 h-5 w-5 shrink-0 text-red-600"
                  strokeWidth={1.75}
                />
              ) : (
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
                  strokeWidth={1.75}
                />
              )}
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold">
                    Риск переплаты по нормативу ×1,5 (ст. 13 261-ФЗ):{" "}
                    <span className="tabular-nums">
                      {formatRub(riskData.total_risk_rub_month)} / мес
                    </span>
                  </p>
                  <Badge variant={overdueRiskCount > 0 ? "danger" : "warning"}>
                    Приборов в риске: {riskData.items.length}
                  </Badge>
                </div>
                <p className="text-xs opacity-90">
                  Просрочена поверка: <strong className="tabular-nums">{overdueRiskCount}</strong>{" "}
                  · Истекает в ближайшие 30 дн.:{" "}
                  <strong className="tabular-nums">{dueSoonRiskCount}</strong>.
                  При просрочке ресурсники переводят расчёт на повышенный норматив.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={onlyRiskVerifications ? "default" : "outline"}
                onClick={handleToggleRiskFilter}
                className={cn(
                  !onlyRiskVerifications &&
                    "border-red-300 bg-white text-red-700 hover:bg-red-50",
                )}
              >
                {onlyRiskVerifications
                  ? "Сбросить фильтр рисков"
                  : `Отфильтровать поверки (${riskData.items.length})`}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowRiskDetails((prev) => !prev)}
              >
                {showRiskDetails ? "Скрыть приборы" : "Список приборов"}
              </Button>
            </div>
          </div>

          {showRiskDetails ? (
            <div className="mt-3 overflow-x-auto rounded-lg border border-red-200/70 bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2">ОПС</th>
                    <th className="px-3 py-2">Прибор</th>
                    <th className="px-3 py-2">Дата поверки</th>
                    <th className="px-3 py-2 text-right">Риск ×1,5</th>
                    <th className="px-3 py-2 text-right">Действие</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {riskData.items.map((item) => (
                    <tr key={item.meter_id}>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {formatOfficeName(item.post_office_name, item.postal_code)}
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        {getLabel(
                          RESOURCE_LABELS,
                          item.resource_type as ResourceType,
                          item.resource_type,
                        )}{" "}
                        (№{item.serial_number})
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        <Badge
                          variant={
                            item.severity === "critical" ? "danger" : "warning"
                          }
                        >
                          {formatDate(item.next_verification_date)} (
                          {item.days_left < 0
                            ? `просрочено ${Math.abs(item.days_left)} дн.`
                            : `${item.days_left} дн.`}
                          )
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-red-700">
                        {formatRub(item.risk_rub_month)} / мес
                      </td>
                      <td className="px-3 py-2 text-right">
                        {!isStaff ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openCreateFromRiskItem(item)}
                          >
                            Назначить поверку
                          </Button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Фильтры */}
      <Card>
        <CardContent className="pt-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <select
              aria-label="Фильтр по типу работы"
              value={onlyRiskVerifications ? "verification" : typeFilter}
              onChange={(e) => {
                setOnlyRiskVerifications(false);
                setTypeFilter(e.target.value);
              }}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
            >
              <option value="">Все типы работ</option>
              {TASK_TYPES.map((code) => (
                <option key={code} value={code}>
                  {TASK_TYPE_LABELS[code]}
                </option>
              ))}
            </select>

            <select
              aria-label="Фильтр по статусу"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
            >
              <option value="">Все статусы</option>
              {TASK_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {TASK_STATUS_LABELS[st]}
                </option>
              ))}
            </select>

            <select
              aria-label="Фильтр по отделению"
              value={officeFilter ?? ""}
              disabled={Boolean(user?.post_office_id)}
              onChange={(e) =>
                setOfficeFilter(e.target.value ? Number(e.target.value) : null)
              }
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 disabled:bg-slate-50"
            >
              <option value="">Все отделения</option>
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {formatOfficeName(o.name, o.postal_code)}
                </option>
              ))}
            </select>

            <Input
              type="search"
              placeholder="Поиск по подрядчику..."
              value={contractorFilter}
              onChange={(e) => setContractorFilter(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {/* Основная рабочая область: Календарь или Список */}
      {loading ? (
        <Card className="p-5">
          <div className="space-y-3">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-72 w-full" />
          </div>
        </Card>
      ) : viewMode === "calendar" ? (
        <Card className="min-w-0">
          <CardContent className="min-w-0 space-y-4 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Предыдущий месяц"
                  onClick={handlePrevMonth}
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
                </Button>
                <h2 className="min-w-36 text-center text-base font-semibold text-slate-900">
                  {calPeriodLabel}
                </h2>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Следующий месяц"
                  onClick={handleNextMonth}
                >
                  <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                  Просрочена
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                  Запланирована
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  В работе
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                  Выполнена
                </span>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <div
                data-testid="tasks-calendar-grid"
                className="grid min-w-[700px] grid-cols-[repeat(7,minmax(100px,1fr))] overflow-hidden rounded-xl border border-slate-200 bg-slate-200 gap-px"
              >
                {WEEKDAY_HEADERS.map((wd) => (
                  <div
                    key={wd}
                    className="min-w-[100px] whitespace-nowrap bg-slate-50 px-2.5 py-2 text-center text-xs font-semibold uppercase text-slate-500"
                  >
                    {wd}
                  </div>
                ))}

                {calendarCells.map((cell) => {
                  const isToday = cell.dateIso === todayIso;
                  return (
                    <div
                      key={cell.dateIso}
                      data-date={cell.dateIso}
                      className={cn(
                        "min-h-28 min-w-[100px] bg-white p-2",
                        !cell.inCurrentMonth && "bg-slate-50/70 text-slate-400",
                      )}
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <span
                          className={cn(
                            "inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                            isToday
                              ? "bg-blue-700 text-white"
                              : cell.inCurrentMonth
                                ? "text-slate-700"
                                : "text-slate-400",
                          )}
                        >
                          {cell.dayNumber}
                        </span>
                        {cell.tasks.length > 0 ? (
                          <span className="text-[11px] tabular-nums text-slate-400">
                            {cell.tasks.length}
                          </span>
                        ) : null}
                      </div>

                      <div className="space-y-1">
                        {cell.tasks.slice(0, 3).map((task) => {
                          const overdue = isTaskOverdue(task, todayIso);
                          return (
                            <button
                              key={task.id}
                              type="button"
                              onClick={() => openTaskDrawer(task)}
                              className={cn(
                                "block w-full truncate rounded-md border px-1.5 py-1 text-left text-[11px] font-medium transition-colors",
                                resolveTaskChipClasses(task, todayIso),
                              )}
                              title={`${task.title}${task.postal_code ? ` (${formatOfficeName(task.post_office_name, task.postal_code)})` : ""}`}
                            >
                              {overdue ? "! " : ""}
                              {task.postal_code ? `№${task.postal_code} · ` : ""}
                              {task.title}
                            </button>
                          );
                        })}
                        {cell.tasks.length > 3 ? (
                          <button
                            type="button"
                            onClick={() => openTaskDrawer(cell.tasks[3])}
                            className="w-full text-left text-[11px] font-medium text-blue-700 hover:underline"
                          >
                            +{cell.tasks.length - 3} ещё
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : displayedTasks.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-medium text-slate-900">
            По выбранным фильтрам задачи не найдены
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Измените фильтры или создайте новую задачу в графике.
          </p>
        </Card>
      ) : (
        <div className="w-full overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">Срок</th>
                <th className="px-4 py-3">ОПС</th>
                <th className="whitespace-nowrap px-4 py-3">Тип</th>
                <th className="px-4 py-3">Задача</th>
                <th className="px-4 py-3">Подрядчик</th>
                <th className="whitespace-nowrap px-4 py-3">Статус</th>
                <th className="whitespace-nowrap px-4 py-3 text-right">Стоимость</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {displayedTasks.map((task) => {
                const overdue = isTaskOverdue(task, todayIso);
                return (
                  <tr
                    key={task.id}
                    onClick={() => openTaskDrawer(task)}
                    className={cn(
                      "cursor-pointer transition-colors hover:bg-slate-50",
                      overdue && "bg-red-50/50 hover:bg-red-50",
                    )}
                  >
                    <td
                      className={cn(
                        "whitespace-nowrap px-4 py-3 tabular-nums",
                        overdue ? "font-semibold text-red-700" : "text-slate-700",
                      )}
                    >
                      {formatDate(task.due_date)}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {formatOfficeName(
                        task.post_office_name,
                        task.postal_code,
                        `ОПС #${task.post_office_id}`,
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {getLabel(
                        TASK_TYPE_LABELS,
                        task.task_type_code as TaskTypeCode,
                        task.task_type_code,
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {task.title}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {task.contractor_name ?? "Собственные силы"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="inline-flex items-center gap-2">
                        <Badge
                          className="whitespace-nowrap"
                          variant={
                            task.status === "done"
                              ? "success"
                              : overdue
                                ? "danger"
                                : task.status === "in_progress"
                                  ? "warning"
                                  : "info"
                          }
                        >
                          {getLabel(
                            TASK_STATUS_LABELS,
                            (overdue ? "overdue" : task.status) as TaskStatus,
                            task.status,
                          )}
                        </Badge>
                        {canUndoTaskCompletion(task) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={undoingTaskId === task.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleUndoTaskCompletion(task);
                            }}
                            className="h-7 px-2 text-xs"
                          >
                            {undoingTaskId === task.id
                              ? "Отмена..."
                              : "Отменить выполнение"}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-900">
                      {task.actual_cost_rub !== null
                        ? formatRub(task.actual_cost_rub)
                        : task.estimated_cost_rub !== null
                          ? formatRub(task.estimated_cost_rub)
                          : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Модальное окно создания работы */}
      {createOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-task-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Wrench className="h-5 w-5 text-blue-700" strokeWidth={1.75} />
                <h2
                  id="create-task-title"
                  className="text-lg font-semibold text-slate-900"
                >
                  {isStaff ? "Заявка на ремонт" : "Новая работа в графике"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Закрыть модальное окно"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="new-task-office"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Отделение
                  </label>
                  <select
                    id="new-task-office"
                    value={newOfficeId}
                    disabled={Boolean(user?.post_office_id)}
                    onChange={(e) => {
                      setNewOfficeId(Number(e.target.value));
                      setNewMeterId("");
                    }}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 disabled:bg-slate-50"
                  >
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {formatOfficeName(o.name, o.postal_code)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="new-task-type"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Тип работы
                  </label>
                  <select
                    id="new-task-type"
                    value={isStaff ? "repair" : newTaskType}
                    disabled={isStaff}
                    onChange={(e) =>
                      setNewTaskType(e.target.value as TaskTypeCode)
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 disabled:bg-slate-50"
                  >
                    {TASK_TYPES.map((code) => (
                      <option key={code} value={code}>
                        {TASK_TYPE_LABELS[code]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="new-task-title"
                  className="block text-sm font-medium text-slate-700"
                >
                  Наименование работы
                </label>
                <Input
                  id="new-task-title"
                  type="text"
                  required
                  placeholder="Например: Балансировка узла теплоснабжения (ИТП)"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="new-task-due"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Срок выполнения
                  </label>
                  <Input
                    id="new-task-due"
                    type="date"
                    required
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="new-task-contractor"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Подрядчик / Исполнитель
                  </label>
                  <Input
                    id="new-task-contractor"
                    type="text"
                    placeholder="ООО «ЭнергоСервис»"
                    value={newContractor}
                    onChange={(e) => setNewContractor(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="new-task-cost"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Бюджет (₽)
                  </label>
                  <Input
                    id="new-task-cost"
                    type="number"
                    min={0}
                    step="100"
                    placeholder="15000"
                    value={newEstimatedCost}
                    onChange={(e) => setNewEstimatedCost(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
              </div>

              {newOfficeMeters.length > 0 ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="new-task-meter"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Привязанный прибор учёта (опционально)
                  </label>
                  <select
                    id="new-task-meter"
                    value={newMeterId}
                    onChange={(e) => setNewMeterId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                  >
                    <option value="">Без привязки к прибору</option>
                    {newOfficeMeters.map((m) => (
                      <option key={m.id} value={m.id}>
                        {getLabel(
                          RESOURCE_LABELS,
                          m.resource_type as ResourceType,
                          m.resource_type,
                        )}{" "}
                        · №{m.serial_number}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label
                  htmlFor="new-task-desc"
                  className="block text-sm font-medium text-slate-700"
                >
                  Описание / регламент работ
                </label>
                <textarea
                  id="new-task-desc"
                  rows={2}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              {/* Поля конструктора для maintenance_task */}
              {customFieldsDefs.some((f) => f.is_active) ? (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Дополнительные поля работы (Конструктор)
                  </p>
                  <DynamicFieldsRenderer
                    fields={customFieldsDefs}
                    dictionaries={dictionaries}
                    values={newCustomFields}
                    mode="edit"
                    onChange={(key, value) =>
                      setNewCustomFields((prev) => ({ ...prev, [key]: value }))
                    }
                  />
                </div>
              ) : null}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                >
                  Отмена
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? "Сохранение..." : "Создать работу"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Drawer просмотра и выполнения задачи */}
      {selectedTask ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-drawer-title"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
        >
          <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="neutral">
                    {getLabel(
                      TASK_TYPE_LABELS,
                      selectedTask.task_type_code as TaskTypeCode,
                      selectedTask.task_type_code,
                    )}
                  </Badge>
                  <Badge
                    variant={
                      selectedTask.status === "done"
                        ? "success"
                        : isTaskOverdue(selectedTask, todayIso)
                          ? "danger"
                          : selectedTask.status === "in_progress"
                            ? "warning"
                            : "info"
                    }
                  >
                    {getLabel(
                      TASK_STATUS_LABELS,
                      (isTaskOverdue(selectedTask, todayIso)
                        ? "overdue"
                        : selectedTask.status) as TaskStatus,
                      selectedTask.status,
                    )}
                  </Badge>
                </div>
                <h2
                  id="task-drawer-title"
                  className="text-lg font-semibold text-slate-900"
                >
                  {selectedTask.title}
                </h2>
              </div>

              <button
                type="button"
                aria-label="Закрыть панель задачи"
                onClick={() => setSelectedTask(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Отделение</p>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {formatOfficeName(
                      selectedTask.post_office_name,
                      selectedTask.postal_code,
                      `ОПС #${selectedTask.post_office_id}`,
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Срок выполнения</p>
                  <p
                    className={cn(
                      "mt-0.5 font-medium tabular-nums",
                      isTaskOverdue(selectedTask, todayIso)
                        ? "text-red-700"
                        : "text-slate-900",
                    )}
                  >
                    {formatDate(selectedTask.due_date)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Подрядчик</p>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {selectedTask.contractor_name ?? "Собственные силы"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">План / Факт (₽)</p>
                  <p className="mt-0.5 font-medium tabular-nums text-slate-900">
                    {formatRub(selectedTask.estimated_cost_rub)} /{" "}
                    {formatRub(selectedTask.actual_cost_rub)}
                  </p>
                </div>
              </div>

              {selectedTask.description ? (
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Описание
                  </p>
                  <p className="text-sm text-slate-700">
                    {selectedTask.description}
                  </p>
                </div>
              ) : null}

              {customFieldsDefs.some((f) => f.is_active) ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Параметры конструктора
                  </p>
                  <div className="rounded-xl border border-slate-200 p-3.5">
                    <DynamicFieldsRenderer
                      fields={customFieldsDefs}
                      dictionaries={dictionaries}
                      values={selectedTask.custom_fields}
                      mode="view"
                    />
                  </div>
                </div>
              ) : null}

              {/* Фото-подтверждение */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Фото-подтверждение
                  </p>
                  <div>
                    <input
                      ref={proofInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handleProofPhotoChange}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={uploadingPhoto}
                      onClick={() => proofInputRef.current?.click()}
                    >
                      <Camera className="h-4 w-4" strokeWidth={1.75} />
                      {uploadingPhoto ? "Загрузка..." : "Загрузить фото"}
                    </Button>
                  </div>
                </div>

                {selectedTask.proof_photo_url ? (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                    <img
                      src={resolveProofPhotoSrc(selectedTask.proof_photo_url)}
                      alt="Фото-подтверждение выполненной работы"
                      className="max-h-48 w-full object-cover"
                    />
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    Фотография акта или выполненной работы ещё не прикреплена.
                  </p>
                )}
              </div>

              {/* Закрытие работы */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-sm font-semibold text-slate-900">
                  Отчёт о выполнении
                </p>
                <div className="space-y-1.5">
                  <label
                    htmlFor="drawer-actual-cost"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Фактическая стоимость, ₽
                  </label>
                  <Input
                    id="drawer-actual-cost"
                    type="number"
                    min={0}
                    step="10"
                    placeholder={
                      selectedTask.estimated_cost_rub !== null
                        ? formatNum(selectedTask.estimated_cost_rub, 0)
                        : "0"
                    }
                    value={drawerActualCost}
                    onChange={(e) => setDrawerActualCost(e.target.value)}
                    className="bg-white tabular-nums"
                  />
                </div>

                {selectedTask.completed_at ? (
                  <p className="text-xs text-emerald-700">
                    Выполнена: {formatDate(selectedTask.completed_at)}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 p-4">
              {selectedTask.status === "planned" ||
              selectedTask.status === "overdue" ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={updatingTask}
                  onClick={() => void handleCompleteSelectedTask("in_progress")}
                >
                  В работу
                </Button>
              ) : (
                <span />
              )}

              {selectedTask.status !== "done" ? (
                <Button
                  type="button"
                  disabled={updatingTask}
                  onClick={() => void handleCompleteSelectedTask("done")}
                >
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                  {updatingTask ? "Сохранение..." : "Отметить выполненной"}
                </Button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="success" className="px-3 py-1.5 text-sm">
                    <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                    Задача выполнена
                  </Badge>
                  {canUndoTaskCompletion(selectedTask) ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={undoingTaskId === selectedTask.id || updatingTask}
                      onClick={() => void handleUndoTaskCompletion(selectedTask)}
                    >
                      {undoingTaskId === selectedTask.id
                        ? "Отмена..."
                        : "Отменить выполнение"}
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

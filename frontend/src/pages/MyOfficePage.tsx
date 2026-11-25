import * as React from "react";
import {
  AlertTriangle,
  Award,
  Building2,
  CalendarClock,
  Check,
  Clock,
  Gauge,
  MapPin,
  Wrench,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import {
  createTaskItem,
  fetchHrRating,
  fetchMyOfficeDetail,
  fetchOfficeMetersList,
  fetchOfficesForSelect,
  fetchTasksList,
  updateTaskItem,
} from "@/api/readings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import { useAuth } from "@/context/AuthContext";
import { formatDate, formatNum, formatOfficeName, formatRub } from "@/lib/format";
import {
  EFFICIENCY_CLASS_BADGE_CLASSES,
  OFFICE_STATUS_LABELS,
  RESOURCE_LABELS,
  TASK_STATUS_LABELS,
  TASK_TYPE_LABELS,
  getLabel,
  type EfficiencyClass,
  type OfficeStatus,
  type ResourceType,
  type TaskStatus,
  type TaskTypeCode,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type {
  HrRatingItem,
  MeterItem,
  MyOfficeDetail,
  TaskItem,
} from "@/types/readings";

type TaskFilterTab = "today" | "all";

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function MyOfficePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { period, setScreenContext } = useAI();
  const { showToast } = useToast();

  const todayIso = React.useMemo(() => getTodayIso(), []);

  const [office, setOffice] = React.useState<MyOfficeDetail | null>(null);
  const [meters, setMeters] = React.useState<MeterItem[]>([]);
  const [tasks, setTasks] = React.useState<TaskItem[]>([]);
  const [hrPosition, setHrPosition] = React.useState<HrRatingItem | null>(null);
  const [hrTotalOffices, setHrTotalOffices] = React.useState<number>(0);

  const [loading, setLoading] = React.useState(true);
  const [taskFilter, setTaskFilter] = React.useState<TaskFilterTab>("today");
  const [completingTaskId, setCompletingTaskId] = React.useState<number | null>(
    null,
  );

  // Fault / repair report modal
  const [faultModalOpen, setFaultModalOpen] = React.useState(false);
  const [faultTitle, setFaultTitle] = React.useState("");
  const [faultDescription, setFaultDescription] = React.useState("");
  const [faultMeterId, setFaultMeterId] = React.useState<string>("");
  const [faultDueDate, setFaultDueDate] = React.useState<string>(todayIso);
  const [submittingFault, setSubmittingFault] = React.useState(false);
  const [faultError, setFaultError] = React.useState<string | null>(null);

  const loadWorkspace = React.useCallback(async () => {
    setLoading(true);
    try {
      let targetOfficeId = user?.post_office_id ?? null;
      if (!targetOfficeId) {
        const list = await fetchOfficesForSelect();
        targetOfficeId = list[0]?.id ?? null;
      }
      if (!targetOfficeId) {
        setOffice(null);
        setTasks([]);
        setMeters([]);
        return;
      }

      const [officeRes, metersRes, tasksRes, hrRes] = await Promise.all([
        fetchMyOfficeDetail(targetOfficeId),
        fetchOfficeMetersList(targetOfficeId),
        fetchTasksList({ post_office_id: targetOfficeId }),
        fetchHrRating().catch(() => null),
      ]);

      setOffice(officeRes);
      setMeters(metersRes);
      setTasks(tasksRes);

      if (hrRes) {
        setHrTotalOffices(hrRes.ranking.length);
        setHrPosition(
          hrRes.ranking.find((item) => item.post_office_id === officeRes.id) ??
            null,
        );
      }
    } catch {
      // Ошибка показана в Toast
    } finally {
      setLoading(false);
    }
  }, [user?.post_office_id]);

  React.useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  React.useEffect(() => {
    setScreenContext({
      page: "my_office",
      office_id: office?.id ?? user?.post_office_id ?? null,
      region_id: office?.region_id ?? user?.region_id ?? null,
      period,
      filters: { taskFilter },
    });
  }, [
    office?.id,
    office?.region_id,
    period,
    setScreenContext,
    taskFilter,
    user?.post_office_id,
    user?.region_id,
  ]);

  const visibleTasks = React.useMemo(() => {
    const active = tasks.filter((t) => t.status !== "done");
    if (taskFilter === "today") {
      return active.filter((t) => t.due_date <= todayIso);
    }
    return tasks;
  }, [taskFilter, tasks, todayIso]);

  const urgentMetersCount = React.useMemo(
    () =>
      meters.filter(
        (m) =>
          m.is_active &&
          (m.verification_status === "overdue" ||
            m.verification_status === "due_soon"),
      ).length,
    [meters],
  );

  const handleMarkDone = async (task: TaskItem) => {
    setCompletingTaskId(task.id);
    try {
      const updated = await updateTaskItem(task.id, { status: "done" });
      setTasks((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      showToast({
        title: "Работа выполнена",
        description: task.title,
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setCompletingTaskId(null);
    }
  };

  const handleCreateFault = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!office) {
      return;
    }
    if (faultTitle.trim().length < 2) {
      setFaultError("Опишите проблему хотя бы в двух словах.");
      return;
    }

    setSubmittingFault(true);
    setFaultError(null);
    try {
      const created = await createTaskItem({
        post_office_id: office.id,
        meter_id: faultMeterId ? Number(faultMeterId) : null,
        task_type_code: "repair",
        title: faultTitle.trim(),
        description: faultDescription.trim() || null,
        status: "planned",
        due_date: faultDueDate || todayIso,
      });
      setTasks((prev) => [created, ...prev]);
      setFaultModalOpen(false);
      setFaultTitle("");
      setFaultDescription("");
      setFaultMeterId("");
      setFaultDueDate(todayIso);
      showToast({
        title: "Заявка отправлена",
        description: "Инженер эксплуатации получил уведомление о неисправности.",
        variant: "success",
      });
    } catch {
      setFaultError("Не удалось создать заявку на ремонт.");
    } finally {
      setSubmittingFault(false);
    }
  };

  if (loading) {
    return (
      <div className="min-w-0 max-w-full space-y-4 overflow-x-hidden">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-36 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  if (!office) {
    return (
      <Card className="p-6 text-center">
        <p className="text-base font-semibold text-slate-900">
          Отделение не привязано к профилю
        </p>
        <p className="mt-1 text-sm text-slate-500">
          Обратитесь к администратору для назначения отделения почтовой связи.
        </p>
      </Card>
    );
  }

  const effClass = office.efficiency_class as EfficiencyClass;
  const statusVariant =
    office.status === "critical"
      ? "danger"
      : office.status === "warning"
        ? "warning"
        : "success";

  return (
    <div
      data-testid="my-office-page"
      className="mx-auto min-w-0 w-full max-w-4xl space-y-4 overflow-x-hidden"
    >
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Моё отделение
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Ежедневные задачи, сдача показаний счётчиков и заявки на ремонт.
        </p>
      </div>

      {/* Карточка своего ОПС */}
      <Card className="min-w-0 overflow-hidden">
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <Building2 className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-words text-lg font-semibold text-slate-900">
                    {formatOfficeName(office.name, office.postal_code)}
                  </h2>
                </div>
                <p className="mt-1 flex items-start gap-1.5 break-words text-sm text-slate-500">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.75} />
                  <span>{office.address}</span>
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={1.75} />
                  <span>{office.work_schedule}</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums",
                  EFFICIENCY_CLASS_BADGE_CLASSES[effClass] ??
                    "border border-slate-200 bg-slate-100 text-slate-700",
                )}
              >
                Класс {office.efficiency_class}
              </span>
              <Badge variant={statusVariant}>
                {getLabel(
                  OFFICE_STATUS_LABELS,
                  office.status as OfficeStatus,
                  office.status,
                )}
              </Badge>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Расходы за месяц</p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                {formatRub(office.latest_kpis.cost_rub_month)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Площадь</p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                {formatNum(office.area_m2, 0)} м²
              </p>
            </div>
            <div className="col-span-2 min-w-0 sm:col-span-1">
              <p className="text-xs text-slate-500">Открытые отклонения</p>
              <p
                className={cn(
                  "mt-0.5 text-base font-bold tabular-nums",
                  office.open_anomalies_count > 0
                    ? "text-red-600"
                    : "text-emerald-700",
                )}
              >
                {formatNum(office.open_anomalies_count, 0)} шт.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Быстрые действия для сотрудника: Показания + Неисправность */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Button
          type="button"
          size="lg"
          onClick={() => navigate("/readings")}
          className="h-auto min-h-12 w-full min-w-0 flex-wrap justify-between gap-2 whitespace-normal px-3.5 py-2.5 text-left"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Gauge className="h-5 w-5 shrink-0" strokeWidth={1.75} />
            <span className="text-sm font-semibold sm:text-base">
              Передать показания счётчиков
            </span>
          </span>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-blue-600 px-2 py-0.5 text-xs tabular-nums">
            {meters.filter((m) => m.is_active).length} приб.
          </span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={() => setFaultModalOpen(true)}
          className="h-auto min-h-12 w-full min-w-0 flex-wrap justify-start gap-2 whitespace-normal border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-left text-amber-950 hover:bg-amber-100"
        >
          <Wrench className="h-5 w-5 shrink-0 text-amber-700" strokeWidth={1.75} />
          <span className="text-sm font-semibold sm:text-base">
            Сообщить о неисправности
          </span>
        </Button>
      </div>

      {urgentMetersCount > 0 ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
            strokeWidth={1.75}
          />
          <p className="min-w-0">
            У{" "}
            <strong className="tabular-nums">{urgentMetersCount}</strong>{" "}
            приборов учёта подходит или истёк срок поверки по 261-ФЗ. Проверьте дату при сдаче показаний.
          </p>
        </div>
      ) : null}

      {/* Статус и место в HR-рейтинге */}
      <Card className="min-w-0">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Award className="h-5 w-5 text-blue-700" strokeWidth={1.75} />
            Место в HR-рейтинге «Зелёных ОПС»
          </CardTitle>
        </CardHeader>
        <CardContent>
          {hrPosition ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-2xl font-bold tabular-nums text-slate-900">
                  #{hrPosition.rank}{" "}
                  <span className="text-sm font-normal text-slate-500">
                    из {hrTotalOffices} ОПС сети
                  </span>
                </p>
                <Badge variant="info" className="tabular-nums">
                  {formatNum(hrPosition.total_score, 1)} / 100 баллов
                </Badge>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-slate-500">Энергия (50%)</p>
                  <p className="mt-0.5 font-semibold tabular-nums text-slate-900">
                    {formatNum(hrPosition.energy_score, 1)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-slate-500">SLA работ (30%)</p>
                  <p className="mt-0.5 font-semibold tabular-nums text-slate-900">
                    {formatNum(hrPosition.sla_score, 1)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-slate-500">Дисциплина (20%)</p>
                  <p className="mt-0.5 font-semibold tabular-nums text-slate-900">
                    {formatNum(hrPosition.discipline_score, 1)}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              Рейтинг рассчитывается после накопления показаний за период.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Список задач на сегодня */}
      <Card className="min-w-0">
        <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock
              className="h-5 w-5 text-blue-700"
              strokeWidth={1.75}
            />
            Задачи отделения
          </CardTitle>

          <div className="flex gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setTaskFilter("today")}
              className={cn(
                "flex-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:flex-none",
                taskFilter === "today"
                  ? "bg-blue-700 text-white"
                  : "text-slate-600 hover:text-slate-900",
              )}
            >
              На сегодня
            </button>
            <button
              type="button"
              onClick={() => setTaskFilter("all")}
              className={cn(
                "flex-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:flex-none",
                taskFilter === "all"
                  ? "bg-blue-700 text-white"
                  : "text-slate-600 hover:text-slate-900",
              )}
            >
              Все ({tasks.length})
            </button>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {visibleTasks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center">
              <p className="text-sm font-medium text-slate-900">
                {taskFilter === "today"
                  ? "На сегодня открытых задач нет"
                  : "У отделения пока нет задач"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                При обнаружении поломки используйте кнопку «Сообщить о неисправности».
              </p>
            </div>
          ) : (
            visibleTasks.map((task) => {
              const isOverdue =
                task.status === "overdue" ||
                (task.status !== "done" && task.due_date < todayIso);
              const isDone = task.status === "done";

              return (
                <div
                  key={task.id}
                  className={cn(
                    "flex flex-col gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between",
                    isOverdue
                      ? "border-red-200 bg-red-50/50"
                      : isDone
                        ? "border-emerald-200 bg-emerald-50/40"
                        : "border-slate-200 bg-white",
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral">
                        {getLabel(
                          TASK_TYPE_LABELS,
                          task.task_type_code as TaskTypeCode,
                          task.task_type_code,
                        )}
                      </Badge>
                      <Badge
                        variant={
                          isDone
                            ? "success"
                            : isOverdue
                              ? "danger"
                              : "warning"
                        }
                      >
                        {getLabel(
                          TASK_STATUS_LABELS,
                          task.status as TaskStatus,
                          task.status,
                        )}
                      </Badge>
                      <span className="text-xs tabular-nums text-slate-500">
                        до {formatDate(task.due_date)}
                      </span>
                    </div>

                    <p className="break-words text-sm font-semibold text-slate-900">
                      {task.title}
                    </p>
                    {task.description ? (
                      <p className="break-words text-xs text-slate-600">
                        {task.description}
                      </p>
                    ) : null}
                  </div>

                  {!isDone ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={completingTaskId === task.id}
                      onClick={() => void handleMarkDone(task)}
                      className="w-full shrink-0 sm:w-auto"
                    >
                      <Check className="h-4 w-4" strokeWidth={1.75} />
                      {completingTaskId === task.id
                        ? "Сохранение..."
                        : "Выполнено"}
                    </Button>
                  ) : (
                    <span className="text-xs font-medium text-emerald-700">
                      Закрыто
                    </span>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Модальное окно заявки на ремонт */}
      {faultModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="fault-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <CardTitle id="fault-modal-title">
                Сообщить о неисправности
              </CardTitle>
              <button
                type="button"
                aria-label="Закрыть окно"
                onClick={() => setFaultModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateFault} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="fault-title-input"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Что произошло?
                  </label>
                  <Input
                    id="fault-title-input"
                    type="text"
                    required
                    placeholder="Например: Протечка крана в санузле"
                    value={faultTitle}
                    onChange={(e) => setFaultTitle(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="fault-meter-select"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Прибор (если связано)
                    </label>
                    <select
                      id="fault-meter-select"
                      value={faultMeterId}
                      onChange={(e) => setFaultMeterId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                    >
                      <option value="">Не привязано к счётчику</option>
                      {meters.map((m) => (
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

                  <div className="space-y-1.5">
                    <label
                      htmlFor="fault-due-date"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Желаемый срок
                    </label>
                    <Input
                      id="fault-due-date"
                      type="date"
                      value={faultDueDate}
                      onChange={(e) => setFaultDueDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="fault-desc-input"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Комментарий для инженера
                  </label>
                  <textarea
                    id="fault-desc-input"
                    rows={3}
                    placeholder="Уточните местоположение и детали неисправности"
                    value={faultDescription}
                    onChange={(e) => setFaultDescription(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                {faultError ? (
                  <p className="text-sm text-red-600">{faultError}</p>
                ) : null}

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setFaultModalOpen(false)}
                  >
                    Отмена
                  </Button>
                  <Button type="submit" disabled={submittingFault}>
                    {submittingFault ? "Отправка..." : "Отправить заявку"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

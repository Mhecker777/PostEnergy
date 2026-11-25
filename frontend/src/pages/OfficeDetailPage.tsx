import * as React from "react";
import type * as echarts from "echarts";
import {
  ArrowLeft,
  CalendarPlus,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";

import {
  createTaskFromRecommendation,
  fetchOfficeAnalytics,
  fetchOfficeReadings,
  fetchOfficeTasks,
} from "@/api/analytics";
import { fetchCustomFields, fetchDictionaries } from "@/api/constructor";
import {
  createOfficeMeter,
  createOfficeStaff,
  fetchOfficeDetail,
  fetchOfficeMeters,
  fetchOfficeStaff,
  resetOfficeStaffPassword,
  updateOffice,
  uploadOfficePhoto,
} from "@/api/offices";
import { EChartBox } from "@/components/charts/EChartBox";
import { DynamicFieldsRenderer } from "@/components/dynamic/DynamicFieldsRenderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GlossaryTooltip } from "@/components/ui/GlossaryTooltip";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import { useAuth } from "@/context/AuthContext";
import { formatDate, formatNum, formatPeriod, formatRub } from "@/lib/format";
import {
  ANOMALY_TYPE_LABELS,
  EFFICIENCY_CLASS_BADGE_CLASSES,
  HEATING_TYPE_LABELS,
  OFFICE_STATUS_LABELS,
  OFFICE_TYPE_LABELS,
  RECOMMENDATION_STATUS_LABELS,
  RESOURCE_COLORS,
  RESOURCE_LABELS,
  ROLE_LABELS,
  TASK_STATUS_LABELS,
  TASK_TYPE_LABELS,
  getLabel,
  type EfficiencyClass,
  type OfficeTypeCode,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type {
  CustomFieldDefOut,
  CustomFieldValue,
  DictionaryOut,
  MeterOut,
  OfficeAnalyticsResponse,
  OfficeDetail,
  OfficeStaffCredentialsOut,
  OfficeStaffOut,
  ReadingOut,
  RecommendationOut,
  TaskOut,
} from "@/types/domain";

type DetailTab = "overview" | "readings" | "tasks" | "analytics" | "recommendations";

function parseYearMonth(period: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) {
    return { year: 2026, month: 11 };
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function OfficeDetailPage() {
  const { id } = useParams();
  const officeId = Number(id);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { period, setScreenContext, openWithPrompt } = useAI();

  const [tab, setTab] = React.useState<DetailTab>("overview");
  const [normalizeGsop, setNormalizeGsop] = React.useState(false);

  const [office, setOffice] = React.useState<OfficeDetail | null>(null);
  const [meters, setMeters] = React.useState<MeterOut[]>([]);
  const [readings, setReadings] = React.useState<ReadingOut[]>([]);
  const [tasks, setTasks] = React.useState<TaskOut[]>([]);
  const [analytics, setAnalytics] = React.useState<OfficeAnalyticsResponse | null>(
    null,
  );
  const [customDefs, setCustomDefs] = React.useState<CustomFieldDefOut[]>([]);
  const [dictionaries, setDictionaries] = React.useState<DictionaryOut[]>([]);
  const [loading, setLoading] = React.useState(true);

  const [editingCustom, setEditingCustom] = React.useState(false);
  const [draftCustom, setDraftCustom] = React.useState<
    Record<string, CustomFieldValue>
  >({});
  const [savingCustom, setSavingCustom] = React.useState(false);
  const [uploadingPhoto, setUploadingPhoto] = React.useState(false);
  const [creatingTaskRecId, setCreatingTaskRecId] = React.useState<number | null>(
    null,
  );

  // Редактирование основных настроек ОПС
  const [editSettingsOpen, setEditSettingsOpen] = React.useState(false);
  const [savingSettings, setSavingSettings] = React.useState(false);
  const [draftName, setDraftName] = React.useState("");
  const [draftTypeCode, setDraftTypeCode] = React.useState<OfficeTypeCode>("urban");
  const [draftAddress, setDraftAddress] = React.useState("");
  const [draftArea, setDraftArea] = React.useState("100");
  const [draftFloors, setDraftFloors] = React.useState("1");
  const [draftVisitors, setDraftVisitors] = React.useState("1000");
  const [draftHeating, setDraftHeating] = React.useState<
    "central" | "gas_boiler" | "electric"
  >("central");
  const [draftSchedule, setDraftSchedule] = React.useState("");
  const [draftManagerName, setDraftManagerName] = React.useState("");
  const [draftEngineerName, setDraftEngineerName] = React.useState("");
  const [draftLat, setDraftLat] = React.useState("55.75");
  const [draftLon, setDraftLon] = React.useState("37.61");

  // Сотрудники и учётные записи (логины и пароли)
  const [staffList, setStaffList] = React.useState<OfficeStaffOut[]>([]);
  const [addStaffOpen, setAddStaffOpen] = React.useState(false);
  const [creatingStaff, setCreatingStaff] = React.useState(false);
  const [newStaffName, setNewStaffName] = React.useState("");
  const [newStaffRole, setNewStaffRole] = React.useState<"staff" | "manager">("staff");
  const [newStaffEmail, setNewStaffEmail] = React.useState("");
  const [newStaffPassword, setNewStaffPassword] = React.useState("");
  const [issuedStaffCreds, setIssuedStaffCreds] =
    React.useState<OfficeStaffCredentialsOut | null>(null);
  const [resettingUserId, setResettingUserId] = React.useState<number | null>(null);
  const [copiedLogin, setCopiedLogin] = React.useState<string | null>(null);

  // Добавление прибора учёта
  const [addMeterOpen, setAddMeterOpen] = React.useState(false);
  const [creatingMeter, setCreatingMeter] = React.useState(false);
  const [newMeterResource, setNewMeterResource] = React.useState<
    "electricity" | "heat" | "water" | "gas"
  >("water");
  const [newMeterSerial, setNewMeterSerial] = React.useState("");
  const [newMeterUnit, setNewMeterUnit] = React.useState("м³");
  const [newMeterInstalled, setNewMeterInstalled] = React.useState(
    new Date().toISOString().slice(0, 10),
  );
  const [newMeterVerifDate, setNewMeterVerifDate] = React.useState("2028-06-15");

  React.useEffect(() => {
    if (!Number.isFinite(officeId) || officeId <= 0) {
      return;
    }
    let active = true;
    setLoading(true);
    Promise.all([
      fetchOfficeDetail(officeId),
      fetchOfficeMeters(officeId),
      fetchOfficeReadings(officeId),
      fetchOfficeTasks(officeId),
      fetchCustomFields("post_office"),
      fetchDictionaries(),
      fetchOfficeStaff(officeId).catch(() => [] as OfficeStaffOut[]),
    ])
      .then(([detail, mRes, rRes, tRes, fieldsRes, dictsRes, staffRes]) => {
        if (!active) return;
        setOffice(detail);
        setDraftCustom(detail.custom_fields ?? {});
        setMeters(mRes);
        setReadings(rRes.items);
        setTasks(tRes);
        setCustomDefs(fieldsRes);
        setDictionaries(dictsRes);
        setStaffList(staffRes);
      })
      .catch(() => {
        // Toast уже показан в api/client.ts
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [officeId]);

  React.useEffect(() => {
    if (!Number.isFinite(officeId) || officeId <= 0) {
      return;
    }
    const { year, month } = parseYearMonth(period);
    fetchOfficeAnalytics(officeId, {
      year,
      month,
      normalize_gsop: normalizeGsop,
    })
      .then(setAnalytics)
      .catch(() => {
        // Toast уже показан
      });
  }, [officeId, period, normalizeGsop]);

  React.useEffect(() => {
    if (office) {
      setScreenContext({
        page: "office_detail",
        office_id: office.id,
        region_id: office.region_id,
        period,
        filters: { tab, normalize_gsop: normalizeGsop },
      });
    }
  }, [office, period, tab, normalizeGsop, setScreenContext]);

  const gsopChartOption = React.useMemo<echarts.EChartsOption>(() => {
    const points = analytics?.monthly_series_by_resource ?? [];
    return {
      tooltip: { trigger: "axis" },
      legend: { bottom: 0, textStyle: { color: "#475569", fontSize: 12 } },
      grid: { top: 16, left: 52, right: 16, bottom: 42 },
      xAxis: {
        type: "category",
        data: points.map((p) => p.period),
        axisLabel: { color: "#64748B", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#64748B", fontSize: 11 },
        splitLine: { lineStyle: { color: "#E2E8F0" } },
      },
      series: [
        {
          name: RESOURCE_LABELS.electricity,
          type: "bar",
          stack: "cost",
          color: RESOURCE_COLORS.electricity,
          data: points.map((p) => p.electricity_cost_rub),
        },
        {
          name: RESOURCE_LABELS.heat,
          type: "bar",
          stack: "cost",
          color: RESOURCE_COLORS.heat,
          data: points.map((p) => p.heat_cost_rub),
        },
        {
          name: RESOURCE_LABELS.water,
          type: "bar",
          stack: "cost",
          color: RESOURCE_COLORS.water,
          data: points.map((p) => p.water_cost_rub),
        },
        {
          name: RESOURCE_LABELS.gas,
          type: "bar",
          stack: "cost",
          color: RESOURCE_COLORS.gas,
          data: points.map((p) => p.gas_cost_rub),
        },
      ],
    };
  }, [analytics?.monthly_series_by_resource]);

  const canEditCustomFields =
    user?.role === "admin" || user?.role === "regional" || user?.role === "ops";
  const canEditOfficeContacts =
    canEditCustomFields ||
    (user?.role === "manager" && user.post_office_id === office?.id);
  const canUploadPhoto = canEditOfficeContacts;
  const canManageStaff = canEditOfficeContacts;

  const openEditSettings = () => {
    if (!office) return;
    setDraftName(office.name);
    setDraftTypeCode((office.office_type_code as OfficeTypeCode) || "urban");
    setDraftAddress(office.address);
    setDraftArea(String(office.area_m2));
    setDraftFloors(String(office.floors));
    setDraftVisitors(String(office.monthly_visitors));
    setDraftHeating(
      (office.heating_type as "central" | "gas_boiler" | "electric") || "central",
    );
    setDraftSchedule(office.work_schedule);
    setDraftManagerName(office.manager_name ?? "");
    setDraftEngineerName(office.engineer_name ?? "");
    setDraftLat(String(office.lat));
    setDraftLon(String(office.lon));
    setEditSettingsOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!office) return;
    setSavingSettings(true);
    try {
      const payload = canEditCustomFields
        ? {
            name: draftName.trim(),
            office_type_code: draftTypeCode,
            address: draftAddress.trim(),
            area_m2: Number(draftArea),
            floors: Number(draftFloors),
            monthly_visitors: Number(draftVisitors),
            heating_type: draftHeating,
            work_schedule: draftSchedule.trim(),
            manager_name: draftManagerName.trim() || null,
            engineer_name: draftEngineerName.trim() || null,
            lat: Number(draftLat),
            lon: Number(draftLon),
          }
        : {
            work_schedule: draftSchedule.trim(),
            manager_name: draftManagerName.trim() || null,
            engineer_name: draftEngineerName.trim() || null,
          };
      const updated = await updateOffice(office.id, payload);
      setOffice(updated);
      setEditSettingsOpen(false);
      showToast({
        title: "Настройки ОПС сохранены",
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!office || !newStaffName.trim()) return;
    setCreatingStaff(true);
    try {
      const creds = await createOfficeStaff(office.id, {
        full_name: newStaffName.trim(),
        role: user?.role === "manager" ? "staff" : newStaffRole,
        email: newStaffEmail.trim() || undefined,
        password: newStaffPassword.trim() || undefined,
      });
      setStaffList((prev) => [...prev, creds.user]);
      setIssuedStaffCreds(creds);
      setAddStaffOpen(false);
      setNewStaffName("");
      setNewStaffEmail("");
      setNewStaffPassword("");
      showToast({
        title: "Сотрудник создан",
        description: `Логин: ${creds.email}`,
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setCreatingStaff(false);
    }
  };

  const handleResetStaffPassword = async (targetUser: OfficeStaffOut) => {
    if (!office) return;
    setResettingUserId(targetUser.id);
    try {
      const creds = await resetOfficeStaffPassword(office.id, targetUser.id);
      setIssuedStaffCreds(creds);
      showToast({
        title: "Выдан новый пароль",
        description: `Логин: ${creds.email}`,
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setResettingUserId(null);
    }
  };

  const handleCopyCreds = async (text: string, marker: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLogin(marker);
      window.setTimeout(() => setCopiedLogin(null), 1500);
    } catch {
      // ignore clipboard error
    }
  };

  const handleCreateMeterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!office || !newMeterSerial.trim()) return;
    setCreatingMeter(true);
    try {
      const created = await createOfficeMeter(office.id, {
        resource_type: newMeterResource,
        serial_number: newMeterSerial.trim(),
        unit: newMeterUnit.trim(),
        installed_at: newMeterInstalled,
        verification_interval_months: newMeterResource === "water" ? 48 : 72,
        next_verification_date: newMeterVerifDate,
      });
      setMeters((prev) => [...prev, created]);
      setAddMeterOpen(false);
      setNewMeterSerial("");
      showToast({
        title: "Прибор учёта добавлен",
        description: `${getLabel(RESOURCE_LABELS, created.resource_type)} · №${created.serial_number}`,
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setCreatingMeter(false);
    }
  };

  const handleSaveCustomFields = async () => {
    if (!office) return;
    setSavingCustom(true);
    try {
      const updated = await updateOffice(office.id, {
        custom_fields: draftCustom,
      });
      setOffice(updated);
      setDraftCustom(updated.custom_fields ?? {});
      setEditingCustom(false);
      showToast({
        title: "Параметры обновлены",
        description: "Изменения сохранены и записаны в журнал аудита",
        variant: "success",
      });
    } catch {
      // Ошибка показана в Toast
    } finally {
      setSavingCustom(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !office) return;
    setUploadingPhoto(true);
    try {
      const res = await uploadOfficePhoto(office.id, file);
      setOffice((prev) => (prev ? { ...prev, photos_json: res.photos } : prev));
      showToast({
        title: "Фотография загружена",
        variant: "success",
      });
    } catch {
      // Ошибка показана в Toast
    } finally {
      setUploadingPhoto(false);
      e.target.value = "";
    }
  };

  const handleCreateTask = async (rec: RecommendationOut) => {
    if (!office) return;
    setCreatingTaskRecId(rec.id);
    try {
      const dueDate = new Date(Date.now() + 7 * 86400 * 1000)
        .toISOString()
        .slice(0, 10);
      const createdTask = await createTaskFromRecommendation({
        post_office_id: office.id,
        task_type_code: rec.measure_code === "meter_verification" ? "verification" : "to",
        title: rec.title,
        description: rec.explanation_text,
        due_date: dueDate,
        estimated_cost_rub: rec.capex_rub,
      });
      setTasks((prev) => [createdTask, ...prev]);
      showToast({
        title: "Задача добавлена в календарь",
        description: `Запланирована на ${formatDate(createdTask.due_date)}`,
        variant: "success",
      });
    } catch {
      // Ошибка показана в Toast
    } finally {
      setCreatingTaskRecId(null);
    }
  };

  if (loading && !office) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  if (!office) {
    return (
      <Card className="p-6">
        <p className="text-sm text-slate-600">Отделение не найдено.</p>
        <Button
          type="button"
          variant="outline"
          className="mt-3"
          onClick={() => navigate("/offices")}
        >
          Вернуться в реестр
        </Button>
      </Card>
    );
  }

  const tabs: { id: DetailTab; label: string }[] = [
    { id: "overview", label: "Обзор" },
    { id: "readings", label: "Показания" },
    { id: "tasks", label: "График работ" },
    { id: "analytics", label: "Аналитика и ГСОП" },
    { id: "recommendations", label: "Рекомендации (₽)" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => navigate("/offices")}
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
          <span>Реестр отделений</span>
        </Button>
      </div>

      {/* Header card */}
      <Card className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            {office.photos_json.length > 0 ? (
              <img
                src={office.photos_json[0]}
                alt={office.name}
                className="h-20 w-28 shrink-0 rounded-lg border border-slate-200 object-cover"
              />
            ) : (
              <div className="flex h-20 w-28 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-400">
                Нет фото
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  Индекс {office.postal_code} · {office.region_name}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      EFFICIENCY_CLASS_BADGE_CLASSES[
                        office.efficiency_class as EfficiencyClass
                      ] ?? "border border-slate-200 bg-slate-100 text-slate-700",
                    )}
                  >
                    Класс {office.efficiency_class}
                  </span>
                  <GlossaryTooltip term="efficiency_class" />
                </span>
                <Badge
                  variant={
                    office.status === "critical"
                      ? "danger"
                      : office.status === "warning"
                        ? "warning"
                        : "success"
                  }
                >
                  {getLabel(OFFICE_STATUS_LABELS, office.status)}
                </Badge>
                {office.is_safety_alert ? (
                  <Badge variant="danger">
                    <ShieldAlert className="h-3 w-3" strokeWidth={1.75} />
                    <span>ИБ-алерт</span>
                  </Badge>
                ) : null}
              </div>

              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
                {office.name}
              </h2>
              <p className="text-sm text-slate-500">
                {office.address} ·{" "}
                {getLabel(OFFICE_TYPE_LABELS, office.office_type_code)} ·{" "}
                {formatNum(office.area_m2, 0)} м²
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-right">
              <p className="text-[11px] text-slate-500">
                {formatPeriod(period)}
              </p>
              <p className="text-lg font-bold tabular-nums text-slate-900">
                {formatRub(office.latest_kpis.cost_rub_month)}
              </p>
              <p className="text-xs tabular-nums text-slate-500">
                {formatNum(office.latest_kpis.cost_per_m2, 0)} ₽/м²
              </p>
            </div>

            <Button
              type="button"
              variant="ai"
              onClick={() =>
                openWithPrompt(
                  `Разбери причины перерасхода и составь план мер для ОПС №${office.postal_code}.`,
                )
              }
            >
              <Sparkles className="h-4 w-4" strokeWidth={1.75} />
              <span>Разобрать с ИИ</span>
            </Button>
          </div>
        </div>

        {/* 5 Tabs */}
        <div
          role="tablist"
          aria-label="Разделы карточки отделения"
          className="mt-5 flex flex-wrap gap-1 border-t border-slate-200 pt-3"
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors",
                tab === item.id
                  ? "bg-blue-700 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </Card>

      {/* Tab 1: Overview */}
      {tab === "overview" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-6">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>Паспорт отделения</CardTitle>
              {canEditOfficeContacts ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={openEditSettings}
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Настройки ОПС
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-500">Отопление</p>
                <p className="font-medium text-slate-900">
                  {getLabel(HEATING_TYPE_LABELS, office.heating_type)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Этажность / Посетители</p>
                <p className="font-medium tabular-nums text-slate-900">
                  {office.floors} эт. · {formatNum(office.monthly_visitors, 0)}{" "}
                  пос./мес
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Режим работы</p>
                <p className="font-medium text-slate-900">
                  {office.work_schedule}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Руководитель / Инженер</p>
                <p className="font-medium text-slate-900">
                  {office.manager_name ?? "—"} / {office.engineer_name ?? "—"}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Координаты</p>
                <p className="font-mono text-xs text-slate-700 tabular-nums">
                  {office.lat.toFixed(4)}, {office.lon.toFixed(4)}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-6">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Поля конструктора (No-code)</CardTitle>
              {canEditCustomFields ? (
                editingCustom ? (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingCustom(false);
                        setDraftCustom(office.custom_fields ?? {});
                      }}
                    >
                      Отмена
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingCustom}
                      onClick={() => void handleSaveCustomFields()}
                    >
                      Сохранить
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingCustom(true)}
                  >
                    Изменить
                  </Button>
                )
              ) : null}
            </CardHeader>
            <CardContent>
              <DynamicFieldsRenderer
                fields={customDefs}
                dictionaries={dictionaries}
                values={editingCustom ? draftCustom : office.custom_fields}
                mode={editingCustom ? "edit" : "view"}
                onChange={(k, v) =>
                  setDraftCustom((prev) => ({ ...prev, [k]: v }))
                }
              />
            </CardContent>
          </Card>

          <Card className="lg:col-span-12">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Фотографии объекта ({office.photos_json.length})</CardTitle>
              {canUploadPhoto ? (
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <Camera className="h-4 w-4" strokeWidth={1.75} />
                  <span>{uploadingPhoto ? "Загрузка..." : "Загрузить фото"}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingPhoto}
                    onChange={(e) => void handlePhotoUpload(e)}
                    className="hidden"
                  />
                </label>
              ) : null}
            </CardHeader>
            <CardContent>
              {office.photos_json.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Фотографии фасада и инженерных узлов пока не загружены.
                </p>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {office.photos_json.map((url) => (
                    <img
                      key={url}
                      src={url}
                      alt={office.name}
                      className="h-32 w-48 rounded-lg border border-slate-200 object-cover"
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Сотрудники и управляющие: логины и пароли */}
          <Card className="lg:col-span-12">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-blue-700" strokeWidth={1.75} />
                <CardTitle>
                  Сотрудники и управляющие ОПС ({staffList.length})
                </CardTitle>
              </div>
              {canManageStaff ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setNewStaffRole("staff");
                    setAddStaffOpen(true);
                  }}
                >
                  <UserPlus className="h-4 w-4" strokeWidth={1.75} />
                  Добавить сотрудника
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3">
              {issuedStaffCreds ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Доступ для <strong>{issuedStaffCreds.user.full_name}</strong>: Логин:{" "}
                      <strong className="font-mono">{issuedStaffCreds.email}</strong> · Пароль:{" "}
                      <strong className="font-mono">{issuedStaffCreds.password}</strong>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyCreds(
                            `Логин: ${issuedStaffCreds.email}\nПароль: ${issuedStaffCreds.password}`,
                            issuedStaffCreds.email,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
                      >
                        {copiedLogin === issuedStaffCreds.email ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Скопировано
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Копировать
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIssuedStaffCreds(null)}
                        className="text-emerald-700 hover:underline"
                      >
                        Скрыть
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {staffList.length === 0 ? (
                <p className="text-sm text-slate-500">
                  К этому отделению ещё не привязаны учётные записи сотрудников и управляющего.
                </p>
              ) : (
                <div className="w-full overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                      <tr>
                        <th className="whitespace-nowrap px-4 py-2.5">ФИО</th>
                        <th className="whitespace-nowrap px-4 py-2.5">Роль</th>
                        <th className="whitespace-nowrap px-4 py-2.5">Логин (email)</th>
                        <th className="whitespace-nowrap px-4 py-2.5">Пароль</th>
                        {canManageStaff ? (
                          <th className="whitespace-nowrap px-4 py-2.5 text-right">Действие</th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {staffList.map((member) => {
                        const canReset =
                          canEditCustomFields ||
                          (user?.role === "manager" && member.role === "staff");
                        return (
                          <tr key={member.id}>
                            <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900">
                              {member.full_name}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              <Badge variant={member.role === "manager" ? "info" : "neutral"}>
                                {ROLE_LABELS[member.role]}
                              </Badge>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-700">
                              {member.email}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-700">
                              {member.demo_password ? (
                                <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-900">
                                  {member.demo_password}
                                </span>
                              ) : (
                                <span className="text-slate-400">
                                  Скрыт (сбросьте пароль для выдачи)
                                </span>
                              )}
                            </td>
                            {canManageStaff ? (
                              <td className="whitespace-nowrap px-4 py-2.5 text-right">
                                {canReset ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={resettingUserId === member.id}
                                    onClick={() => void handleResetStaffPassword(member)}
                                  >
                                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                                    {resettingUserId === member.id
                                      ? "Сброс..."
                                      : "Выдать новый пароль"}
                                  </Button>
                                ) : null}
                              </td>
                            ) : null}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Tab 2: Readings & Meters */}
      {tab === "readings" ? (
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>Приборы учёта ({meters.length})</CardTitle>
              {canEditCustomFields ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setAddMeterOpen(true)}
                >
                  <Plus className="h-4 w-4" strokeWidth={1.75} />
                  Добавить прибор учёта
                </Button>
              ) : null}
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                    <th className="px-4 py-2.5">Ресурс</th>
                    <th className="px-4 py-2.5">Серийный №</th>
                    <th className="px-4 py-2.5 text-right">Последнее показание</th>
                    <th className="px-4 py-2.5">Следующая поверка</th>
                    <th className="px-4 py-2.5">Статус поверки</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {meters.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-2.5 font-medium">
                        {getLabel(RESOURCE_LABELS, m.resource_type)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                        {m.serial_number}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {m.last_reading_value !== null &&
                        m.last_reading_value !== undefined
                          ? `${formatNum(m.last_reading_value, 2)} ${m.unit}`
                          : "—"}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">
                        {formatDate(m.next_verification_date)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge
                          variant={
                            m.verification_status === "overdue"
                              ? "danger"
                              : m.verification_status === "due_soon"
                                ? "warning"
                                : "success"
                          }
                        >
                          {m.verification_status === "overdue"
                            ? "Просрочена"
                            : m.verification_status === "due_soon"
                              ? `Через ${m.days_to_verification ?? 0} дн.`
                              : "В норме"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>История показаний</CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                    <th className="px-4 py-2.5">Период</th>
                    <th className="px-4 py-2.5">Ресурс</th>
                    <th className="px-4 py-2.5 text-right">Показание</th>
                    <th className="px-4 py-2.5 text-right">Расход</th>
                    <th className="px-4 py-2.5 text-right">Начислено</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {readings.slice(0, 24).map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 tabular-nums">
                        {formatPeriod(`${r.period_year}-${String(r.period_month).padStart(2, "0")}`)}
                      </td>
                      <td className="px-4 py-2.5">
                        {getLabel(RESOURCE_LABELS, r.resource_type)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {formatNum(r.value_cumulative, 2)} {r.unit ?? ""}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {formatNum(r.consumption, 2)} {r.unit ?? ""}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                        {formatRub(r.cost_rub)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {/* Tab 3: Tasks */}
      {tab === "tasks" ? (
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>График работ и заявок ({tasks.length})</CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate("/tasks")}
            >
              Открыть календарь
            </Button>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                  <th className="px-4 py-2.5">Задача</th>
                  <th className="px-4 py-2.5">Тип</th>
                  <th className="px-4 py-2.5">Подрядчик</th>
                  <th className="px-4 py-2.5">Срок</th>
                  <th className="px-4 py-2.5">Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tasks.map((task) => (
                  <tr key={task.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {task.title}
                    </td>
                    <td className="px-4 py-2.5">
                      {getLabel(TASK_TYPE_LABELS, task.task_type_code)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {task.contractor_name ?? "—"}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">
                      {formatDate(task.due_date)}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge
                        variant={
                          task.status === "overdue"
                            ? "danger"
                            : task.status === "done"
                              ? "success"
                              : task.status === "in_progress"
                                ? "info"
                                : "neutral"
                        }
                      >
                        {getLabel(TASK_STATUS_LABELS, task.status)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {/* Tab 4: Analytics & GSOP */}
      {tab === "analytics" ? (
        <div className="space-y-4">
          {analytics ? (
            <>
              <Card
                className={cn(
                  "border p-4",
                  analytics.gsop_verdict_text.toLowerCase().includes("перетоп")
                    ? "border-red-200 bg-red-50/70 text-red-900"
                    : "border-emerald-200 bg-emerald-50/70 text-emerald-900",
                )}
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0"
                    strokeWidth={1.75}
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-semibold">Вердикт погодной нормализации ГСОП</p>
                      <GlossaryTooltip term="gsop" />
                    </div>
                    <p className="mt-1 text-sm">{analytics.gsop_verdict_text}</p>
                  </div>
                </div>
              </Card>

              <div className="grid gap-4 md:grid-cols-3">
                <Card className="p-4">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs text-slate-500">Сравнение с кластером (EnPI)</p>
                    <GlossaryTooltip term="enpi" />
                  </div>
                  <p className="mt-1 text-xl font-bold tabular-nums">
                    {formatNum(analytics.cluster_benchmark.office_cost_per_m2, 0)}{" "}
                    ₽/м²
                  </p>
                  <p className="mt-1 text-xs tabular-nums text-slate-500">
                    Медиана кластера:{" "}
                    {formatNum(
                      analytics.cluster_benchmark.cluster_median_cost_per_m2,
                      0,
                    )}{" "}
                    ₽/м² ({analytics.cluster_benchmark.deviation_pct > 0 ? "+" : ""}
                    {formatNum(analytics.cluster_benchmark.deviation_pct, 1)}%)
                  </p>
                </Card>

                <Card className="p-4">
                  <p className="text-xs text-slate-500">Удельная ЭЭ</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">
                    {formatNum(analytics.office_kpis.electricity_per_m2, 1)} кВт·ч/м²
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-xs tabular-nums text-slate-500">
                    <span>ГСОП тепло: {formatNum(analytics.office_kpis.heat_per_m2_gsop, 5)}</span>
                    <GlossaryTooltip term="gsop" />
                  </p>
                </Card>

                <Card className="p-4">
                  <p className="text-xs text-slate-500">Динамика YoY</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">
                    {analytics.office_kpis.yoy_delta_pct > 0 ? "+" : ""}
                    {formatNum(analytics.office_kpis.yoy_delta_pct, 1)}%
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Открытых аномалий: {analytics.office_kpis.open_anomalies_count}
                  </p>
                </Card>
              </div>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle>Расходы по ресурсам (14 месяцев)</CardTitle>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={normalizeGsop}
                        onChange={(e) => setNormalizeGsop(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                      <span>Нормализация ГСОП</span>
                    </label>
                    <GlossaryTooltip term="gsop" />
                  </div>
                </CardHeader>
                <CardContent>
                  <EChartBox option={gsopChartOption} />
                </CardContent>
              </Card>

              {analytics.anomalies.length > 0 ? (
                <Card>
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <CardTitle>Зафиксированные аномалии</CardTitle>
                      <GlossaryTooltip term="risk_1_5" />
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {analytics.anomalies.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-lg border border-slate-200 p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {getLabel(ANOMALY_TYPE_LABELS, a.anomaly_type)}
                          </span>
                          <span className="font-bold tabular-nums text-red-700">
                            +{formatRub(a.overpay_rub_month)}/мес
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          {a.explanation_text}
                        </p>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              ) : null}
            </>
          ) : (
            <Skeleton className="h-72 w-full rounded-xl" />
          )}
        </div>
      ) : null}

      {/* Tab 5: Recommendations */}
      {tab === "recommendations" ? (
        <div className="space-y-3">
          {(analytics?.recommendations ?? []).length === 0 ? (
            <Card className="p-6 text-sm text-slate-500">
              Активных рекомендаций для этого отделения нет — показатели в норме.
            </Card>
          ) : (
            (analytics?.recommendations ?? []).map((rec) => (
              <Card key={rec.id} className="p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="info">
                        {getLabel(RECOMMENDATION_STATUS_LABELS, rec.status)}
                      </Badge>
                      <span className="text-xs text-slate-500">{rec.norm_ref}</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {rec.title}
                    </h3>
                    <p className="text-sm text-slate-600">
                      {rec.explanation_text}
                    </p>
                    {rec.action_steps_json.length > 0 ? (
                      <ul className="list-inside list-disc space-y-1 text-xs text-slate-600">
                        {rec.action_steps_json.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-col items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 lg:w-64">
                    <div className="w-full space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Экономия в год:</span>
                        <span className="font-bold tabular-nums text-emerald-700">
                          {formatRub(rec.saving_rub_year)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">CAPEX:</span>
                        <span className="font-medium tabular-nums text-slate-900">
                          {formatRub(rec.capex_rub)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Окупаемость:</span>
                        <span className="font-medium tabular-nums text-slate-900">
                          {rec.payback_months
                            ? `${formatNum(rec.payback_months, 1)} мес.`
                            : "—"}
                        </span>
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={creatingTaskRecId === rec.id}
                      onClick={() => void handleCreateTask(rec)}
                    >
                      <CalendarPlus className="h-4 w-4" strokeWidth={1.75} />
                      <span>
                        {creatingTaskRecId === rec.id
                          ? "Создание..."
                          : "Создать задачу в календаре"}
                      </span>
                    </Button>
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>
      ) : null}

      {/* Модальное окно редактирования настроек ОПС */}
      {editSettingsOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Редактирование настроек ОПС"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Настройки отделения ({office.postal_code})
              </h3>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setEditSettingsOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveSettings(e)} className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {canEditCustomFields ? (
                  <>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-medium text-slate-700">
                        Наименование ОПС *
                      </label>
                      <Input
                        required
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-700">
                        Тип отделения *
                      </label>
                      <select
                        value={draftTypeCode}
                        onChange={(e) => setDraftTypeCode(e.target.value as OfficeTypeCode)}
                        className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                      >
                        {(["flagship", "urban", "suburban", "rural"] as const).map((t) => (
                          <option key={t} value={t}>
                            {OFFICE_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-700">
                        Тип отопления *
                      </label>
                      <select
                        value={draftHeating}
                        onChange={(e) =>
                          setDraftHeating(
                            e.target.value as "central" | "gas_boiler" | "electric",
                          )
                        }
                        className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                      >
                        <option value="central">Центральное отопление</option>
                        <option value="gas_boiler">Автономный газовый котёл</option>
                        <option value="electric">Электроотопление</option>
                      </select>
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-medium text-slate-700">
                        Адрес *
                      </label>
                      <Input
                        required
                        value={draftAddress}
                        onChange={(e) => setDraftAddress(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-700">
                        Площадь (м²) *
                      </label>
                      <Input
                        required
                        type="number"
                        min="1"
                        step="0.1"
                        value={draftArea}
                        onChange={(e) => setDraftArea(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-700">
                        Этажность *
                      </label>
                      <Input
                        required
                        type="number"
                        min="1"
                        value={draftFloors}
                        onChange={(e) => setDraftFloors(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-700">
                        Посетителей в месяц *
                      </label>
                      <Input
                        required
                        type="number"
                        min="0"
                        value={draftVisitors}
                        onChange={(e) => setDraftVisitors(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-700">
                        Координаты (lat / lon)
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          type="number"
                          step="0.00001"
                          value={draftLat}
                          onChange={(e) => setDraftLat(e.target.value)}
                        />
                        <Input
                          type="number"
                          step="0.00001"
                          value={draftLon}
                          onChange={(e) => setDraftLon(e.target.value)}
                        />
                      </div>
                    </div>
                  </>
                ) : null}

                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-medium text-slate-700">
                    График работы *
                  </label>
                  <Input
                    required
                    value={draftSchedule}
                    onChange={(e) => setDraftSchedule(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Руководитель ОПС
                  </label>
                  <Input
                    value={draftManagerName}
                    onChange={(e) => setDraftManagerName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Инженер эксплуатации
                  </label>
                  <Input
                    value={draftEngineerName}
                    onChange={(e) => setDraftEngineerName(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditSettingsOpen(false)}
                >
                  Отмена
                </Button>
                <Button type="submit" disabled={savingSettings}>
                  {savingSettings ? "Сохранение..." : "Сохранить настройки"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Модальное окно создания сотрудника / управляющего */}
      {addStaffOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Добавить сотрудника ОПС"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Новый доступ для ОПС №{office.postal_code}
              </h3>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setAddStaffOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateStaffSubmit(e)} className="mt-4 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">ФИО *</label>
                <Input
                  required
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  placeholder="Иванов Пётр Сергеевич"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">Роль *</label>
                <select
                  value={user?.role === "manager" ? "staff" : newStaffRole}
                  disabled={user?.role === "manager"}
                  onChange={(e) =>
                    setNewStaffRole(e.target.value as "staff" | "manager")
                  }
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm disabled:bg-slate-50"
                >
                  <option value="staff">Сотрудник ОПС (staff)</option>
                  {canEditCustomFields ? (
                    <option value="manager">Руководитель ОПС (manager)</option>
                  ) : null}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">
                  Логин / Email (оставьте пустым для автогенерации)
                </label>
                <Input
                  type="email"
                  value={newStaffEmail}
                  onChange={(e) => setNewStaffEmail(e.target.value)}
                  placeholder={`staff.${office.postal_code}@post-energy.ru`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">
                  Пароль (от 6 симв., оставьте пустым для автогенерации)
                </label>
                <Input
                  type="text"
                  minLength={6}
                  value={newStaffPassword}
                  onChange={(e) => setNewStaffPassword(e.target.value)}
                  placeholder="Автогенерация надёжного пароля"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAddStaffOpen(false)}
                >
                  Отмена
                </Button>
                <Button type="submit" disabled={creatingStaff}>
                  {creatingStaff ? "Создание..." : "Создать доступ"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Модальное окно добавления прибора учёта */}
      {addMeterOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Добавить прибор учёта"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Новый прибор учёта ОПС №{office.postal_code}
              </h3>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setAddMeterOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateMeterSubmit(e)} className="mt-4 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">Ресурс *</label>
                <select
                  value={newMeterResource}
                  onChange={(e) => {
                    const res = e.target.value as
                      | "electricity"
                      | "heat"
                      | "water"
                      | "gas";
                    setNewMeterResource(res);
                    setNewMeterUnit(
                      res === "electricity"
                        ? "кВт·ч"
                        : res === "heat"
                          ? "Гкал"
                          : "м³",
                    );
                  }}
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                >
                  <option value="electricity">Электроэнергия</option>
                  <option value="water">Водоснабжение</option>
                  <option value="heat">Тепловая энергия</option>
                  <option value="gas">Природный газ</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Серийный № *
                  </label>
                  <Input
                    required
                    value={newMeterSerial}
                    onChange={(e) => setNewMeterSerial(e.target.value)}
                    placeholder={`WA-${office.postal_code}-04`}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Ед. изм. *
                  </label>
                  <Input
                    required
                    value={newMeterUnit}
                    onChange={(e) => setNewMeterUnit(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Дата установки *
                  </label>
                  <Input
                    required
                    type="date"
                    value={newMeterInstalled}
                    onChange={(e) => setNewMeterInstalled(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Следующая поверка *
                  </label>
                  <Input
                    required
                    type="date"
                    value={newMeterVerifDate}
                    onChange={(e) => setNewMeterVerifDate(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAddMeterOpen(false)}
                >
                  Отмена
                </Button>
                <Button type="submit" disabled={creatingMeter}>
                  {creatingMeter ? "Сохранение..." : "Добавить прибор"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

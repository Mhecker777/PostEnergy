import * as React from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Send,
  Sparkles,
  Upload,
} from "lucide-react";

import { ApiError } from "@/api/client";
import {
  commitReadingsImport,
  downloadReadings1cCsv,
  downloadReadingsTemplate,
  fetchOfficeMetersList,
  fetchOfficesForSelect,
  fetchReadingsList,
  ocrMeterPhoto,
  previewReadingsImport,
  submitReading,
} from "@/api/readings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import { useAuth } from "@/context/AuthContext";
import {
  formatDate,
  formatNum,
  formatOfficeName,
  formatPeriod,
  formatRub,
  formatUnitValue,
} from "@/lib/format";
import {
  RESOURCE_LABELS,
  RESOURCE_UNITS,
  getLabel,
  type ResourceType,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type {
  ImportPreviewResponse,
  MeterItem,
  OcrPhotoResponse,
  OfficeSelectOption,
  PossibleTypoDetail,
  ReadingCreateResponse,
  ReadingItem,
  ReadingSource,
} from "@/types/readings";

type ReadingsTab = "entry" | "import" | "history";

const DEFAULT_FALLBACK_TARIFFS: Record<string, number> = {
  electricity: 6.8,
  heat: 2350,
  water: 48,
  gas: 7.9,
};

const SOURCE_LABELS: Record<string, string> = {
  manual: "Вручную",
  csv: "Импорт CSV/XLSX",
  photo_ai: "Фото OCR (ИИ)",
  seed: "Архив",
};

const MONTHS_OPTIONS = [
  { value: 1, label: "Январь" },
  { value: 2, label: "Февраль" },
  { value: 3, label: "Март" },
  { value: 4, label: "Апрель" },
  { value: 5, label: "Май" },
  { value: 6, label: "Июнь" },
  { value: 7, label: "Июль" },
  { value: 8, label: "Август" },
  { value: 9, label: "Сентябрь" },
  { value: 10, label: "Октябрь" },
  { value: 11, label: "Ноябрь" },
  { value: 12, label: "Декабрь" },
] as const;

export interface ReadingPreviewCalc {
  parsedValue: number | null;
  delta: number | null;
  estimatedCostRub: number | null;
  isNegativeWithoutReset: boolean;
}

export function calculateReadingPreview(
  newValueRaw: string,
  lastValue: number | null,
  isCounterReset: boolean,
  unitTariff: number,
): ReadingPreviewCalc {
  const normalized = newValueRaw.replace(/\s+/g, "").replace(",", ".").trim();
  if (!normalized) {
    return {
      parsedValue: null,
      delta: null,
      estimatedCostRub: null,
      isNegativeWithoutReset: false,
    };
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      parsedValue: null,
      delta: null,
      estimatedCostRub: null,
      isNegativeWithoutReset: false,
    };
  }
  const delta =
    lastValue !== null && !isCounterReset ? parsed - lastValue : parsed;
  if (delta < 0) {
    return {
      parsedValue: parsed,
      delta,
      estimatedCostRub: null,
      isNegativeWithoutReset: true,
    };
  }
  return {
    parsedValue: parsed,
    delta,
    estimatedCostRub: Math.round(delta * unitTariff * 100) / 100,
    isNegativeWithoutReset: false,
  };
}

export function extractPossibleTypoError(err: unknown): PossibleTypoDetail | null {
  if (!(err instanceof ApiError) || err.status !== 409) {
    return null;
  }
  const detail =
    err.detail && typeof err.detail === "object"
      ? (err.detail as Record<string, unknown>)
      : null;
  const code =
    typeof detail?.code === "string" ? detail.code : (err.code ?? "POSSIBLE_TYPO");
  if (code !== "POSSIBLE_TYPO") {
    return null;
  }
  const message =
    typeof detail?.message === "string" && detail.message.trim().length > 0
      ? detail.message
      : err.message;
  const calculated =
    typeof detail?.calculated_consumption === "number"
      ? detail.calculated_consumption
      : null;
  const avg6m = typeof detail?.avg_6m === "number" ? detail.avg_6m : null;
  return {
    code,
    message,
    calculated_consumption: calculated,
    avg_6m: avg6m,
  };
}

function parsePeriodYearMonth(period: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) {
    return { year: 2026, month: 11 };
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function ReadingsPage() {
  const { user } = useAuth();
  const { period, setScreenContext } = useAI();
  const { showToast } = useToast();

  const initialPeriod = React.useMemo(() => parsePeriodYearMonth(period), [period]);

  const [activeTab, setActiveTab] = React.useState<ReadingsTab>("entry");

  const [offices, setOffices] = React.useState<OfficeSelectOption[]>([]);
  const [loadingOffices, setLoadingOffices] = React.useState(true);
  const [selectedOfficeId, setSelectedOfficeId] = React.useState<number | null>(
    user?.post_office_id ?? null,
  );

  // Manual entry state
  const [meters, setMeters] = React.useState<MeterItem[]>([]);
  const [loadingMeters, setLoadingMeters] = React.useState(false);
  const [selectedMeterId, setSelectedMeterId] = React.useState<number | null>(null);
  const [meterUnitTariff, setMeterUnitTariff] = React.useState<number>(6.8);

  const [periodYear, setPeriodYear] = React.useState<number>(initialPeriod.year);
  const [periodMonth, setPeriodMonth] = React.useState<number>(initialPeriod.month);
  const [readingDate, setReadingDate] = React.useState<string>(todayIsoDate);
  const [valueInput, setValueInput] = React.useState<string>("");
  const [isCounterReset, setIsCounterReset] = React.useState<boolean>(false);
  const [source, setSource] = React.useState<ReadingSource>("manual");

  // OCR state
  const ocrInputRef = React.useRef<HTMLInputElement | null>(null);
  const [ocrLoading, setOcrLoading] = React.useState(false);
  const [ocrResult, setOcrResult] = React.useState<OcrPhotoResponse | null>(null);

  // 409 POSSIBLE_TYPO state
  const [typoWarning, setTypoWarning] = React.useState<PossibleTypoDetail | null>(
    null,
  );
  const [confirmTypoChecked, setConfirmTypoChecked] = React.useState(false);
  const [validationNote, setValidationNote] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [lastSubmitted, setLastSubmitted] =
    React.useState<ReadingCreateResponse | null>(null);

  // Import Excel/CSV state
  const importInputRef = React.useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = React.useState(false);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewFileName, setPreviewFileName] = React.useState<string | null>(null);
  const [importPreview, setImportPreview] =
    React.useState<ImportPreviewResponse | null>(null);
  const [committingImport, setCommittingImport] = React.useState(false);

  // History registry state
  const [historyItems, setHistoryItems] = React.useState<ReadingItem[]>([]);
  const [historyTotal, setHistoryTotal] = React.useState(0);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [historyOfficeId, setHistoryOfficeId] = React.useState<number | null>(
    user?.post_office_id ?? null,
  );
  const [historyResource, setHistoryResource] = React.useState<string>("");
  const [historyPeriodOnly, setHistoryPeriodOnly] = React.useState<boolean>(false);

  const isSingleOfficeRole =
    user?.role === "staff" || user?.role === "manager";

  // Sync period when global topbar period changes
  React.useEffect(() => {
    const parsed = parsePeriodYearMonth(period);
    setPeriodYear(parsed.year);
    setPeriodMonth(parsed.month);
  }, [period]);

  // Sync AI screen context
  React.useEffect(() => {
    setScreenContext({
      page: "readings",
      office_id: selectedOfficeId,
      region_id: user?.region_id ?? null,
      period,
      filters: {
        tab: activeTab,
        resource_type: historyResource || undefined,
      },
    });
  }, [activeTab, historyResource, period, selectedOfficeId, setScreenContext, user?.region_id]);

  // Load accessible offices once
  React.useEffect(() => {
    let active = true;
    setLoadingOffices(true);
    fetchOfficesForSelect()
      .then((items) => {
        if (!active) {
          return;
        }
        setOffices(items);
        if (items.length > 0) {
          const preferred =
            user?.post_office_id && items.some((o) => o.id === user.post_office_id)
              ? user.post_office_id
              : items[0].id;
          setSelectedOfficeId((prev) => prev ?? preferred);
          setHistoryOfficeId((prev) =>
            isSingleOfficeRole ? preferred : prev,
          );
        }
      })
      .catch(() => {
        // Ошибка показана в Toast
      })
      .finally(() => {
        if (active) {
          setLoadingOffices(false);
        }
      });

    return () => {
      active = false;
    };
  }, [isSingleOfficeRole, user?.post_office_id]);

  // Load meters for selected office
  const loadMetersForOffice = React.useCallback((officeId: number) => {
    setLoadingMeters(true);
    fetchOfficeMetersList(officeId)
      .then((list) => {
        const activeMeters = list.filter((m) => m.is_active);
        setMeters(activeMeters);
        setSelectedMeterId((prev) => {
          if (prev && activeMeters.some((m) => m.id === prev)) {
            return prev;
          }
          return activeMeters[0]?.id ?? null;
        });
      })
      .catch(() => {
        setMeters([]);
      })
      .finally(() => {
        setLoadingMeters(false);
      });
  }, []);

  React.useEffect(() => {
    if (selectedOfficeId) {
      loadMetersForOffice(selectedOfficeId);
    } else {
      setMeters([]);
      setSelectedMeterId(null);
    }
  }, [loadMetersForOffice, selectedOfficeId]);

  const selectedMeter = React.useMemo(
    () => meters.find((m) => m.id === selectedMeterId) ?? null,
    [meters, selectedMeterId],
  );

  // Estimate live unit tariff from meter's recent readings
  React.useEffect(() => {
    if (!selectedMeter) {
      return;
    }
    const fallbackRate =
      DEFAULT_FALLBACK_TARIFFS[selectedMeter.resource_type] ?? 6.8;
    setMeterUnitTariff(fallbackRate);

    let active = true;
    fetchReadingsList({ meter_id: selectedMeter.id, limit: 6 })
      .then((res) => {
        if (!active) {
          return;
        }
        const withConsumption = res.items.find(
          (item) => item.consumption > 0 && item.cost_rub > 0,
        );
        if (withConsumption) {
          setMeterUnitTariff(
            withConsumption.cost_rub / withConsumption.consumption,
          );
        }
      })
      .catch(() => {
        // Используем базовый тариф ресурса при ошибке загрузки
      });

    return () => {
      active = false;
    };
  }, [selectedMeter]);

  // Load readings registry
  const loadHistory = React.useCallback(() => {
    setHistoryLoading(true);
    const parsedPeriod = parsePeriodYearMonth(period);
    fetchReadingsList({
      post_office_id: historyOfficeId,
      resource_type: historyResource || undefined,
      year: historyPeriodOnly ? parsedPeriod.year : null,
      month: historyPeriodOnly ? parsedPeriod.month : null,
      limit: 50,
    })
      .then((res) => {
        setHistoryItems(res.items);
        setHistoryTotal(res.total);
      })
      .catch(() => {
        // Ошибка показана в Toast
      })
      .finally(() => {
        setHistoryLoading(false);
      });
  }, [historyOfficeId, historyPeriodOnly, historyResource, period]);

  React.useEffect(() => {
    if (activeTab === "history") {
      loadHistory();
    }
  }, [activeTab, loadHistory]);

  const previewCalc = React.useMemo(
    () =>
      calculateReadingPreview(
        valueInput,
        selectedMeter?.last_reading_value ?? null,
        isCounterReset,
        meterUnitTariff,
      ),
    [
      isCounterReset,
      meterUnitTariff,
      selectedMeter?.last_reading_value,
      valueInput,
    ],
  );

  const handleMeterChange = (meterId: number) => {
    setSelectedMeterId(meterId);
    setTypoWarning(null);
    setConfirmTypoChecked(false);
    setValidationNote("");
    setFormError(null);
    setOcrResult(null);
    setSource("manual");
  };

  const handleValueChange = (nextValue: string) => {
    setValueInput(nextValue);
    setTypoWarning(null);
    setConfirmTypoChecked(false);
    setFormError(null);
    if (source === "photo_ai") {
      setSource("manual");
    }
  };

  const handleOcrFileSelect = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    setOcrLoading(true);
    setFormError(null);
    try {
      const result = await ocrMeterPhoto(file);
      setOcrResult(result);
      setValueInput(String(result.recognized_value));
      setSource("photo_ai");
      setTypoWarning(null);
      setConfirmTypoChecked(false);
      showToast({
        title: "Показание распознано",
        description: `Считано значение ${formatNum(result.recognized_value, 3)} (точность ${Math.round(result.confidence * 100)}%)`,
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setOcrLoading(false);
    }
  };

  const sendReadingRequest = async (confirmAnomaly: boolean) => {
    if (!selectedMeter) {
      setFormError("Выберите прибор учёта.");
      return;
    }
    if (previewCalc.parsedValue === null) {
      setFormError("Введите корректное числовое показание счётчика.");
      return;
    }
    if (previewCalc.isNegativeWithoutReset) {
      setFormError(
        "Новое показание меньше предыдущего. Проверьте ввод или отметьте «Счётчик сброшен / заменён».",
      );
      return;
    }
    if (confirmAnomaly) {
      if (!confirmTypoChecked) {
        setFormError("Установите флажок подтверждения перед отправкой.");
        return;
      }
      if (!validationNote.trim()) {
        setFormError("Укажите причину повышенного расхода в комментарии.");
        return;
      }
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const res = await submitReading({
        meter_id: selectedMeter.id,
        period_year: periodYear,
        period_month: periodMonth,
        reading_date: readingDate,
        value_cumulative: previewCalc.parsedValue,
        is_counter_reset: isCounterReset,
        confirm_anomaly: confirmAnomaly,
        validation_note: validationNote.trim() || null,
        source,
      });

      setLastSubmitted(res);
      setTypoWarning(null);
      setConfirmTypoChecked(false);
      setValidationNote("");
      setValueInput("");
      setIsCounterReset(false);
      setOcrResult(null);
      setSource("manual");

      showToast({
        title: "Показание сохранено",
        description: `Расход: ${formatNum(res.reading.consumption, 2)}, начислено: ${formatRub(res.reading.cost_rub)}`,
        variant: "success",
      });

      if (selectedOfficeId) {
        loadMetersForOffice(selectedOfficeId);
      }
      if (activeTab === "history") {
        loadHistory();
      }
    } catch (err) {
      const typo = extractPossibleTypoError(err);
      if (typo) {
        setTypoWarning(typo);
        setConfirmTypoChecked(false);
      } else if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError("Не удалось сохранить показание. Попробуйте снова.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void sendReadingRequest(false);
  };

  const handlePreviewFile = async (file: File) => {
    setPreviewLoading(true);
    setPreviewFileName(file.name);
    try {
      const res = await previewReadingsImport(file);
      setImportPreview(res);
      showToast({
        title: "Файл проверен",
        description: `Корректных строк: ${res.valid_rows.length}, с ошибками: ${res.error_rows.length}`,
        variant: res.error_rows.length > 0 ? "info" : "success",
      });
    } catch {
      setImportPreview(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDropImport = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handlePreviewFile(file);
    }
  };

  const handleImportInputChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) {
      void handlePreviewFile(file);
    }
  };

  const handleCommitImport = async () => {
    if (!importPreview || importPreview.valid_rows.length === 0) {
      return;
    }
    setCommittingImport(true);
    try {
      const res = await commitReadingsImport(
        importPreview.valid_rows.map((row) => ({
          meter_id: row.meter_id,
          period_year: row.period_year,
          period_month: row.period_month,
          reading_date: row.reading_date,
          value_cumulative: row.value_cumulative,
          is_counter_reset: row.is_counter_reset,
          confirm_anomaly: row.confirm_anomaly,
          validation_note: row.validation_note,
        })),
      );
      showToast({
        title: "Импорт завершён",
        description: `Загружено показаний: ${res.imported_count}, выявлено аномалий: ${res.anomalies_created}`,
        variant: "success",
      });
      setImportPreview(null);
      setPreviewFileName(null);
      if (selectedOfficeId) {
        loadMetersForOffice(selectedOfficeId);
      }
    } catch {
      // Toast показан через apiClient
    } finally {
      setCommittingImport(false);
    }
  };

  const handleExport1c = () => {
    const parsedPeriod = parsePeriodYearMonth(period);
    void downloadReadings1cCsv({
      year: historyPeriodOnly ? parsedPeriod.year : null,
      month: historyPeriodOnly ? parsedPeriod.month : null,
      region_id: user?.region_id ?? null,
    });
  };

  const selectedOffice = React.useMemo(
    () => offices.find((o) => o.id === selectedOfficeId) ?? null,
    [offices, selectedOfficeId],
  );

  return (
    <div className="min-w-0 max-w-full space-y-5 overflow-x-hidden">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Показания счётчиков
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Передача показаний, распознавание по фото ИИ, пакетный импорт и выгрузка в 1С.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab("entry")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "entry"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )}
          >
            Ввод показаний
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("import")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "import"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )}
          >
            Импорт Excel / CSV
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "history"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )}
          >
            Реестр показаний
          </button>
        </div>
      </div>

      {activeTab === "entry" ? (
        <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="min-w-0 lg:col-span-8">
            <CardHeader>
              <CardTitle>Передача показания прибора учёта</CardTitle>
            </CardHeader>
            <CardContent>
              {loadingOffices ? (
                <div className="space-y-3">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-24 w-full" />
                </div>
              ) : offices.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Нет доступных отделений для ввода показаний.
                </p>
              ) : (
                <form onSubmit={handleManualSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="reading-office-select"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Отделение почтовой связи
                      </label>
                      {isSingleOfficeRole && selectedOffice ? (
                        <div
                          id="reading-office-select"
                          className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                        >
                          <span className="truncate font-medium">
                            {formatOfficeName(selectedOffice.name, selectedOffice.postal_code)}
                          </span>
                          <Badge variant="info">Моё ОПС</Badge>
                        </div>
                      ) : (
                        <select
                          id="reading-office-select"
                          value={selectedOfficeId ?? ""}
                          onChange={(e) => {
                            setSelectedOfficeId(
                              e.target.value ? Number(e.target.value) : null,
                            );
                            setTypoWarning(null);
                            setFormError(null);
                          }}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                        >
                          {offices.map((office) => (
                            <option key={office.id} value={office.id}>
                              {formatOfficeName(office.name, office.postal_code)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="reading-meter-select"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Счётчик / ресурс
                      </label>
                      {loadingMeters ? (
                        <Skeleton className="h-9 w-full" />
                      ) : (
                        <select
                          id="reading-meter-select"
                          value={selectedMeterId ?? ""}
                          onChange={(e) =>
                            handleMeterChange(Number(e.target.value))
                          }
                          disabled={meters.length === 0}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                        >
                          {meters.length === 0 ? (
                            <option value="">Нет активных счётчиков</option>
                          ) : (
                            meters.map((meter) => (
                              <option key={meter.id} value={meter.id}>
                                {getLabel(
                                  RESOURCE_LABELS,
                                  meter.resource_type as ResourceType,
                                  meter.resource_type,
                                )}{" "}
                                · №{meter.serial_number} ({meter.unit})
                              </option>
                            ))
                          )}
                        </select>
                      )}
                    </div>
                  </div>

                  {selectedMeter ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                            Предыдущее показание
                          </p>
                          <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                            {selectedMeter.last_reading_value !== null
                              ? formatUnitValue(
                                  selectedMeter.last_reading_value,
                                  selectedMeter.unit,
                                  3,
                                )
                              : "Первичная сдача"}
                          </p>
                          {selectedMeter.last_reading_date ? (
                            <p className="text-xs text-slate-500">
                              от {formatDate(selectedMeter.last_reading_date)}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex flex-col items-start gap-1 sm:items-end">
                          {selectedMeter.verification_status === "overdue" ? (
                            <Badge variant="danger">
                              Поверка просрочена ({formatDate(selectedMeter.next_verification_date)})
                            </Badge>
                          ) : selectedMeter.verification_status === "due_soon" ? (
                            <Badge variant="warning">
                              Поверка через {selectedMeter.days_to_verification} дн.
                            </Badge>
                          ) : (
                            <Badge variant="success">
                              Поверка до {formatDate(selectedMeter.next_verification_date)}
                            </Badge>
                          )}
                          <span className="text-xs text-slate-500">
                            Серийный № {selectedMeter.serial_number}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="reading-period-month"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Месяц
                      </label>
                      <select
                        id="reading-period-month"
                        value={periodMonth}
                        onChange={(e) => setPeriodMonth(Number(e.target.value))}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      >
                        {MONTHS_OPTIONS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="reading-period-year"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Год
                      </label>
                      <Input
                        id="reading-period-year"
                        type="number"
                        min={2020}
                        max={2100}
                        value={periodYear}
                        onChange={(e) =>
                          setPeriodYear(Number(e.target.value) || 2026)
                        }
                        className="tabular-nums"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="reading-date-input"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Дата снятия
                      </label>
                      <Input
                        id="reading-date-input"
                        type="date"
                        value={readingDate}
                        onChange={(e) => setReadingDate(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="reading-value-input"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Текущее показание{" "}
                        {selectedMeter ? `(${selectedMeter.unit})` : ""}
                      </label>

                      <div>
                        <input
                          ref={ocrInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={handleOcrFileSelect}
                        />
                        <Button
                          type="button"
                          variant="ai"
                          size="sm"
                          disabled={ocrLoading || !selectedMeter}
                          onClick={() => ocrInputRef.current?.click()}
                        >
                          <Camera className="h-4 w-4" strokeWidth={1.75} />
                          {ocrLoading
                            ? "Распознавание..."
                            : "Загрузить фото счётчика (ИИ)"}
                        </Button>
                      </div>
                    </div>

                    <Input
                      id="reading-value-input"
                      type="text"
                      inputMode="decimal"
                      placeholder={
                        selectedMeter?.last_reading_value !== null &&
                        selectedMeter?.last_reading_value !== undefined
                          ? `Например, ${formatNum(selectedMeter.last_reading_value + 150, 1)}`
                          : "Введите показание со шкалы прибора"
                      }
                      value={valueInput}
                      onChange={(e) => handleValueChange(e.target.value)}
                      className="h-11 text-base font-semibold tabular-nums"
                    />

                    {ocrResult ? (
                      <div className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                        <div className="flex flex-wrap items-center gap-2">
                          <Sparkles className="h-4 w-4 text-indigo-600" strokeWidth={1.75} />
                          <span>
                            Распознано: <strong>{formatNum(ocrResult.recognized_value, 3)}</strong>
                          </span>
                          <Badge variant="ai">
                            Точность OCR: {Math.round(ocrResult.confidence * 100)}%
                          </Badge>
                          <Badge variant="neutral">
                            {ocrResult.mode === "llm" ? "ИИ-модель" : "Автономный OCR"}
                          </Badge>
                        </div>

                        {ocrResult.meters && ocrResult.meters.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-indigo-200/70 pt-2">
                            <span className="text-[11px] font-medium text-indigo-800">
                              {ocrResult.meters.length > 1
                                ? "На фото несколько счётчиков — выберите нужный:"
                                : "Обнаруженный прибор:"}
                            </span>
                            {ocrResult.meters.map((item, idx) => {
                              const isSelectedVal =
                                valueInput === String(item.recognized_value);
                              return (
                                <button
                                  key={`${item.label}-${idx}`}
                                  type="button"
                                  onClick={() => {
                                    setValueInput(String(item.recognized_value));
                                    setOcrResult((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            recognized_value: item.recognized_value,
                                            confidence: item.confidence,
                                            raw_text: item.raw_text,
                                          }
                                        : prev,
                                    );
                                  }}
                                  className={cn(
                                    "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                                    isSelectedVal
                                      ? "border-indigo-700 bg-indigo-700 text-white"
                                      : "border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-100",
                                  )}
                                >
                                  {item.label}:{" "}
                                  <strong className="tabular-nums">
                                    {formatNum(item.recognized_value, 3)}
                                  </strong>
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    <label className="flex cursor-pointer items-center gap-2 pt-1 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={isCounterReset}
                        onChange={(e) => {
                          setIsCounterReset(e.target.checked);
                          setTypoWarning(null);
                          setFormError(null);
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span>Счётчик сброшен / установлен новый прибор</span>
                    </label>
                  </div>

                  {/* Живой предрасчёт дельты и суммы в ₽ */}
                  {selectedMeter && previewCalc.parsedValue !== null ? (
                    <div
                      data-testid="live-reading-preview"
                      className={cn(
                        "rounded-xl border p-3.5",
                        previewCalc.isNegativeWithoutReset
                          ? "border-red-200 bg-red-50 text-red-900"
                          : "border-blue-200 bg-blue-50/70 text-slate-900",
                      )}
                    >
                      {previewCalc.isNegativeWithoutReset ? (
                        <p className="text-sm font-medium text-red-700">
                          Показание меньше предыдущего (дельта{" "}
                          <span className="tabular-nums">
                            {formatNum(previewCalc.delta, 2)} {selectedMeter.unit}
                          </span>
                          ). Исправьте значение или отметьте замену счётчика.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <p className="text-xs text-slate-500">
                              Расчётный расход за период
                            </p>
                            <p className="text-lg font-bold tabular-nums text-slate-900">
                              +{formatNum(previewCalc.delta, 2)} {selectedMeter.unit}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">
                              Предварительная сумма по тарифу
                            </p>
                            <p className="text-lg font-bold tabular-nums text-blue-800">
                              ≈ {formatRub(previewCalc.estimatedCostRub)}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : null}

                  {/* Янтарная карточка перехвата HTTP 409 POSSIBLE_TYPO */}
                  {typoWarning ? (
                    <div
                      data-testid="possible-typo-card"
                      role="alert"
                      className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
                    >
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle
                          className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
                          strokeWidth={1.75}
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-semibold">
                            Возможна опечатка: расход значительно превышает среднее
                          </p>
                          <p className="text-sm text-amber-900">
                            {typoWarning.message}
                          </p>
                          {typoWarning.calculated_consumption !== null &&
                          typoWarning.avg_6m !== null ? (
                            <p className="text-xs tabular-nums text-amber-800">
                              Заявленный расход:{" "}
                              <strong>
                                {formatNum(typoWarning.calculated_consumption, 2)}
                              </strong>{" "}
                              · Среднее за 6 мес:{" "}
                              <strong>{formatNum(typoWarning.avg_6m, 2)}</strong>
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <label className="flex cursor-pointer items-start gap-2 text-sm font-medium text-amber-950">
                        <input
                          type="checkbox"
                          checked={confirmTypoChecked}
                          onChange={(e) => setConfirmTypoChecked(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                        />
                        <span>
                          Подтверждаю, что показание списано со счётчика верно (без опечатки)
                        </span>
                      </label>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="typo-validation-note"
                          className="block text-xs font-medium text-amber-900"
                        >
                          Причина повышенного расхода (обязательно)
                        </label>
                        <Input
                          id="typo-validation-note"
                          type="text"
                          placeholder="Например: включены тепловые завесы из-за морозов"
                          value={validationNote}
                          onChange={(e) => setValidationNote(e.target.value)}
                          className="border-amber-300 bg-white"
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          disabled={
                            submitting ||
                            !confirmTypoChecked ||
                            validationNote.trim().length === 0
                          }
                          onClick={() => void sendReadingRequest(true)}
                          className="bg-amber-600 text-white hover:bg-amber-700"
                        >
                          <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                          Отправить с подтверждением
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setTypoWarning(null);
                            setConfirmTypoChecked(false);
                          }}
                        >
                          Исправить число
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {formError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                    >
                      {formError}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Button
                      type="submit"
                      size="lg"
                      disabled={submitting || !selectedMeter}
                      className="w-full sm:w-auto"
                    >
                      <Send className="h-4 w-4" strokeWidth={1.75} />
                      {submitting ? "Отправка..." : "Передать показание"}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>

          <div className="min-w-0 space-y-4 lg:col-span-4">
            <Card>
              <CardHeader>
                <CardTitle>Памятка при передаче</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm text-slate-600">
                <p>
                  1. Проверьте единицы измерения выбранного счётчика (кВт·ч, Гкал, м³).
                </p>
                <p>
                  2. При загрузке фотографии счётчика сервис подставит распознанное
                  значение автоматически.
                </p>
                <p>
                  3. Если расход превышает среднее за 6 месяцев более чем в 3 раза,
                  система попросит подтверждение и комментарий.
                </p>
              </CardContent>
            </Card>

            {lastSubmitted ? (
              <Card className="border-emerald-200 bg-emerald-50/70">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-emerald-900">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" strokeWidth={1.75} />
                    Последняя отправка принята
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-emerald-900">
                  <p className="tabular-nums">
                    Показание:{" "}
                    <strong>
                      {formatNum(lastSubmitted.reading.value_cumulative, 3)}{" "}
                      {lastSubmitted.reading.unit ?? ""}
                    </strong>
                  </p>
                  <p className="tabular-nums">
                    Расход:{" "}
                    <strong>
                      {formatNum(lastSubmitted.reading.consumption, 2)}{" "}
                      {lastSubmitted.reading.unit ?? ""}
                    </strong>{" "}
                    · Начисление:{" "}
                    <strong>{formatRub(lastSubmitted.reading.cost_rub)}</strong>
                  </p>
                  {lastSubmitted.recalculated_anomalies.length > 0 ? (
                    <div className="rounded-lg border border-amber-200 bg-white p-2.5 text-xs text-slate-800">
                      <p className="font-semibold text-amber-800">
                        Зафиксированы отклонения по периоду:
                      </p>
                      <ul className="mt-1 list-disc space-y-1 pl-4">
                        {lastSubmitted.recalculated_anomalies.map((anomaly) => (
                          <li key={anomaly.id}>{anomaly.explanation_text}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}

      {activeTab === "import" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Пакетный импорт показаний (Excel / CSV)</CardTitle>
                <p className="mt-1 text-sm text-slate-500">
                  Скачайте шаблон, заполните показания и проверьте строки перед записью в базу.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => void downloadReadingsTemplate()}
              >
                <Download className="h-4 w-4" strokeWidth={1.75} />
                Скачать шаблон (.xlsx)
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDropImport}
                className={cn(
                  "flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors",
                  dragActive
                    ? "border-blue-600 bg-blue-50"
                    : "border-slate-300 bg-slate-50 hover:border-slate-400",
                )}
              >
                <FileSpreadsheet
                  className="h-10 w-10 text-slate-400"
                  strokeWidth={1.75}
                />
                <p className="mt-3 text-sm font-medium text-slate-900">
                  Перетащите файл `.xlsx` или `.csv` сюда
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Максимальный размер файла — 10 МБ
                </p>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".csv,.xlsx"
                  className="hidden"
                  onChange={handleImportInputChange}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={previewLoading}
                  onClick={() => importInputRef.current?.click()}
                  className="mt-4"
                >
                  <Upload className="h-4 w-4" strokeWidth={1.75} />
                  {previewLoading ? "Проверка файла..." : "Выбрать файл с диска"}
                </Button>
                {previewFileName ? (
                  <p className="mt-2 text-xs text-slate-600">
                    Загружен: <span className="font-medium">{previewFileName}</span>
                  </p>
                ) : null}
              </div>

              {importPreview ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="success">
                        Готово к импорту: {importPreview.valid_rows.length}
                      </Badge>
                      <Badge
                        variant={
                          importPreview.error_rows.length > 0
                            ? "danger"
                            : "neutral"
                        }
                      >
                        Строк с ошибками: {importPreview.error_rows.length}
                      </Badge>
                    </div>

                    <Button
                      type="button"
                      disabled={
                        committingImport || importPreview.valid_rows.length === 0
                      }
                      onClick={() => void handleCommitImport()}
                    >
                      <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                      {committingImport
                        ? "Импортирование..."
                        : `Импортировать валидные (${importPreview.valid_rows.length})`}
                    </Button>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5">Стр.</th>
                          <th className="px-3 py-2.5">ОПС</th>
                          <th className="px-3 py-2.5">Ресурс</th>
                          <th className="px-3 py-2.5">Период</th>
                          <th className="px-3 py-2.5 text-right">Показание</th>
                          <th className="px-3 py-2.5 text-right">Расход</th>
                          <th className="px-3 py-2.5">Статус / Ошибка</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {importPreview.valid_rows.map((row) => (
                          <tr
                            key={`valid-${row.row}-${row.meter_id}`}
                            className="bg-emerald-50/40"
                          >
                            <td className="px-3 py-2.5 tabular-nums">{row.row}</td>
                            <td className="px-3 py-2.5 font-medium tabular-nums">
                              №{row.postal_code}
                            </td>
                            <td className="px-3 py-2.5">
                              {getLabel(
                                RESOURCE_LABELS,
                                row.resource_type as ResourceType,
                                row.resource_type,
                              )}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums">
                              {String(row.period_month).padStart(2, "0")}.
                              {row.period_year}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {formatNum(row.value_cumulative, 2)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {formatNum(row.calculated_consumption, 2)}
                            </td>
                            <td className="px-3 py-2.5">
                              {row.warning ? (
                                <Badge variant="warning">{row.warning}</Badge>
                              ) : (
                                <Badge variant="success">Валидно</Badge>
                              )}
                            </td>
                          </tr>
                        ))}

                        {importPreview.error_rows.map((errRow) => (
                          <tr
                            key={`error-${errRow.row}`}
                            className="bg-red-50/60 text-red-900"
                          >
                            <td className="px-3 py-2.5 tabular-nums">
                              {errRow.row}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums">
                              {errRow.raw.postal_code || "—"}
                            </td>
                            <td className="px-3 py-2.5">
                              {errRow.raw.resource_type
                                ? getLabel(
                                    RESOURCE_LABELS,
                                    errRow.raw.resource_type as ResourceType,
                                    errRow.raw.resource_type,
                                  )
                                : "—"}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums">
                              {errRow.raw.period_month && errRow.raw.period_year
                                ? `${errRow.raw.period_month}.${errRow.raw.period_year}`
                                : "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {errRow.raw.value_cumulative || "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right">—</td>
                            <td className="px-3 py-2.5">
                              <span className="text-xs font-medium text-red-700">
                                {errRow.errors.join("; ")}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeTab === "history" ? (
        <div className="space-y-4">
          <Card>
            <CardContent className="pt-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-3">
                  {!isSingleOfficeRole ? (
                    <select
                      aria-label="Фильтр по отделению"
                      value={historyOfficeId ?? ""}
                      onChange={(e) =>
                        setHistoryOfficeId(
                          e.target.value ? Number(e.target.value) : null,
                        )
                      }
                      className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                    >
                      <option value="">Все отделения</option>
                      {offices.map((office) => (
                        <option key={office.id} value={office.id}>
                          {formatOfficeName(office.name, office.postal_code)}
                        </option>
                      ))}
                    </select>
                  ) : null}

                  <select
                    aria-label="Фильтр по ресурсу"
                    value={historyResource}
                    onChange={(e) => setHistoryResource(e.target.value)}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                  >
                    <option value="">Все ресурсы</option>
                    {(Object.keys(RESOURCE_LABELS) as ResourceType[]).map((key) => (
                      <option key={key} value={key}>
                        {RESOURCE_LABELS[key]}
                      </option>
                    ))}
                  </select>

                  <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={historyPeriodOnly}
                      onChange={(e) => setHistoryPeriodOnly(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>Только {formatPeriod(period)}</span>
                  </label>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs tabular-nums text-slate-500">
                    Всего записей: {formatNum(historyTotal, 0)}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleExport1c}
                  >
                    <Download className="h-4 w-4" strokeWidth={1.75} />
                    Выгрузить для 1С (CSV)
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {historyLoading ? (
            <Card className="p-5">
              <div className="space-y-2.5">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            </Card>
          ) : historyItems.length === 0 ? (
            <Card className="p-8 text-center">
              <p className="text-sm font-medium text-slate-900">
                Показания по выбранным фильтрам не найдены
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Попробуйте сбросить фильтры или передать первое показание.
              </p>
            </Card>
          ) : (
            <>
              {/* Мобильные карточки (< md) */}
              <div className="space-y-3 md:hidden">
                {historyItems.map((item) => (
                  <Card key={`mob-${item.id}`} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {formatOfficeName(
                            item.post_office_name,
                            item.postal_code,
                            `ОПС #${item.post_office_id}`,
                          )}
                        </p>
                        <p className="text-xs text-slate-500">
                          {getLabel(
                            RESOURCE_LABELS,
                            item.resource_type as ResourceType,
                            item.resource_type ?? "Ресурс",
                          )}{" "}
                          · {String(item.period_month).padStart(2, "0")}.
                          {item.period_year}
                        </p>
                      </div>
                      <Badge
                        variant={
                          item.validation_status === "confirmed_anomaly"
                            ? "warning"
                            : "success"
                        }
                      >
                        {formatRub(item.cost_rub)}
                      </Badge>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5 text-xs">
                      <div>
                        <span className="text-slate-500">Показание:</span>
                        <p className="font-semibold tabular-nums text-slate-900">
                          {formatNum(item.value_cumulative, 2)}{" "}
                          {item.unit ??
                            getLabel(
                              RESOURCE_UNITS,
                              item.resource_type as ResourceType,
                              "",
                            )}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Расход:</span>
                        <p className="font-semibold tabular-nums text-slate-900">
                          +{formatNum(item.consumption, 2)}
                        </p>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>

              {/* Десктопная таблица (<= 7 колонок) */}
              <div className="hidden w-full overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                    <tr>
                      <th className="whitespace-nowrap px-4 py-3">Период</th>
                      <th className="px-4 py-3">ОПС</th>
                      <th className="whitespace-nowrap px-4 py-3">Ресурс</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Показание</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Расход</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Сумма, ₽</th>
                      <th className="whitespace-nowrap px-4 py-3">Источник</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {historyItems.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700">
                          {String(item.period_month).padStart(2, "0")}.
                          {item.period_year}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {formatOfficeName(
                            item.post_office_name,
                            item.postal_code,
                            `ОПС #${item.post_office_id}`,
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                          {getLabel(
                            RESOURCE_LABELS,
                            item.resource_type as ResourceType,
                            item.resource_type ?? "—",
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                          {formatNum(item.value_cumulative, 2)}{" "}
                          <span className="text-xs text-slate-500">
                            {item.unit ?? ""}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                          {formatNum(item.consumption, 2)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                          {formatRub(item.cost_rub)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="flex flex-nowrap items-center gap-1.5">
                            <Badge variant="neutral" className="whitespace-nowrap">
                              {getLabel(
                                SOURCE_LABELS,
                                item.source,
                                item.source,
                              )}
                            </Badge>
                            {item.validation_status === "confirmed_anomaly" ? (
                              <Badge variant="warning" className="whitespace-nowrap">
                                Подтверждено
                              </Badge>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

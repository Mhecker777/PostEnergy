import * as React from "react";
import type * as echarts from "echarts";
import {
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Download,
  Loader2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";

import {
  downloadRecommendationsXlsx,
  fetchAnomaliesList,
  fetchCompareOffices,
  fetchRecommendationsList,
  fetchRegionsAndOffices,
  simulateWhatIf,
  updateAnomalyStatus,
  updateRecommendationStatus,
  type CompareOfficeRow,
  type WhatIfMeasures,
  type WhatIfResponse,
} from "@/api/analyticsReports";
import { EChartBox } from "@/components/charts/EChartBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GlossaryTooltip } from "@/components/ui/GlossaryTooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import { useAuth } from "@/context/AuthContext";
import { formatNum, formatOfficeName, formatRub } from "@/lib/format";
import {
  ANOMALY_STATUS_LABELS,
  ANOMALY_TYPE_LABELS,
  EFFICIENCY_CLASS_BADGE_CLASSES,
  OFFICE_TYPE_LABELS,
  RECOMMENDATION_STATUS_LABELS,
  RESOURCE_LABELS,
  SEVERITY_LABELS,
  getLabel,
  type AnomalyStatus,
  type AnomalyType,
  type EfficiencyClass,
  type OfficeTypeCode,
  type RecommendationStatus,
  type ResourceType,
  type SeverityLevel,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type {
  AnomalyOut,
  OfficeListItem,
  RecommendationOut,
  RegionSummary,
} from "@/types/domain";

type AnalyticsTab = "compare" | "measures" | "what-if";
type CompareSortKey =
  | "electricity_per_m2"
  | "heat_per_m2_gsop"
  | "cost_per_m2"
  | "cost_per_visitor"
  | "yoy_delta_pct";

const OFFICE_TYPES: readonly OfficeTypeCode[] = [
  "flagship",
  "urban",
  "suburban",
  "rural",
];

const WHAT_IF_SLIDER_DEFS: readonly {
  key: keyof WhatIfMeasures;
  title: string;
  description: string;
}[] = [
  {
    key: "led_upgrade",
    title: "Замена освещения на LED",
    description: "Снижение расхода электроэнергии до 28% за счёт светодиодных светильников",
  },
  {
    key: "night_heating",
    title: "Ночное снижение отопления и балансировка ИТП",
    description: "Снижение перетопов в нерабочие часы и коррекция графика ГСОП",
  },
  {
    key: "fix_leaks",
    title: "Устранение протечек и замена арматуры",
    description: "Контроль и ликвидация потерь холодной/горячей воды",
  },
  {
    key: "motion_sensors",
    title: "Датчики присутствия в подсобных зонах",
    description: "Автоматическое отключение света в складах, коридорах и санузлах",
  },
  {
    key: "pc_signage_schedule",
    title: "Автовыключение ПК и вывесок по расписанию",
    description: "Таймеры на ночной режим для оргтехники, терминалов и фасадов",
  },
];

const DEFAULT_MEASURES: WhatIfMeasures = {
  led_upgrade: 50,
  night_heating: 40,
  fix_leaks: 80,
  motion_sensors: 30,
  pc_signage_schedule: 60,
};

function parseYearMonth(period: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) {
    return { year: 2026, month: 11 };
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function AnalyticsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { period, setScreenContext, openWithPrompt } = useAI();
  const { showToast } = useToast();

  const tabFromUrl = searchParams.get("tab");
  const initialTab: AnalyticsTab =
    tabFromUrl === "measures" || tabFromUrl === "what-if"
      ? tabFromUrl
      : "compare";

  const [activeTab, setActiveTab] = React.useState<AnalyticsTab>(initialTab);
  const [regions, setRegions] = React.useState<RegionSummary[]>([]);
  const [offices, setOffices] = React.useState<OfficeListItem[]>([]);

  // Compare state
  const [compareRegionId, setCompareRegionId] = React.useState<number | null>(
    null,
  );
  const [compareType, setCompareType] = React.useState<string>("");
  const [compareRows, setCompareRows] = React.useState<CompareOfficeRow[]>([]);
  const [compareLoading, setCompareLoading] = React.useState<boolean>(true);
  const [sortKey, setSortKey] = React.useState<CompareSortKey>("cost_per_m2");
  const [sortDesc, setSortDesc] = React.useState<boolean>(true);

  // Measures & Anomalies state
  const [measuresOfficeId, setMeasuresOfficeId] = React.useState<number | null>(
    null,
  );
  const [recStatusFilter, setRecStatusFilter] = React.useState<string>("");
  const [anomStatusFilter, setAnomStatusFilter] = React.useState<string>("");
  const [recommendations, setRecommendations] = React.useState<
    RecommendationOut[]
  >([]);
  const [anomalies, setAnomalies] = React.useState<AnomalyOut[]>([]);
  const [measuresLoading, setMeasuresLoading] = React.useState<boolean>(false);

  // What-If Simulator state
  const [scope, setScope] = React.useState<"network" | "region" | "office">(
    user?.role === "regional" ? "region" : "network",
  );
  const [simRegionId, setSimRegionId] = React.useState<number | null>(
    user?.region_id ?? null,
  );
  const [simOfficeId, setSimOfficeId] = React.useState<number | null>(null);
  const [measures, setMeasures] =
    React.useState<WhatIfMeasures>(DEFAULT_MEASURES);
  const [simResult, setSimResult] = React.useState<WhatIfResponse | null>(null);
  const [simLoading, setSimLoading] = React.useState<boolean>(false);
  const simRequestSeqRef = React.useRef<number>(0);

  // Load regions & offices once
  React.useEffect(() => {
    fetchRegionsAndOffices()
      .then(({ regions: regs, offices: offs }) => {
        setRegions(regs);
        setOffices(offs);
        if (regs.length > 0) {
          setSimRegionId((prev) => prev ?? regs[0].id);
        }
        if (offs.length > 0) {
          setSimOfficeId((prev) => prev ?? offs[0].id);
        }
      })
      .catch(() => {
        // Ошибка показана в Toast
      });
  }, []);

  // Load Compare data
  React.useEffect(() => {
    if (activeTab !== "compare") {
      return;
    }
    const { year, month } = parseYearMonth(period);
    setCompareLoading(true);
    fetchCompareOffices({
      region_id: compareRegionId,
      office_type_code: compareType || undefined,
      year,
      month,
    })
      .then(setCompareRows)
      .catch(() => {})
      .finally(() => setCompareLoading(false));
  }, [activeTab, compareRegionId, compareType, period]);

  // Load Recommendations & Anomalies
  const loadMeasuresData = React.useCallback(() => {
    setMeasuresLoading(true);
    Promise.all([
      fetchRecommendationsList({
        post_office_id: measuresOfficeId,
        status: recStatusFilter || undefined,
      }),
      fetchAnomaliesList({
        post_office_id: measuresOfficeId,
        status: anomStatusFilter || undefined,
      }),
    ])
      .then(([recsRes, anomsRes]) => {
        setRecommendations(recsRes);
        setAnomalies(anomsRes);
      })
      .catch(() => {})
      .finally(() => setMeasuresLoading(false));
  }, [anomStatusFilter, measuresOfficeId, recStatusFilter]);

  React.useEffect(() => {
    if (activeTab === "measures") {
      loadMeasuresData();
    }
  }, [activeTab, loadMeasuresData]);

  // Debounced What-If simulation request
  React.useEffect(() => {
    if (activeTab !== "what-if") {
      return;
    }
    if (scope === "office" && !simOfficeId) {
      return;
    }
    if (scope === "region" && !simRegionId) {
      return;
    }

    const requestSeq = ++simRequestSeqRef.current;
    setSimLoading(true);

    const timer = window.setTimeout(() => {
      simulateWhatIf({
        scope,
        region_id: scope === "region" ? simRegionId : null,
        post_office_id: scope === "office" ? simOfficeId : null,
        measures,
      })
        .then((res) => {
          if (requestSeq === simRequestSeqRef.current) {
            setSimResult(res);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (requestSeq === simRequestSeqRef.current) {
            setSimLoading(false);
          }
        });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [activeTab, measures, scope, simOfficeId, simRegionId]);

  // Sync AI context
  React.useEffect(() => {
    setScreenContext({
      page: "analytics",
      office_id:
        activeTab === "what-if" && scope === "office"
          ? simOfficeId
          : measuresOfficeId,
      region_id:
        activeTab === "what-if" && scope === "region"
          ? simRegionId
          : compareRegionId ?? user?.region_id ?? null,
      period,
      filters: {
        tab: activeTab,
        sortKey,
        scope: activeTab === "what-if" ? scope : undefined,
      },
    });
  }, [
    activeTab,
    compareRegionId,
    measuresOfficeId,
    period,
    scope,
    setScreenContext,
    simOfficeId,
    simRegionId,
    sortKey,
    user?.region_id,
  ]);

  const switchTab = (tab: AnalyticsTab) => {
    setActiveTab(tab);
    setSearchParams(tab === "compare" ? {} : { tab }, { replace: true });
  };

  const sortedCompareRows = React.useMemo(() => {
    const copy = [...compareRows];
    copy.sort((a, b) => {
      const diff = a[sortKey] - b[sortKey];
      return sortDesc ? -diff : diff;
    });
    return copy;
  }, [compareRows, sortDesc, sortKey]);

  const handleSortClick = (key: CompareSortKey) => {
    if (sortKey === key) {
      setSortDesc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const compareChartOption = React.useMemo<echarts.EChartsOption>(() => {
    const topRows = sortedCompareRows.slice(0, 12).reverse();
    const metricLabels: Record<CompareSortKey, string> = {
      electricity_per_m2: "кВт·ч / м²",
      heat_per_m2_gsop: "Гкал / (м²·ГСОП)",
      cost_per_m2: "Затраты, ₽ / м²",
      cost_per_visitor: "Затраты, ₽ / посетителя",
      yoy_delta_pct: "Динамика YoY, %",
    };

    return {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
      },
      grid: { left: 16, right: 28, top: 20, bottom: 20, containLabel: true },
      xAxis: {
        type: "value",
        name: metricLabels[sortKey],
        axisLabel: { color: "#64748B", fontSize: 11 },
        splitLine: { lineStyle: { color: "#E2E8F0", type: "dashed" } },
      },
      yAxis: {
        type: "category",
        data: topRows.map((r) => formatOfficeName(r.name, r.postal_code)),
        axisLabel: { color: "#0F172A", fontSize: 11, width: 170, overflow: "truncate" },
      },
      series: [
        {
          name: metricLabels[sortKey],
          type: "bar",
          data: topRows.map((r) => ({
            value: Number(r[sortKey].toFixed(2)),
            itemStyle: {
              color:
                r.efficiency_class === "D" || r.efficiency_class === "E"
                  ? "#DC2626"
                  : r.efficiency_class === "B" || r.efficiency_class === "C"
                    ? "#D97706"
                    : "#059669",
              borderRadius: [0, 4, 4, 0],
            },
          })),
        },
      ],
    };
  }, [sortKey, sortedCompareRows]);

  const whatIfChartOption = React.useMemo<echarts.EChartsOption>(() => {
    const items = simResult?.by_resource ?? [];
    return {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
      },
      legend: {
        top: 0,
        textStyle: { color: "#475569", fontSize: 12 },
      },
      grid: { left: 12, right: 12, top: 36, bottom: 20, containLabel: true },
      xAxis: {
        type: "category",
        data: items.map((item) =>
          getLabel(
            RESOURCE_LABELS,
            item.resource_type as ResourceType,
            item.resource_type,
          ),
        ),
        axisLabel: { color: "#475569", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: "#64748B",
          fontSize: 11,
          formatter: (val: number) => `${Math.round(val / 1000)} тыс.`,
        },
        splitLine: { lineStyle: { color: "#E2E8F0", type: "dashed" } },
      },
      series: [
        {
          name: "Базовый год (До)",
          type: "bar",
          data: items.map((item) => Math.round(item.baseline_year_rub)),
          itemStyle: { color: "#94A3B8", borderRadius: [4, 4, 0, 0] },
        },
        {
          name: "Прогноз (После)",
          type: "bar",
          data: items.map((item) => Math.round(item.projected_year_rub)),
          itemStyle: { color: "#1D4ED8", borderRadius: [4, 4, 0, 0] },
        },
      ],
    };
  }, [simResult]);

  const handleRecStatusChange = async (
    id: number,
    status: RecommendationStatus,
  ) => {
    try {
      const updated = await updateRecommendationStatus(id, status);
      setRecommendations((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      showToast({
        title: "Статус рекомендации обновлён",
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    }
  };

  const handleAnomalyStatusChange = async (
    id: number,
    status: "acknowledged" | "resolved",
  ) => {
    try {
      const updated = await updateAnomalyStatus(id, status);
      setAnomalies((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      showToast({
        title: "Статус аномалии обновлён",
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Аналитика, рекомендации и «Что если»
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-500">
            <span>
              Сравнение отделений по EnPI (ИСО 50001), реестр мер 261-ФЗ и моделирование экономии.
            </span>
            <GlossaryTooltip term="enpi" />
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => switchTab("compare")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "compare"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            Сравнение отделений
          </button>
          <button
            type="button"
            onClick={() => switchTab("measures")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "measures"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            Рекомендации и аномалии
          </button>
          <button
            type="button"
            onClick={() => switchTab("what-if")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "what-if"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
            Симулятор «Что если»
          </button>
        </div>
      </div>

      {/* Вкладка 1: Сравнение отделений */}
      {activeTab === "compare" ? (
        <div className="space-y-4">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 pt-5">
              <select
                aria-label="Регион сравнения"
                value={compareRegionId ?? ""}
                onChange={(e) =>
                  setCompareRegionId(
                    e.target.value ? Number(e.target.value) : null,
                  )
                }
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Все регионы</option>
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Тип ОПС"
                value={compareType}
                onChange={(e) => setCompareType(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Все типы отделений</option>
                {OFFICE_TYPES.map((code) => (
                  <option key={code} value={code}>
                    {OFFICE_TYPE_LABELS[code]}
                  </option>
                ))}
              </select>

              <span className="ml-auto text-xs text-slate-500">
                Нажмите на заголовок столбца таблицы для сортировки рейтинга и графика
              </span>
            </CardContent>
          </Card>

          {compareLoading ? (
            <Skeleton className="h-80 w-full rounded-xl" />
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Топ-12 отделений по выбранному удельному показателю</CardTitle>
                </CardHeader>
                <CardContent>
                  <EChartBox option={compareChartOption} className="h-[340px]" />
                </CardContent>
              </Card>

              <div className="w-full overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">ОПС</th>
                      <th className="whitespace-nowrap px-4 py-3">
                        <span className="inline-flex items-center gap-1">
                          <span>Класс</span>
                          <GlossaryTooltip term="efficiency_class" />
                        </span>
                      </th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortClick("electricity_per_m2")}
                          className="inline-flex items-center gap-1 hover:text-slate-900"
                        >
                          кВт·ч/м² <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleSortClick("heat_per_m2_gsop")}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            Гкал/(м²·ГСОП) <ArrowDownUp className="h-3 w-3" />
                          </button>
                          <GlossaryTooltip term="gsop" />
                        </span>
                      </th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortClick("cost_per_m2")}
                          className="inline-flex items-center gap-1 hover:text-slate-900"
                        >
                          ₽/м² <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortClick("cost_per_visitor")}
                          className="inline-flex items-center gap-1 hover:text-slate-900"
                        >
                          ₽/посет. <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortClick("yoy_delta_pct")}
                          className="inline-flex items-center gap-1 hover:text-slate-900"
                        >
                          YoY % <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sortedCompareRows.map((row) => {
                      const effClass = row.efficiency_class as EfficiencyClass;
                      return (
                        <tr
                          key={row.post_office_id}
                          onClick={() => navigate(`/offices/${row.post_office_id}`)}
                          className="cursor-pointer hover:bg-slate-50"
                        >
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">
                              {formatOfficeName(row.name, row.postal_code)}
                            </p>
                            <p className="text-xs text-slate-500">
                              {row.region_name} · {formatNum(row.area_m2, 0)} м²
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
                                EFFICIENCY_CLASS_BADGE_CLASSES[effClass] ??
                                  "border border-slate-200 bg-slate-100 text-slate-700",
                              )}
                            >
                              {row.efficiency_class}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatNum(row.electricity_per_m2, 1)}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatNum(row.heat_per_m2_gsop, 4)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums">
                            {formatRub(row.cost_per_m2)}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatRub(row.cost_per_visitor, 2)}
                          </td>
                          <td
                            className={cn(
                              "px-4 py-3 text-right font-semibold tabular-nums",
                              row.yoy_delta_pct > 0
                                ? "text-red-600"
                                : "text-emerald-700",
                            )}
                          >
                            {row.yoy_delta_pct > 0 ? "+" : ""}
                            {formatNum(row.yoy_delta_pct, 1)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* Вкладка 2: Рекомендации и аномалии */}
      {activeTab === "measures" ? (
        <div className="space-y-5">
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Отделение для мер и аномалий"
                  value={measuresOfficeId ?? ""}
                  onChange={(e) =>
                    setMeasuresOfficeId(
                      e.target.value ? Number(e.target.value) : null,
                    )
                  }
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="">Все отделения</option>
                  {offices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {formatOfficeName(o.name, o.postal_code)}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Статус рекомендаций"
                  value={recStatusFilter}
                  onChange={(e) => setRecStatusFilter(e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="">Все статусы мер</option>
                  {(
                    Object.keys(
                      RECOMMENDATION_STATUS_LABELS,
                    ) as RecommendationStatus[]
                  ).map((st) => (
                    <option key={st} value={st}>
                      {RECOMMENDATION_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Статус аномалий"
                  value={anomStatusFilter}
                  onChange={(e) => setAnomStatusFilter(e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="">Все статусы аномалий</option>
                  {(
                    Object.keys(ANOMALY_STATUS_LABELS) as AnomalyStatus[]
                  ).map((st) => (
                    <option key={st} value={st}>
                      {ANOMALY_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={() => void downloadRecommendationsXlsx()}
              >
                <Download className="h-4 w-4" strokeWidth={1.75} />
                Экспорт мер (.xlsx)
              </Button>
            </CardContent>
          </Card>

          {measuresLoading ? (
            <Skeleton className="h-64 w-full rounded-xl" />
          ) : (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              {/* Рекомендации */}
              <Card>
                <CardHeader>
                  <CardTitle>
                    Рекомендации по энергосбережению ({recommendations.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {recommendations.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      Нет рекомендаций по выбранным фильтрам.
                    </p>
                  ) : (
                    recommendations.map((rec) => (
                      <div
                        key={rec.id}
                        className="space-y-2.5 rounded-xl border border-slate-200 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <p className="text-xs font-medium text-slate-500">
                              {formatOfficeName(
                                rec.post_office_name,
                                rec.postal_code,
                                `ОПС #${rec.post_office_id}`,
                              )}
                            </p>
                            <h3 className="text-sm font-semibold text-slate-900">
                              {rec.title}
                            </h3>
                          </div>
                          <Badge variant="info">{rec.norm_ref}</Badge>
                        </div>

                        <p className="text-xs text-slate-600">
                          {rec.explanation_text}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                          <div className="flex flex-wrap gap-3 tabular-nums">
                            <span className="font-semibold text-emerald-700">
                              Экономия: {formatRub(rec.saving_rub_year)} / год
                            </span>
                            <span className="text-slate-600">
                              CAPEX: {formatRub(rec.capex_rub)}
                            </span>
                            {rec.payback_months !== null ? (
                              <span className="text-slate-600">
                                Окупаемость: {formatNum(rec.payback_months, 1)} мес.
                              </span>
                            ) : null}
                          </div>

                          <select
                            aria-label={`Статус меры ${rec.title}`}
                            value={rec.status}
                            onChange={(e) =>
                              void handleRecStatusChange(
                                rec.id,
                                e.target.value as RecommendationStatus,
                              )
                            }
                            className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900"
                          >
                            {(
                              Object.keys(
                                RECOMMENDATION_STATUS_LABELS,
                              ) as RecommendationStatus[]
                            ).map((st) => (
                              <option key={st} value={st}>
                                {RECOMMENDATION_STATUS_LABELS[st]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              {/* Аномалии */}
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <CardTitle>
                      Выявленные аномалии сети ({anomalies.length})
                    </CardTitle>
                    <GlossaryTooltip term="risk_1_5" />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {anomalies.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      Нет аномалий по выбранным фильтрам.
                    </p>
                  ) : (
                    anomalies.map((anom) => (
                      <div
                        key={anom.id}
                        className={cn(
                          "space-y-2.5 rounded-xl border p-4",
                          anom.is_safety_alert
                            ? "border-red-200 bg-red-50/40"
                            : "border-slate-200 bg-white",
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {anom.is_safety_alert ? (
                                <ShieldAlert
                                  className="h-4 w-4 text-red-600"
                                  strokeWidth={1.75}
                                />
                              ) : (
                                <AlertTriangle
                                  className="h-4 w-4 text-amber-600"
                                  strokeWidth={1.75}
                                />
                              )}
                              <span className="text-xs font-medium text-slate-600">
                                {formatOfficeName(
                                  anom.post_office_name,
                                  anom.postal_code,
                                  `ОПС #${anom.post_office_id}`,
                                )}
                              </span>
                              <Badge
                                variant={
                                  anom.severity === "critical"
                                    ? "danger"
                                    : "warning"
                                }
                              >
                                {getLabel(
                                  SEVERITY_LABELS,
                                  anom.severity as SeverityLevel,
                                  anom.severity,
                                )}
                              </Badge>
                            </div>
                            <h3 className="text-sm font-semibold text-slate-900">
                              {getLabel(
                                ANOMALY_TYPE_LABELS,
                                anom.anomaly_type as AnomalyType,
                                anom.anomaly_type,
                              )}
                            </h3>
                          </div>

                          <Badge variant="neutral">{anom.norm_ref}</Badge>
                        </div>

                        <p className="text-xs text-slate-700">
                          {anom.explanation_text}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                          <span className="font-semibold tabular-nums text-red-700">
                            Переплата: +{formatRub(anom.overpay_rub_month)} / мес (+
                            {formatNum(anom.deviation_pct, 1)}%)
                          </span>

                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant={
                                anom.status === "resolved"
                                  ? "success"
                                  : anom.status === "acknowledged"
                                    ? "warning"
                                    : "danger"
                              }
                            >
                              {getLabel(
                                ANOMALY_STATUS_LABELS,
                                anom.status as AnomalyStatus,
                                anom.status,
                              )}
                            </Badge>
                            {anom.status === "open" ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  void handleAnomalyStatusChange(
                                    anom.id,
                                    "acknowledged",
                                  )
                                }
                              >
                                В работу
                              </Button>
                            ) : null}
                            {anom.status !== "resolved" ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() =>
                                  void handleAnomalyStatusChange(
                                    anom.id,
                                    "resolved",
                                  )
                                }
                              >
                                Устранить
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      ) : null}

      {/* Вкладка 3: Симулятор «Что если» (DESIGN_SYSTEM: 2 колонки lg:grid-cols-12) */}
      {activeTab === "what-if" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Левая колонка (7/12): область и 5 ползунков */}
          <div className="space-y-4 lg:col-span-7">
            <Card>
              <CardHeader>
                <CardTitle>Область моделирования</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: "network", label: "Вся сеть" },
                      { id: "region", label: "Регион" },
                      { id: "office", label: "Отделение" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setScope(item.id)}
                      className={cn(
                        "rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors",
                        scope === item.id
                          ? "border-blue-700 bg-blue-700 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {scope === "region" ? (
                  <select
                    aria-label="Выберите регион"
                    value={simRegionId ?? ""}
                    onChange={(e) => setSimRegionId(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                  >
                    {regions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                ) : null}

                {scope === "office" ? (
                  <select
                    aria-label="Выберите отделение"
                    value={simOfficeId ?? ""}
                    onChange={(e) => setSimOfficeId(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                  >
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {formatOfficeName(o.name, o.postal_code)}
                      </option>
                    ))}
                  </select>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle>Охват энергосберегающих мероприятий (0–100%)</CardTitle>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setMeasures({
                        led_upgrade: 0,
                        night_heating: 0,
                        fix_leaks: 0,
                        motion_sensors: 0,
                        pc_signage_schedule: 0,
                      })
                    }
                  >
                    Сбросить
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setMeasures({
                        led_upgrade: 100,
                        night_heating: 100,
                        fix_leaks: 100,
                        motion_sensors: 100,
                        pc_signage_schedule: 100,
                      })
                    }
                  >
                    100% охват
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                {WHAT_IF_SLIDER_DEFS.map((slider) => {
                  const pct = measures[slider.key];
                  return (
                    <div key={slider.key} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`slider-${slider.key}`}
                          className="text-sm font-medium text-slate-900"
                        >
                          {slider.title}
                        </label>
                        <Badge variant="info" className="tabular-nums">
                          {pct}%
                        </Badge>
                      </div>
                      <input
                        id={`slider-${slider.key}`}
                        aria-label={slider.title}
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={pct}
                        onChange={(e) =>
                          setMeasures((prev) => ({
                            ...prev,
                            [slider.key]: Number(e.target.value),
                          }))
                        }
                        className="h-2 w-full cursor-pointer accent-blue-700"
                      />
                      <p className="text-xs text-slate-500">
                        {slider.description}
                      </p>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>

          {/* Правая sticky-колонка (5/12): KPI и график До/После */}
          <div className="lg:col-span-5">
            <div className="space-y-4 lg:sticky lg:top-20">
              <Card data-testid="what-if-summary-card">
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                  <div className="flex items-center gap-2">
                    <CardTitle>Прогноз экономического эффекта</CardTitle>
                    {simLoading ? (
                      <span
                        data-testid="what-if-loading-indicator"
                        className="inline-flex items-center gap-1 text-xs font-normal text-slate-500"
                      >
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                        <span>Пересчёт...</span>
                      </span>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ai"
                    onClick={() =>
                      openWithPrompt(
                        "Оцени выбранный сценарий «Что если» и предложи порядок внедрения с быстрой окупаемостью",
                      )
                    }
                  >
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Спросить ИИ
                  </Button>
                </CardHeader>

                <CardContent className="space-y-4">
                  {simLoading && !simResult ? (
                    <div className="space-y-3">
                      <Skeleton className="h-12 w-full" />
                      <Skeleton className="h-24 w-full" />
                    </div>
                  ) : simResult ? (
                    <div
                      data-testid="what-if-results"
                      className={cn(
                        "space-y-4 transition-opacity duration-200",
                        simLoading ? "opacity-50" : "opacity-100",
                      )}
                    >
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                        <p className="text-xs font-medium text-emerald-800">
                          Годовая экономия бюджета
                        </p>
                        <div className="mt-1 flex flex-wrap items-baseline gap-2">
                          <span
                            data-testid="what-if-saving-rub"
                            className="text-2xl font-bold tabular-nums text-emerald-950"
                          >
                            {formatRub(simResult.saving_year_rub)} / год
                          </span>
                          <Badge
                            variant="success"
                            data-testid="what-if-saving-pct"
                            className="tabular-nums"
                          >
                            −{formatNum(simResult.saving_pct, 1)}%
                          </Badge>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">CAPEX</p>
                          <p
                            data-testid="what-if-capex"
                            className="mt-0.5 text-lg font-bold tabular-nums text-slate-900"
                          >
                            {formatRub(simResult.capex_rub)}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">Окупаемость</p>
                          <p
                            data-testid="what-if-payback"
                            className="mt-0.5 text-lg font-bold tabular-nums text-slate-900"
                          >
                            {simResult.payback_months !== null
                              ? `${formatNum(simResult.payback_months, 1)} мес.`
                              : "—"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                        <span className="text-xs font-medium text-slate-600">
                          Норма 261-ФЗ (−3% в год):
                        </span>
                        {simResult.fz261_achieved ? (
                          <Badge variant="success">
                            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Цель 261-ФЗ достигнута
                          </Badge>
                        ) : (
                          <Badge variant="warning">
                            Цель −3% не достигнута
                          </Badge>
                        )}
                      </div>

                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Сравнение «До / После» по ресурсам
                        </p>
                        <EChartBox option={whatIfChartOption} className="h-60" />
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

import * as React from "react";
import type * as echarts from "echarts";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  TrendingDown,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import { fetchNetworkAnalytics } from "@/api/analytics";
import { fetchRegions } from "@/api/offices";
import { EChartBox } from "@/components/charts/EChartBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GlossaryTooltip } from "@/components/ui/GlossaryTooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { useAI } from "@/context/AIContext";
import { formatNum, formatOfficeName, formatPeriod, formatRub } from "@/lib/format";
import {
  EFFICIENCY_CLASS_BADGE_CLASSES,
  RESOURCE_COLORS,
  RESOURCE_LABELS,
  getLabel,
  type EfficiencyClass,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { NetworkAnalyticsResponse, RegionSummary } from "@/types/domain";

function parseYearMonth(period: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) {
    return { year: 2026, month: 11 };
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function DashboardPage() {
  const navigate = useNavigate();
  const { period, setScreenContext, openWithPrompt } = useAI();

  const [regionId, setRegionId] = React.useState<number | null>(null);
  const [normalizeGsop, setNormalizeGsop] = React.useState<boolean>(false);
  const [regions, setRegions] = React.useState<RegionSummary[]>([]);
  const [data, setData] = React.useState<NetworkAnalyticsResponse | null>(null);
  const [loading, setLoading] = React.useState<boolean>(true);

  React.useEffect(() => {
    fetchRegions()
      .then((res) => setRegions(res))
      .catch(() => {
        // Ошибка показана в Toast
      });
  }, []);

  React.useEffect(() => {
    const { year, month } = parseYearMonth(period);
    let active = true;
    setLoading(true);
    fetchNetworkAnalytics({
      year,
      month,
      region_id: regionId,
      normalize_gsop: normalizeGsop,
    })
      .then((res) => {
        if (active) {
          setData(res);
        }
      })
      .catch(() => {
        // Ошибка показана в Toast
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [period, regionId, normalizeGsop]);

  React.useEffect(() => {
    setScreenContext({
      page: "dashboard",
      region_id: regionId,
      period,
      filters: { normalize_gsop: normalizeGsop },
    });
  }, [period, regionId, normalizeGsop, setScreenContext]);

  const seriesOption = React.useMemo<echarts.EChartsOption>(() => {
    const points = data?.monthly_series ?? [];
    return {
      tooltip: {
        trigger: "axis",
      },
      legend: {
        bottom: 0,
        textStyle: { color: "#475569", fontSize: 12 },
      },
      grid: {
        top: 16,
        left: 56,
        right: 16,
        bottom: 42,
      },
      xAxis: {
        type: "category",
        data: points.map((p) => p.period),
        axisLabel: { color: "#64748B", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: "#64748B",
          fontSize: 11,
          formatter: (val: number) => `${Math.round(val / 1000)} тыс.`,
        },
        splitLine: { lineStyle: { color: "#E2E8F0" } },
      },
      series: [
        {
          name: RESOURCE_LABELS.electricity,
          type: "line",
          smooth: true,
          color: RESOURCE_COLORS.electricity,
          data: points.map((p) => p.electricity_cost_rub),
        },
        {
          name: RESOURCE_LABELS.heat,
          type: "line",
          smooth: true,
          color: RESOURCE_COLORS.heat,
          data: points.map((p) => p.heat_cost_rub),
        },
        {
          name: RESOURCE_LABELS.water,
          type: "line",
          smooth: true,
          color: RESOURCE_COLORS.water,
          data: points.map((p) => p.water_cost_rub),
        },
        {
          name: RESOURCE_LABELS.gas,
          type: "line",
          smooth: true,
          color: RESOURCE_COLORS.gas,
          data: points.map((p) => p.gas_cost_rub),
        },
      ],
    };
  }, [data?.monthly_series]);

  const breakdownOption = React.useMemo<echarts.EChartsOption>(() => {
    const items = data?.resource_breakdown ?? [];
    return {
      tooltip: {
        trigger: "item",
        formatter: "{b}: {c} ₽ ({d}%)",
      },
      legend: {
        bottom: 0,
        textStyle: { color: "#475569", fontSize: 12 },
      },
      series: [
        {
          name: "Бюджет по ресурсам",
          type: "pie",
          radius: ["48%", "74%"],
          center: ["50%", "44%"],
          label: { show: false },
          data: items.map((item) => ({
            name: getLabel(RESOURCE_LABELS, item.resource_type, item.resource_type),
            value: item.cost_rub,
            itemStyle: {
              color:
                RESOURCE_COLORS[item.resource_type as keyof typeof RESOURCE_COLORS] ??
                "#64748B",
            },
          })),
        },
      ],
    };
  }, [data?.resource_breakdown]);

  const kpis = data?.kpis;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            Сводный дашборд сети ОПС
          </h2>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
            <span>Отчётный период: {formatPeriod(period)} · контроль 261-ФЗ и ИСО 50001 (EnPI)</span>
            <GlossaryTooltip term="enpi" />
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Фильтр по региону"
            value={regionId === null ? "" : String(regionId)}
            onChange={(e) =>
              setRegionId(e.target.value ? Number(e.target.value) : null)
            }
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Вся сеть</option>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>

          <div className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={normalizeGsop}
                onChange={(e) => setNormalizeGsop(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Нормализация по ГСОП</span>
            </label>
            <GlossaryTooltip term="gsop" />
          </div>

          <Button
            type="button"
            variant="ai"
            onClick={() =>
              openWithPrompt(
                "Сделай краткий управленческий вывод по сети за текущий период и назови приоритетные ОПС.",
              )
            }
          >
            <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            <span>Вывод ИИ</span>
          </Button>
        </div>
      </div>

      {/* 5 KPI cards */}
      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      ) : kpis ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Card className="p-5">
            <p className="text-xs font-medium text-slate-500">Затраты за месяц</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
              {formatRub(kpis.total_cost_rub)}
            </p>
            <div className="mt-2 flex items-center gap-1 text-xs">
              {kpis.yoy_delta_pct <= 0 ? (
                <ArrowDownRight className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
              ) : (
                <ArrowUpRight className="h-3.5 w-3.5 text-red-600" strokeWidth={1.75} />
              )}
              <span
                className={cn(
                  "font-medium tabular-nums",
                  kpis.yoy_delta_pct <= 0 ? "text-emerald-700" : "text-red-700",
                )}
              >
                {kpis.yoy_delta_pct > 0 ? "+" : ""}
                {formatNum(kpis.yoy_delta_pct, 1)}% г/г
              </span>
            </div>
          </Card>

          <Card className="p-5">
            <p className="text-xs font-medium text-slate-500">Удельные затраты</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
              {formatNum(kpis.cost_per_m2, 0)} ₽/м²
            </p>
            <p className="mt-2 text-xs tabular-nums text-slate-500">
              {formatNum(kpis.cost_per_visitor, 1)} ₽ / посетителя
            </p>
          </Card>

          <Card className="p-5">
            <p className="text-xs font-medium text-slate-500">Цель 261-ФЗ (−3% г/г)</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
              {kpis.fz261_actual_pct > 0 ? "+" : ""}
              {formatNum(kpis.fz261_actual_pct, 1)}%
            </p>
            <div className="mt-2">
              <Badge variant={kpis.fz261_on_track ? "success" : "warning"}>
                {kpis.fz261_on_track ? "В целевом треке" : "Нужны меры"}
              </Badge>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-medium text-slate-500">Аномалии и риски</p>
              <GlossaryTooltip term="risk_1_5" />
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
              {kpis.open_anomalies}
            </p>
            <div className="mt-2 flex items-center gap-1.5 text-xs">
              <ShieldAlert className="h-3.5 w-3.5 text-red-600" strokeWidth={1.75} />
              <span className="font-medium tabular-nums text-red-700">
                ИБ / аварийных: {kpis.safety_alerts}
              </span>
            </div>
          </Card>

          <Card className="p-5">
            <p className="text-xs font-medium text-slate-500">Потенциал экономии</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-emerald-700">
              {formatRub(kpis.potential_saving_rub_year)}
            </p>
            <p className="mt-2 flex items-center gap-1 text-xs text-slate-500">
              <TrendingDown className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
              <span>в год по рекомендациям</span>
            </p>
          </Card>
        </div>
      ) : null}

      {/* 2 ECharts */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>
                Динамика расходов по ресурсам (14 месяцев)
              </CardTitle>
              <p className="mt-1 text-xs text-slate-500">
                {normalizeGsop
                  ? "Включена погодная нормализация тепла и газа по ГСОП"
                  : "Фактические начисления по приборам учёта (₽)"}
              </p>
            </div>
          </CardHeader>
          <CardContent>
            {loading && !data ? (
              <Skeleton className="h-72 w-full" />
            ) : (
              <EChartBox option={seriesOption} />
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Структура бюджета по 4 ресурсам</CardTitle>
            <p className="mt-1 text-xs text-slate-500">
              Доля затрат за {formatPeriod(period)}
            </p>
          </CardHeader>
          <CardContent>
            {loading && !data ? (
              <Skeleton className="h-72 w-full" />
            ) : (
              <EChartBox option={breakdownOption} />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Top 5 problem & Top 5 green */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-600" strokeWidth={1.75} />
              <CardTitle>Топ-5 проблемных ОПС</CardTitle>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigate("/offices?status=critical")}
            >
              Все проблемные
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {(data?.top_problem_offices ?? []).map((item) => (
              <button
                key={item.post_office_id}
                type="button"
                onClick={() => navigate(`/offices/${item.post_office_id}`)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-left transition-colors hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {formatOfficeName(item.name, item.postal_code)}
                  </p>
                  <p className="text-xs text-slate-500">
                    Индекс {item.postal_code} · {item.region_name}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold tabular-nums text-red-700">
                    +{formatRub(item.potential_saving_rub_month)}/мес
                  </p>
                  <p className="text-xs tabular-nums text-slate-500">
                    Аномалий: {item.open_anomalies} · {formatNum(item.cost_per_m2, 0)} ₽/м²
                  </p>
                </div>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
              <CardTitle>Топ-5 зелёных ОПС</CardTitle>
              <GlossaryTooltip term="efficiency_class" />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigate("/hr-rating")}
            >
              HR-рейтинг
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {(data?.top_green_offices ?? []).map((item) => (
              <button
                key={item.post_office_id}
                type="button"
                onClick={() => navigate(`/offices/${item.post_office_id}`)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-left transition-colors hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {formatOfficeName(item.name, item.postal_code)}
                    </p>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        EFFICIENCY_CLASS_BADGE_CLASSES[
                          item.efficiency_class as EfficiencyClass
                        ] ?? "border border-slate-200 bg-slate-100 text-slate-700",
                      )}
                    >
                      {item.efficiency_class}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Индекс {item.postal_code} · {item.region_name}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold tabular-nums text-emerald-700">
                    {item.yoy_delta_pct > 0 ? "+" : ""}
                    {formatNum(item.yoy_delta_pct, 1)}% г/г
                  </p>
                  <p className="text-xs tabular-nums text-slate-500">
                    {formatNum(item.cost_per_m2, 0)} ₽/м²
                  </p>
                </div>
              </button>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

import * as React from "react";
import { CloudSun, Plus, RefreshCw, Thermometer, X } from "lucide-react";

import {
  createTariff,
  fetchAdminRegions,
  fetchTariffs,
  fetchWeatherRecords,
  syncOpenMeteoWeather,
  upsertWeatherRecord,
  type TariffOut,
  type WeatherOut,
} from "@/api/admin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import { formatDate, formatNum, formatRub } from "@/lib/format";
import {
  RESOURCE_LABELS,
  RESOURCE_UNITS,
  getLabel,
  type ResourceType,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { RegionSummary } from "@/types/domain";

const RESOURCES: readonly ResourceType[] = ["electricity", "heat", "water", "gas"];

export function AdminTariffsPage() {
  const { period, setScreenContext } = useAI();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = React.useState<"tariffs" | "weather">("tariffs");
  const [regions, setRegions] = React.useState<RegionSummary[]>([]);
  const [regionFilter, setRegionFilter] = React.useState<number | null>(null);
  const [tariffs, setTariffs] = React.useState<TariffOut[]>([]);
  const [weatherRows, setWeatherRows] = React.useState<WeatherOut[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [syncingWeather, setSyncingWeather] = React.useState(false);

  // Create tariff modal
  const [tariffModalOpen, setTariffModalOpen] = React.useState(false);
  const [tariffRegionId, setTariffRegionId] = React.useState<number>(1);
  const [tariffResource, setTariffResource] =
    React.useState<ResourceType>("electricity");
  const [tariffUnit, setTariffUnit] = React.useState<string>("кВт·ч");
  const [tariffRate, setTariffRate] = React.useState<string>("6.8");
  const [tariffFrom, setTariffFrom] = React.useState<string>("2026-11-01");
  const [savingTariff, setSavingTariff] = React.useState(false);

  // Upsert weather modal
  const [weatherModalOpen, setWeatherModalOpen] = React.useState(false);
  const [weatherRegionId, setWeatherRegionId] = React.useState<number>(1);
  const [weatherYear, setWeatherYear] = React.useState<string>("2026");
  const [weatherMonth, setWeatherMonth] = React.useState<string>("11");
  const [weatherTemp, setWeatherTemp] = React.useState<string>("-2.5");
  const [weatherDays, setWeatherDays] = React.useState<string>("30");
  const [savingWeather, setSavingWeather] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [regsRes, tariffsRes, weatherRes] = await Promise.all([
        fetchAdminRegions(),
        fetchTariffs(regionFilter),
        fetchWeatherRecords(regionFilter),
      ]);
      setRegions(regsRes);
      setTariffs(tariffsRes);
      setWeatherRows(weatherRes);
      if (regsRes.length > 0) {
        setTariffRegionId((prev) =>
          regsRes.some((r) => r.id === prev) ? prev : regsRes[0].id,
        );
        setWeatherRegionId((prev) =>
          regsRes.some((r) => r.id === prev) ? prev : regsRes[0].id,
        );
      }
    } catch {
      // Toast показан через apiClient
    } finally {
      setLoading(false);
    }
  }, [regionFilter]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  React.useEffect(() => {
    setScreenContext({
      page: "admin_tariffs",
      region_id: regionFilter,
      period,
      filters: { activeTab },
    });
  }, [activeTab, period, regionFilter, setScreenContext]);

  const handleSyncOpenMeteo = async () => {
    setSyncingWeather(true);
    try {
      const res = await syncOpenMeteoWeather();
      showToast({
        title: "Погода и ГСОП обновлены",
        description: `Регионов синхронизировано: ${res.synced_regions}, fallback: ${res.fallback_regions} (${res.mode === "open_meteo" ? "Open-Meteo" : "резервные данные"})`,
        variant: "success",
      });
      await loadData();
    } catch {
      // Toast показан через apiClient
    } finally {
      setSyncingWeather(false);
    }
  };

  const handleCreateTariff = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingTariff(true);
    try {
      await createTariff({
        region_id: tariffRegionId,
        resource_type: tariffResource,
        unit: tariffUnit.trim() || RESOURCE_UNITS[tariffResource],
        rate_rub: Number(tariffRate),
        effective_from: tariffFrom,
      });
      setTariffModalOpen(false);
      showToast({
        title: "Тариф добавлен",
        variant: "success",
      });
      await loadData();
    } catch {
      // Toast показан через apiClient
    } finally {
      setSavingTariff(false);
    }
  };

  const handleSaveWeather = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingWeather(true);
    try {
      await upsertWeatherRecord({
        region_id: weatherRegionId,
        year: Number(weatherYear),
        month: Number(weatherMonth),
        avg_temp_c: Number(weatherTemp),
        days_in_month: Number(weatherDays),
        source: "manual",
      });
      setWeatherModalOpen(false);
      showToast({
        title: "Погодные данные и ГСОП сохранены",
        variant: "success",
      });
      await loadData();
    } catch {
      // Toast показан через apiClient
    } finally {
      setSavingWeather(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Тарифы и климат (ГСОП)
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Региональные тарифы на энергоресурсы и помесячные данные температуры / ГСОП для нормирования тепла.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={syncingWeather}
            onClick={() => void handleSyncOpenMeteo()}
          >
            <RefreshCw
              className={cn("h-4 w-4", syncingWeather && "animate-spin")}
              strokeWidth={1.75}
            />
            {syncingWeather
              ? "Обновление..."
              : "Обновить текущую погоду (Open-Meteo)"}
          </Button>
          <Button
            type="button"
            onClick={() =>
              activeTab === "tariffs"
                ? setTariffModalOpen(true)
                : setWeatherModalOpen(true)
            }
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            {activeTab === "tariffs" ? "Добавить тариф" : "Добавить запись климата"}
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5">
          <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("tariffs")}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                activeTab === "tariffs"
                  ? "bg-blue-700 text-white"
                  : "text-slate-600 hover:text-slate-900",
              )}
            >
              Региональные тарифы ({tariffs.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("weather")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                activeTab === "weather"
                  ? "bg-blue-700 text-white"
                  : "text-slate-600 hover:text-slate-900",
              )}
            >
              <Thermometer className="h-4 w-4" strokeWidth={1.75} />
              Климат и ГСОП ({weatherRows.length})
            </button>
          </div>

          <select
            aria-label="Фильтр по региону"
            value={regionFilter ?? ""}
            onChange={(e) =>
              setRegionFilter(e.target.value ? Number(e.target.value) : null)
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
        </CardContent>
      </Card>

      {loading ? (
        <Skeleton className="h-72 w-full rounded-xl" />
      ) : activeTab === "tariffs" ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Регион</th>
                <th className="px-4 py-3">Ресурс</th>
                <th className="px-4 py-3">Ед. изм.</th>
                <th className="px-4 py-3 text-right">Ставка, ₽</th>
                <th className="px-4 py-3">Действует с</th>
                <th className="px-4 py-3">Действует по</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {tariffs.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {row.region_name ?? `Регион #${row.region_id}`}
                  </td>
                  <td className="px-4 py-3">
                    {getLabel(
                      RESOURCE_LABELS,
                      row.resource_type as ResourceType,
                      row.resource_type,
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{row.unit}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                    {formatRub(row.rate_rub, 2)}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-slate-700">
                    {formatDate(row.effective_from)}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-slate-500">
                    {row.effective_to ? formatDate(row.effective_to) : "Бессрочно"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Период</th>
                <th className="px-4 py-3">Регион</th>
                <th className="px-4 py-3 text-right">Ср. температура, °C</th>
                <th className="px-4 py-3 text-right">Дней</th>
                <th className="px-4 py-3 text-right">ГСОП (HDD)</th>
                <th className="px-4 py-3">Источник</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {weatherRows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium tabular-nums text-slate-900">
                    {String(row.month).padStart(2, "0")}.{row.year}
                  </td>
                  <td className="px-4 py-3 text-slate-800">
                    {row.region_name ?? `Регион #${row.region_id}`}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-900">
                    {row.avg_temp_c > 0 ? "+" : ""}
                    {formatNum(row.avg_temp_c, 1)} °C
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                    {row.days_in_month}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-blue-800">
                    {formatNum(row.hdd_gsop, 1)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={row.source === "open_meteo" ? "info" : "neutral"}>
                      {row.source === "open_meteo"
                        ? "Open-Meteo"
                        : row.source === "manual"
                          ? "Вручную"
                          : "Базовый ряд"}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Модальное окно добавления тарифа */}
      {tariffModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <Card className="w-full max-w-md">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle>Новый региональный тариф</CardTitle>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setTariffModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateTariff} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-700">
                    Регион
                  </label>
                  <select
                    value={tariffRegionId}
                    onChange={(e) => setTariffRegionId(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  >
                    {regions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">
                      Ресурс
                    </label>
                    <select
                      value={tariffResource}
                      onChange={(e) => {
                        const res = e.target.value as ResourceType;
                        setTariffResource(res);
                        setTariffUnit(RESOURCE_UNITS[res]);
                      }}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                    >
                      {RESOURCES.map((res) => (
                        <option key={res} value={res}>
                          {RESOURCE_LABELS[res]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">
                      Ставка, ₽
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={tariffRate}
                      onChange={(e) => setTariffRate(e.target.value)}
                      className="tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">
                      Ед. изм.
                    </label>
                    <Input
                      type="text"
                      required
                      value={tariffUnit}
                      onChange={(e) => setTariffUnit(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">
                      Действует с
                    </label>
                    <Input
                      type="date"
                      required
                      value={tariffFrom}
                      onChange={(e) => setTariffFrom(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setTariffModalOpen(false)}
                  >
                    Отмена
                  </Button>
                  <Button type="submit" disabled={savingTariff}>
                    {savingTariff ? "Сохранение..." : "Сохранить"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Модальное окно добавления климата */}
      {weatherModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <Card className="w-full max-w-md">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="flex items-center gap-2">
                <CloudSun className="h-5 w-5 text-blue-700" strokeWidth={1.75} />
                Запись климата и расчёт ГСОП
              </CardTitle>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setWeatherModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveWeather} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-700">
                    Регион
                  </label>
                  <select
                    value={weatherRegionId}
                    onChange={(e) => setWeatherRegionId(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  >
                    {regions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">
                      Год
                    </label>
                    <Input
                      type="number"
                      min={2020}
                      max={2100}
                      required
                      value={weatherYear}
                      onChange={(e) => setWeatherYear(e.target.value)}
                      className="tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">
                      Месяц (1–12)
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={12}
                      required
                      value={weatherMonth}
                      onChange={(e) => setWeatherMonth(e.target.value)}
                      className="tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">
                      Средняя t, °C
                    </label>
                    <Input
                      type="number"
                      step="0.1"
                      min={-60}
                      max={60}
                      required
                      value={weatherTemp}
                      onChange={(e) => setWeatherTemp(e.target.value)}
                      className="tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">
                      Дней в месяце
                    </label>
                    <Input
                      type="number"
                      min={28}
                      max={31}
                      required
                      value={weatherDays}
                      onChange={(e) => setWeatherDays(e.target.value)}
                      className="tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setWeatherModalOpen(false)}
                  >
                    Отмена
                  </Button>
                  <Button type="submit" disabled={savingWeather}>
                    {savingWeather ? "Расчёт..." : "Сохранить и пересчитать ГСОП"}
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

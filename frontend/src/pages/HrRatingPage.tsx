import * as React from "react";
import { Award, Clock3, Medal, Trophy } from "lucide-react";
import { useNavigate } from "react-router-dom";

import {
  fetchHrRatingList,
  fetchRegionsAndOffices,
  type HrRatingItem,
  type HrRatingResponse,
} from "@/api/analyticsReports";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAI } from "@/context/AIContext";
import { useAuth } from "@/context/AuthContext";
import { formatNum, formatOfficeName } from "@/lib/format";
import {
  EFFICIENCY_CLASS_BADGE_CLASSES,
  type EfficiencyClass,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { RegionSummary } from "@/types/domain";

const PODIUM_STYLES: Record<number, { border: string; badge: string; label: string }> = {
  1: {
    border: "border-amber-300 bg-amber-50/50",
    badge: "bg-amber-100 text-amber-800 border-amber-300",
    label: "1 место · Лидер сети",
  },
  2: {
    border: "border-slate-300 bg-slate-50/70",
    badge: "bg-slate-200 text-slate-800 border-slate-300",
    label: "2 место",
  },
  3: {
    border: "border-orange-200 bg-orange-50/40",
    badge: "bg-orange-100 text-orange-800 border-orange-200",
    label: "3 место",
  },
};

export function HrRatingPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { period, setScreenContext } = useAI();

  const [regions, setRegions] = React.useState<RegionSummary[]>([]);
  const [regionId, setRegionId] = React.useState<number | null>(
    user?.role === "regional" ? user.region_id : null,
  );
  const [data, setData] = React.useState<HrRatingResponse | null>(null);
  const [loading, setLoading] = React.useState<boolean>(true);

  const canOpenOfficeDetail =
    user?.role === "ops" || user?.role === "regional" || user?.role === "admin";

  React.useEffect(() => {
    fetchRegionsAndOffices()
      .then((res) => setRegions(res.regions))
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    setLoading(true);
    fetchHrRatingList(regionId)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [regionId]);

  React.useEffect(() => {
    setScreenContext({
      page: "hr_rating",
      region_id: regionId ?? user?.region_id ?? null,
      office_id: user?.post_office_id ?? null,
      period,
      filters: {},
    });
  }, [period, regionId, setScreenContext, user?.post_office_id, user?.region_id]);

  const topThree: HrRatingItem[] = React.useMemo(
    () => (data?.ranking ?? []).slice(0, 3),
    [data],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            HR-рейтинг «Зелёных ОПС»
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Мотивация коллективов отделений: Энергоэффективность (50%), SLA работ (30%) и Дисциплина (20%).
          </p>
        </div>

        <select
          aria-label="Фильтр HR-рейтинга по региону"
          value={regionId ?? ""}
          onChange={(e) =>
            setRegionId(e.target.value ? Number(e.target.value) : null)
          }
          className="h-9 shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 sm:min-w-[160px]"
        >
          <option value="">Вся сеть</option>
          {regions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-28 w-full rounded-xl" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="h-44 rounded-xl" />
          </div>
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : data ? (
        <>
          {/* Виджет экономии трудозатрат */}
          <Card className="border-blue-200 bg-blue-50/60">
            <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
                  <Clock3 className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Сэкономлено трудозатрат персонала
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    За счёт OCR по фото счётчиков, пакетного импорта, автопроверки опечаток и выгрузки в 1С.
                  </p>
                </div>
              </div>

              <div className="text-left sm:text-right">
                <p
                  data-testid="saved-staff-hours"
                  className="text-3xl font-bold tabular-nums text-blue-800"
                >
                  {formatNum(data.saved_staff_hours_month, 1)} ч / мес
                </p>
                <p className="text-xs text-slate-500">
                  по анализируемым отделениям
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Пьедестал Топ-3 */}
          {topThree.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {topThree.map((item) => {
                const style = PODIUM_STYLES[item.rank] ?? PODIUM_STYLES[3];
                const effClass = item.efficiency_class as EfficiencyClass;
                return (
                  <Card
                    key={item.post_office_id}
                    className={cn(
                      "transition-colors",
                      style.border,
                      canOpenOfficeDetail && "cursor-pointer hover:border-blue-400",
                    )}
                    onClick={() => {
                      if (canOpenOfficeDetail) {
                        navigate(`/offices/${item.post_office_id}`);
                      }
                    }}
                  >
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                            style.badge,
                          )}
                        >
                          {item.rank === 1 ? (
                            <Trophy className="h-3.5 w-3.5" strokeWidth={1.75} />
                          ) : (
                            <Medal className="h-3.5 w-3.5" strokeWidth={1.75} />
                          )}
                          {style.label}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold",
                            EFFICIENCY_CLASS_BADGE_CLASSES[effClass] ??
                              "border border-slate-200 bg-slate-100 text-slate-700",
                          )}
                        >
                          {item.efficiency_class}
                        </span>
                      </div>
                      <CardTitle className="mt-2 text-base">
                        {formatOfficeName(item.name, item.postal_code)}
                      </CardTitle>
                      <p className="text-xs text-slate-500">{item.region_name}</p>
                    </CardHeader>

                    <CardContent className="space-y-3">
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-bold tabular-nums text-slate-900">
                          {formatNum(item.total_score, 1)}{" "}
                          <span className="text-sm font-normal text-slate-500">
                            / 100
                          </span>
                        </span>
                        <Badge
                          variant={
                            item.yoy_energy_delta_pct <= 0 ? "success" : "danger"
                          }
                          className="tabular-nums"
                        >
                          YoY {item.yoy_energy_delta_pct > 0 ? "+" : ""}
                          {formatNum(item.yoy_energy_delta_pct, 1)}%
                        </Badge>
                      </div>

                      <div className="grid grid-cols-3 gap-2 border-t border-slate-200/70 pt-2.5 text-xs">
                        <div>
                          <span className="text-slate-500">Энергия</span>
                          <p className="font-semibold tabular-nums text-slate-900">
                            {formatNum(item.energy_score, 1)}
                          </p>
                        </div>
                        <div>
                          <span className="text-slate-500">SLA</span>
                          <p className="font-semibold tabular-nums text-slate-900">
                            {formatNum(item.sla_score, 1)}
                          </p>
                        </div>
                        <div>
                          <span className="text-slate-500">Дисципл.</span>
                          <p className="font-semibold tabular-nums text-slate-900">
                            {formatNum(item.discipline_score, 1)}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : null}

          {/* Полная таблица рейтинга (<= 7 колонок) */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Award className="h-5 w-5 text-blue-700" strokeWidth={1.75} />
                Полный рейтинг отделений ({data.ranking.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="w-full overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="border-b border-t border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                    <tr>
                      <th className="whitespace-nowrap px-4 py-3">Место</th>
                      <th className="px-4 py-3">Отделение</th>
                      <th className="whitespace-nowrap px-4 py-3">Класс</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Энергия (50%)</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">SLA (30%)</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Дисциплина (20%)</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Итого баллов</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {data.ranking.map((row) => {
                      const effClass = row.efficiency_class as EfficiencyClass;
                      const isMyOffice = user?.post_office_id === row.post_office_id;
                      return (
                        <tr
                          key={row.post_office_id}
                          onClick={() => {
                            if (canOpenOfficeDetail) {
                              navigate(`/offices/${row.post_office_id}`);
                            }
                          }}
                          className={cn(
                            "hover:bg-slate-50",
                            canOpenOfficeDetail && "cursor-pointer",
                            isMyOffice && "bg-blue-50/50",
                          )}
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-bold tabular-nums text-slate-900">
                            #{row.rank}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">
                              {formatOfficeName(row.name, row.postal_code)}
                              {isMyOffice ? (
                                <Badge variant="info" className="ml-2 whitespace-nowrap">
                                  Моё ОПС
                                </Badge>
                              ) : null}
                            </p>
                            <p className="text-xs text-slate-500">
                              {row.region_name}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span
                              className={cn(
                                "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
                                EFFICIENCY_CLASS_BADGE_CLASSES[effClass] ??
                                  "border border-slate-200 bg-slate-100 text-slate-700",
                              )}
                            >
                              {row.efficiency_class}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                            {formatNum(row.energy_score, 1)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                            {formatNum(row.sla_score, 1)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                            {formatNum(row.discipline_score, 1)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-base font-bold tabular-nums text-blue-800">
                            {formatNum(row.total_score, 1)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

import * as React from "react";
import { Layers, MapPin, RotateCcw } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { fetchMapOffices } from "@/api/map";
import { NetworkMap } from "@/components/map/NetworkMap";
import { Skeleton } from "@/components/ui/skeleton";
import { useAI } from "@/context/AIContext";
import {
  OFFICE_TYPE_LABELS,
  RESOURCE_LABELS,
  type OfficeTypeCode,
  type ResourceType,
} from "@/lib/labels";
import {
  REGION_SHORT_NAMES,
  getRegionTargetView,
  type MapColorMode,
} from "@/lib/mapUtils";
import { cn } from "@/lib/utils";
import type { MapOfficePoint, MapOfficesResponse, RegionOut } from "@/types/map";

const OFFICE_TYPES: readonly OfficeTypeCode[] = [
  "flagship",
  "urban",
  "suburban",
  "rural",
];

const RESOURCE_TYPES: readonly ResourceType[] = [
  "electricity",
  "heat",
  "water",
  "gas",
];

function parseYearMonth(period: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) {
    return { year: 2026, month: 11 };
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function MapPage() {
  const navigate = useNavigate();
  const { period, setScreenContext, openWithPrompt } = useAI();

  const [regionId, setRegionId] = React.useState<number | null>(null);
  const [officeTypeCode, setOfficeTypeCode] = React.useState<string>("");
  const [resourceType, setResourceType] = React.useState<string>("");
  const [onlyProblems, setOnlyProblems] = React.useState<boolean>(false);
  const [colorMode, setColorMode] = React.useState<MapColorMode>("status");
  const [highlightZones, setHighlightZones] = React.useState<boolean>(true);
  const [selectedOffice, setSelectedOffice] = React.useState<MapOfficePoint | null>(
    null,
  );

  const [data, setData] = React.useState<MapOfficesResponse | null>(null);
  const [allRegions, setAllRegions] = React.useState<RegionOut[]>([]);
  const [loading, setLoading] = React.useState<boolean>(true);

  React.useEffect(() => {
    const { year, month } = parseYearMonth(period);
    let active = true;
    setLoading(true);
    fetchMapOffices({
      region_id: regionId,
      office_type_code: officeTypeCode || null,
      resource_type: resourceType || null,
      only_problems: onlyProblems,
      period_year: year,
      period_month: month,
    })
      .then((res) => {
        if (active) {
          setData(res);
          setAllRegions((prev) => {
            if (regionId === null && res.regions.length > 0) {
              return res.regions;
            }
            if (prev.length === 0) {
              return res.regions;
            }
            const knownIds = new Set(prev.map((r) => r.id));
            const merged = [...prev];
            for (const reg of res.regions) {
              if (!knownIds.has(reg.id)) {
                merged.push(reg);
              }
            }
            return merged;
          });
        }
      })
      .catch(() => {
        // Ошибка показана в Toast через api/client.ts
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [period, regionId, officeTypeCode, resourceType, onlyProblems]);

  React.useEffect(() => {
    setScreenContext({
      page: "map",
      office_id: selectedOffice?.id ?? null,
      region_id: regionId,
      period,
      filters: {
        office_type_code: officeTypeCode || undefined,
        resource_type: resourceType || undefined,
        only_problems: onlyProblems,
        color_mode: colorMode,
      },
    });
  }, [
    period,
    regionId,
    officeTypeCode,
    resourceType,
    onlyProblems,
    colorMode,
    selectedOffice,
    setScreenContext,
  ]);

  const availableRegions = React.useMemo(
    () => (allRegions.length > 0 ? allRegions : (data?.regions ?? [])),
    [allRegions, data?.regions],
  );

  const targetView = React.useMemo(
    () => getRegionTargetView(regionId, availableRegions),
    [regionId, availableRegions],
  );

  const handleAnalyzeWithAI = React.useCallback(
    (point: MapOfficePoint) => {
      setSelectedOffice(point);
      setScreenContext({
        page: "map",
        office_id: point.id,
        region_id: point.region_id,
        period,
        filters: {
          office_type_code: officeTypeCode || undefined,
          resource_type: resourceType || undefined,
          only_problems: onlyProblems,
        },
      });
      openWithPrompt(
        `Разбери ситуацию в ОПС №${point.postal_code} (${point.name}): какие причины проблем и первоочередные меры?`,
      );
    },
    [
      officeTypeCode,
      onlyProblems,
      openWithPrompt,
      period,
      resourceType,
      setScreenContext,
    ],
  );

  const legendItems = React.useMemo(() => {
    if (colorMode === "efficiency_class") {
      return [
        { hex: "#059669", label: "Классы A++ / A+ / A" },
        { hex: "#D97706", label: "Классы B / C" },
        { hex: "#DC2626", label: "Классы D / E" },
      ];
    }
    if (colorMode === "cost_per_m2") {
      return [
        { hex: "#059669", label: "Ниже медианы ₽/м²" },
        { hex: "#D97706", label: "Около медианы" },
        { hex: "#DC2626", label: "Выше медианы >15%" },
      ];
    }
    return [
      { hex: "#059669", label: "Норма" },
      { hex: "#D97706", label: "Внимание" },
      { hex: "#DC2626", label: "Критичная аномалия" },
    ];
  }, [colorMode]);

  const summary = data?.summary ?? { total: 0, critical: 0, warning: 0, ok: 0 };

  return (
    <div className="relative isolate h-[calc(100vh-3.5rem)] w-full overflow-hidden bg-slate-100">
      {/* Floating top filter panel */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-[800] flex flex-col gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 p-2.5 shadow-sm backdrop-blur">
          {/* Region flyTo chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setRegionId(null);
                setSelectedOffice(null);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                regionId === null
                  ? "border-blue-700 bg-blue-700 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
              )}
            >
              <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Вся сеть</span>
            </button>

            {availableRegions.map((reg) => {
              const isSelected = regionId === reg.id;
              const shortLabel = REGION_SHORT_NAMES[reg.code] ?? reg.name;
              return (
                <button
                  key={reg.id}
                  type="button"
                  onClick={() => {
                    setRegionId(reg.id);
                    setSelectedOffice(null);
                  }}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    isSelected
                      ? "border-blue-700 bg-blue-700 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                  )}
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>

          {/* Attribute & problem filters */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Тип ОПС"
              value={officeTypeCode}
              onChange={(e) => setOfficeTypeCode(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Все типы ОПС</option>
              {OFFICE_TYPES.map((code) => (
                <option key={code} value={code}>
                  {OFFICE_TYPE_LABELS[code]}
                </option>
              ))}
            </select>

            <select
              aria-label="Ресурс"
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Все ресурсы</option>
              {RESOURCE_TYPES.map((res) => (
                <option key={res} value={res}>
                  {RESOURCE_LABELS[res]}
                </option>
              ))}
            </select>

            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                checked={onlyProblems}
                onChange={(e) => setOnlyProblems(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Только проблемные</span>
            </label>

            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                checked={highlightZones}
                onChange={(e) => setHighlightZones(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-red-600 focus:ring-red-600"
              />
              <Layers className="h-3.5 w-3.5 text-slate-500" strokeWidth={1.75} />
              <span>Подсветка проблемных зон</span>
            </label>

            {/* Color mode segmented switch */}
            <div
              role="group"
              aria-label="Режим раскраски маркеров"
              className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium"
            >
              {(
                [
                  { id: "status", label: "Аномалии" },
                  { id: "cost_per_m2", label: "₽/м²" },
                  { id: "efficiency_class", label: "Класс A++–E" },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setColorMode(mode.id)}
                  className={cn(
                    "rounded-md px-2.5 py-1 transition-colors",
                    colorMode === mode.id
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {(regionId !== null || officeTypeCode || resourceType || onlyProblems) ? (
              <button
                type="button"
                onClick={() => {
                  setRegionId(null);
                  setOfficeTypeCode("");
                  setResourceType("");
                  setOnlyProblems(false);
                  setSelectedOffice(null);
                }}
                title="Сбросить фильтры"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden xl:inline">Сброс</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Map canvas */}
      {loading && !data ? (
        <div className="flex h-full w-full items-center justify-center p-6">
          <Skeleton className="h-full w-full rounded-xl" />
        </div>
      ) : (
        <NetworkMap
          offices={data?.offices ?? []}
          colorMode={colorMode}
          highlightZones={highlightZones}
          targetView={targetView}
          onSelectOffice={(point) => setSelectedOffice(point)}
          onOpenOffice={(officeId) => navigate(`/offices/${officeId}`)}
          onAnalyzeWithAI={handleAnalyzeWithAI}
        />
      )}

      {/* Bottom-left legend + problem counter */}
      <div className="pointer-events-auto absolute bottom-4 left-3 z-[800] max-w-xs rounded-xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 text-xs font-semibold tabular-nums">
          <span className="text-slate-800">ОПС: {summary.total}</span>
          <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-red-700">
            Критичных: {summary.critical}
          </span>
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-700">
            Внимание: {summary.warning}
          </span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">
            Норма: {summary.ok}
          </span>
        </div>

        <div className="mt-2 flex flex-col gap-1.5 text-xs text-slate-600">
          {legendItems.map((item) => (
            <div key={item.label} className="flex items-center gap-2">
              <span
                className="h-3 w-3 shrink-0 rounded-full border border-white shadow-sm"
                style={{ backgroundColor: item.hex }}
              />
              <span>{item.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

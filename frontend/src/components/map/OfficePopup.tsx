import { AlertTriangle, ExternalLink, ShieldAlert, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatNum, formatRub } from "@/lib/format";
import {
  EFFICIENCY_CLASS_BADGE_CLASSES,
  OFFICE_STATUS_LABELS,
  OFFICE_TYPE_LABELS,
  getLabel,
  type EfficiencyClass,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { MapOfficePoint } from "@/types/map";

interface OfficePopupProps {
  point: MapOfficePoint;
  onOpenOffice: (officeId: number) => void;
  onAnalyzeWithAI: (point: MapOfficePoint) => void;
}

export function OfficePopup({
  point,
  onOpenOffice,
  onAnalyzeWithAI,
}: OfficePopupProps) {
  const statusVariant =
    point.status === "critical"
      ? "danger"
      : point.status === "warning"
        ? "warning"
        : "success";

  const classBadgeClass =
    EFFICIENCY_CLASS_BADGE_CLASSES[point.efficiency_class as EfficiencyClass] ??
    "border-slate-200 bg-slate-100 text-slate-700";

  return (
    <div className="space-y-3 p-4 font-sans text-slate-900">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">
            ОПС №{point.postal_code} ·{" "}
            {getLabel(OFFICE_TYPE_LABELS, point.office_type_code, point.office_type_code)}
          </p>
          <h3 className="mt-0.5 text-sm font-semibold leading-snug text-slate-900">
            {point.name}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">{point.address}</p>
        </div>

        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
            classBadgeClass,
          )}
        >
          Класс {point.efficiency_class}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={statusVariant}>
          {getLabel(OFFICE_STATUS_LABELS, point.status)}
        </Badge>
        {point.is_safety_alert ? (
          <Badge variant="danger">
            <ShieldAlert className="h-3 w-3" strokeWidth={1.75} />
            <span>ИБ / Авария</span>
          </Badge>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
        <div>
          <p className="text-[11px] text-slate-500">Затраты в месяц</p>
          <p className="text-sm font-bold tabular-nums text-slate-900">
            {formatRub(point.cost_rub_month)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500">Удельные затраты</p>
          <p className="text-sm font-bold tabular-nums text-slate-900">
            {formatNum(point.cost_per_m2, 0)} ₽/м²
          </p>
        </div>
      </div>

      {point.top_problem_title ? (
        <div className="rounded-lg border border-red-200 bg-red-50/70 p-2.5 text-xs">
          <div className="flex items-start gap-1.5 text-red-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span className="font-medium leading-snug">
              {point.top_problem_title}
            </span>
          </div>
          {point.potential_saving_rub_month > 0 ? (
            <p className="mt-1 font-semibold tabular-nums text-emerald-700">
              Потенциал экономии: +{formatRub(point.potential_saving_rub_month)}/мес
            </p>
          ) : null}
        </div>
      ) : point.potential_saving_rub_month > 0 ? (
        <p className="text-xs font-medium tabular-nums text-emerald-700">
          Потенциал экономии: +{formatRub(point.potential_saving_rub_month)}/мес
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onOpenOffice(point.id)}
        >
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Открыть отделение</span>
        </Button>
        <Button
          type="button"
          variant="ai"
          size="sm"
          onClick={() => onAnalyzeWithAI(point)}
        >
          <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Разобрать с ИИ</span>
        </Button>
      </div>
    </div>
  );
}

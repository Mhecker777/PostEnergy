import { HelpCircle } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export type GlossaryTermKey =
  | "gsop"
  | "enpi"
  | "efficiency_class"
  | "risk_1_5";

export const GLOSSARY_DEFINITIONS: Record<
  GlossaryTermKey,
  { title: string; description: string }
> = {
  gsop: {
    title: "ГСОП",
    description:
      "Градусо-сутки отопительного периода (показатель суровости климата). Позволяет корректно сравнивать расход тепла с учётом погоды.",
  },
  enpi: {
    title: "EnPI",
    description:
      "Индекс энергоэффективности по ГОСТ Р ИСО 50001 (факт vs базовая линия). Показывает реальную экономию или перерасход ресурсов.",
  },
  efficiency_class: {
    title: "Класс A++–E",
    description:
      "Рейтинг энергоэффективности отделения по ГОСТ Р ИСО 50001. Классы A++–A означают высокую экономичность, D–E — перерасход.",
  },
  risk_1_5: {
    title: "Риск ×1,5",
    description:
      "Штрафной коэффициент по 261-ФЗ за просроченную поверку прибора учёта. Начисления переводятся на норматив с коэффициентом 1,5.",
  },
};

export function GlossaryTooltip({
  term,
  className,
}: {
  term: GlossaryTermKey;
  className?: string;
}) {
  const entry = GLOSSARY_DEFINITIONS[term];

  return (
    <TooltipProvider>
      <Tooltip className={className}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`Справка: ${entry.title}`}
            onClick={(e) => {
              e.stopPropagation();
            }}
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </TooltipTrigger>
        <TooltipContent>
          <span className="block font-semibold text-blue-200">{entry.title}</span>
          <span className="mt-0.5 block text-slate-100">{entry.description}</span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

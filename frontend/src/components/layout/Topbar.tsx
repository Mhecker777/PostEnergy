import { Calendar, ChevronRight, Sparkles } from "lucide-react";
import { useLocation } from "react-router-dom";

import { RoleSwitcher } from "@/components/layout/RoleSwitcher";
import { Button } from "@/components/ui/button";
import { useAI } from "@/context/AIContext";
import { formatPeriod } from "@/lib/format";
import { AVAILABLE_PERIODS, getBreadcrumbTitle } from "@/lib/navigation";

export function Topbar() {
  const { pathname } = useLocation();
  const { period, setPeriod, isOpen, setIsOpen } = useAI();
  const pageTitle = getBreadcrumbTitle(pathname);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-1.5 text-sm">
        <span
          className="hidden truncate text-slate-400 sm:inline"
          title="Сеть ОПС"
        >
          Сеть ОПС
        </span>
        <ChevronRight
          className="hidden h-4 w-4 shrink-0 text-slate-400 sm:inline"
          strokeWidth={1.75}
        />
        <h1
          className="truncate font-semibold text-slate-900"
          title={pageTitle}
        >
          {pageTitle}
        </h1>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <label className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-700 sm:inline-flex">
          <Calendar className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
          <span className="sr-only">Отчётный период</span>
          <select
            aria-label="Отчётный период"
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
            className="bg-transparent text-sm font-medium text-slate-800 focus:outline-none"
          >
            {AVAILABLE_PERIODS.map((p) => (
              <option key={p} value={p}>
                {formatPeriod(p)}
              </option>
            ))}
          </select>
        </label>

        <RoleSwitcher />

        <Button
          type="button"
          variant="ai"
          size="default"
          onClick={() => setIsOpen(!isOpen)}
          className="hidden sm:inline-flex"
        >
          <Sparkles className="h-4 w-4" strokeWidth={1.75} />
          <span>ИИ-ассистент</span>
        </Button>
      </div>
    </header>
  );
}

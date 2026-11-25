import * as React from "react";
import { Sparkles, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAI } from "@/context/AIContext";
import { formatPeriod } from "@/lib/format";
import { getBreadcrumbTitle } from "@/lib/navigation";
import { useLocation } from "react-router-dom";

export function AIDrawerPlaceholder() {
  const { isOpen, setIsOpen, screenContext, pendingPrompt, clearPendingPrompt } =
    useAI();
  const { pathname } = useLocation();

  React.useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, setIsOpen]);

  if (!isOpen) {
    return null;
  }

  const contextLabel = `${getBreadcrumbTitle(pathname)} · ${formatPeriod(screenContext.period)}`;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/20"
        onClick={() => setIsOpen(false)}
        aria-hidden="true"
      />
      <aside
        aria-label="ИИ-ассистент"
        className="relative z-10 flex h-full w-full max-w-[400px] flex-col border-l border-slate-200 bg-white"
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <span className="text-sm font-semibold text-slate-900">
              ИИ-ассистент
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setIsOpen(false)}
            aria-label="Закрыть панель ИИ"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </Button>
        </div>

        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <Badge variant="ai">Контекст: {contextLabel}</Badge>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm text-slate-600">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="font-medium text-slate-900">
              Контекстный ИИ-ассистент (DeepSeek · 261-ФЗ / ИСО 50001)
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              Панель контекста подключена к экрану («{screenContext.page}»).
              Полноценный диалог с базой знаний и живыми расчётами подключается в
              рамках задачи T-20.
            </p>
            {pendingPrompt ? (
              <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 p-2.5 text-xs text-indigo-800">
                <p className="font-medium">Подготовленный вопрос:</p>
                <p className="mt-1">{pendingPrompt}</p>
                <button
                  type="button"
                  onClick={clearPendingPrompt}
                  className="mt-2 font-medium text-indigo-700 underline"
                >
                  Очистить
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </aside>
    </div>
  );
}

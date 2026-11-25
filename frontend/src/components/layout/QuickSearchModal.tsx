import * as React from "react";
import { Building2, Loader2, Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { fetchOffices } from "@/api/offices";
import { EFFICIENCY_CLASS_BADGE_CLASSES, type EfficiencyClass } from "@/lib/labels";
import { formatOfficeName } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OfficeListItem } from "@/types/domain";

interface QuickSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export function QuickSearchModal({ open, onClose }: QuickSearchModalProps) {
  const navigate = useNavigate();
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<OfficeListItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [notFoundMsg, setNotFoundMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    setQuery("");
    setNotFoundMsg(null);
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(focusTimer);
  }, [open]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      fetchOffices({ search: query.trim() || undefined, limit: 8 })
        .then((res) => {
          if (active) {
            setResults(res.items);
            setNotFoundMsg(null);
          }
        })
        .catch(() => {
          if (active) {
            setResults([]);
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });
    }, 120);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const goToOffice = (office: OfficeListItem) => {
    onClose();
    navigate(`/offices/${office.id}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      if (results.length > 0) {
        goToOffice(results[0]);
      }
      return;
    }

    const exact = results.find((item) => item.postal_code === trimmed);
    if (exact) {
      goToOffice(exact);
      return;
    }

    if (results.length === 1) {
      goToOffice(results[0]);
      return;
    }

    setLoading(true);
    try {
      const res = await fetchOffices({ search: trimmed, limit: 5 });
      const exactMatch = res.items.find((item) => item.postal_code === trimmed);
      const target = exactMatch ?? res.items[0];
      if (target) {
        goToOffice(target);
      } else {
        setNotFoundMsg(`Отделение «${trimmed}» не найдено.`);
      }
    } catch {
      setNotFoundMsg("Не удалось выполнить поиск отделения.");
    } finally {
      setLoading(false);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Быстрый переход к отделению"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-20"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="flex items-center gap-2 border-b border-slate-200 px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.75} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setNotFoundMsg(null);
            }}
            placeholder="Введите индекс ОПС (например, 101000)"
            className="h-8 w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {loading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
          ) : null}
          <button
            type="button"
            aria-label="Закрыть поиск"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </form>

        <div className="max-h-72 overflow-y-auto p-2">
          {notFoundMsg ? (
            <p className="px-3 py-4 text-center text-xs text-red-600">
              {notFoundMsg}
            </p>
          ) : results.length === 0 && !loading ? (
            <p className="px-3 py-4 text-center text-xs text-slate-500">
              Совпадений не найдено. Попробуйте ввести индекс (например, 101000).
            </p>
          ) : (
            results.map((office) => (
              <button
                key={office.id}
                type="button"
                onClick={() => goToOffice(office)}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-slate-50"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Building2
                    className="h-4 w-4 shrink-0 text-slate-400"
                    strokeWidth={1.75}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {formatOfficeName(office.name, office.postal_code)}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {office.region_name} · {office.address}
                    </p>
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    EFFICIENCY_CLASS_BADGE_CLASSES[
                      office.efficiency_class as EfficiencyClass
                    ] ?? "border border-slate-200 bg-slate-100 text-slate-700",
                  )}
                >
                  {office.efficiency_class}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-500">
          <span>Enter — открыть первое совпадение</span>
          <span>Esc — закрыть</span>
        </div>
      </div>
    </div>
  );
}

import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useAuth } from "@/context/AuthContext";
import {
  ROLE_DESCRIPTIONS,
  ROLE_DOT_CLASSES,
  ROLE_LABELS,
  ROLE_SHORT_LABELS,
} from "@/lib/labels";
import { getDefaultRouteForRole } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types/auth";

const DEMO_ROLES: readonly UserRole[] = [
  "staff",
  "manager",
  "ops",
  "regional",
  "admin",
];

export function RoleSwitcher() {
  const { user, demoSwitch } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = React.useState(false);
  const [switching, setSwitching] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  if (!user) {
    return null;
  }

  const handleSelectRole = async (role: UserRole) => {
    if (role === user.role) {
      setOpen(false);
      return;
    }
    setSwitching(true);
    try {
      const updatedUser = await demoSwitch(role);
      setOpen(false);
      navigate(getDefaultRouteForRole(updatedUser.role), { replace: true });
    } catch {
      // Ошибка уже показана в Toast через api/client.ts
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={switching}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
      >
        <span
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            ROLE_DOT_CLASSES[user.role],
          )}
        />
        <span className="hidden sm:inline">{ROLE_LABELS[user.role]}</span>
        <span className="sm:hidden">{ROLE_SHORT_LABELS[user.role]}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label="Демо-переключатель ролей"
          className="absolute right-0 z-40 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm"
        >
          <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Демо-режим: переключение роли
          </p>
          {DEMO_ROLES.map((role) => {
            const isSelected = role === user.role;
            return (
              <button
                key={role}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={switching}
                onClick={() => void handleSelectRole(role)}
                className={cn(
                  "flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                  isSelected
                    ? "bg-blue-50/70 text-blue-900"
                    : "text-slate-700 hover:bg-slate-50",
                )}
              >
                <span
                  className={cn(
                    "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                    ROLE_DOT_CLASSES[role],
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">
                      {ROLE_LABELS[role]}
                    </span>
                    {isSelected ? (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-blue-700"
                        strokeWidth={2}
                      />
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {ROLE_DESCRIPTIONS[role]}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

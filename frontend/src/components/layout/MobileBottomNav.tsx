import { CalendarCheck, Gauge, Home, Sparkles } from "lucide-react";
import { NavLink } from "react-router-dom";

import { useAI } from "@/context/AIContext";
import { useAuth } from "@/context/AuthContext";
import { getDefaultRouteForRole } from "@/lib/navigation";
import { cn } from "@/lib/utils";

export function MobileBottomNav() {
  const { user } = useAuth();
  const { isOpen, setIsOpen } = useAI();

  if (!user) {
    return null;
  }

  const homePath = getDefaultRouteForRole(user.role);

  return (
    <nav
      aria-label="Мобильная навигация"
      className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-4 border-t border-slate-200 bg-white md:hidden"
    >
      <NavLink
        to={homePath}
        className={({ isActive }) =>
          cn(
            "flex flex-col items-center justify-center gap-1 text-[11px] font-medium",
            isActive ? "text-blue-700" : "text-slate-500",
          )
        }
      >
        <Home className="h-5 w-5" strokeWidth={1.75} />
        <span>Главная</span>
      </NavLink>

      <NavLink
        to="/readings"
        className={({ isActive }) =>
          cn(
            "flex flex-col items-center justify-center gap-1 text-[11px] font-medium",
            isActive ? "text-blue-700" : "text-slate-500",
          )
        }
      >
        <Gauge className="h-5 w-5" strokeWidth={1.75} />
        <span>Показания</span>
      </NavLink>

      <NavLink
        to="/tasks"
        className={({ isActive }) =>
          cn(
            "flex flex-col items-center justify-center gap-1 text-[11px] font-medium",
            isActive ? "text-blue-700" : "text-slate-500",
          )
        }
      >
        <CalendarCheck className="h-5 w-5" strokeWidth={1.75} />
        <span>Работы</span>
      </NavLink>

      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "flex flex-col items-center justify-center gap-1 text-[11px] font-medium",
          isOpen ? "text-indigo-600" : "text-slate-500",
        )}
      >
        <Sparkles className="h-5 w-5" strokeWidth={1.75} />
        <span>ИИ</span>
      </button>
    </nav>
  );
}

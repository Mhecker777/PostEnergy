import {
  Award,
  BarChart3,
  Building,
  Building2,
  CalendarCheck,
  FileSpreadsheet,
  Gauge,
  LayoutDashboard,
  MapPin,
  ShieldAlert,
  SlidersHorizontal,
  Thermometer,
  Zap,
  LogOut,
} from "lucide-react";
import { NavLink } from "react-router-dom";

import { useAuth } from "@/context/AuthContext";
import { ROLE_DOT_CLASSES, ROLE_LABELS } from "@/lib/labels";
import { filterNavItemsByRole, type NavIconName, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";

function NavIcon({ name, className }: { name: NavIconName; className?: string }) {
  const props = { className: cn("h-4 w-4 shrink-0", className), strokeWidth: 1.75 };
  switch (name) {
    case "building-2":
      return <Building2 {...props} />;
    case "layout-dashboard":
      return <LayoutDashboard {...props} />;
    case "map-pin":
      return <MapPin {...props} />;
    case "building":
      return <Building {...props} />;
    case "gauge":
      return <Gauge {...props} />;
    case "calendar-check":
      return <CalendarCheck {...props} />;
    case "bar-chart-3":
      return <BarChart3 {...props} />;
    case "award":
      return <Award {...props} />;
    case "sliders-horizontal":
      return <SlidersHorizontal {...props} />;
    case "thermometer":
      return <Thermometer {...props} />;
    case "shield-alert":
      return <ShieldAlert {...props} />;
    case "file-spreadsheet":
      return <FileSpreadsheet {...props} />;
  }
}

function SidebarSection({
  title,
  items,
}: {
  title?: string;
  items: NavItem[];
}) {
  if (items.length === 0) {
    return null;
  }

  return (
    <div className="space-y-1">
      {title ? (
        <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {title}
        </p>
      ) : null}
      {items.map((item) => (
        <NavLink
          key={item.id}
          to={item.path}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              isActive
                ? "bg-blue-50 text-blue-700"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )
          }
        >
          <NavIcon name={item.icon} />
          <span className="truncate">{item.label}</span>
        </NavLink>
      ))}
    </div>
  );
}

export function Sidebar() {
  const { user, logout } = useAuth();
  if (!user) {
    return null;
  }

  const allowedItems = filterNavItemsByRole(user.role);
  const mainItems = allowedItems.filter((item) => item.section === "main");
  const adminItems = allowedItems.filter((item) => item.section === "admin");

  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
      <div className="flex h-14 items-center gap-2.5 border-b border-slate-200 px-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-white">
          <Zap className="h-4 w-4" strokeWidth={1.75} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">
            Почта Энергия
          </p>
          <p className="truncate text-[11px] text-slate-500">
            261-ФЗ · ИСО 50001
          </p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Основная навигация">
        <SidebarSection items={mainItems} />
        <SidebarSection title="Администрирование" items={adminItems} />
      </nav>

      <div className="border-t border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-900">
              {user.full_name}
            </p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  ROLE_DOT_CLASSES[user.role],
                )}
              />
              <span className="truncate text-[11px] text-slate-500">
                {ROLE_LABELS[user.role]}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Выйти из системы"
            aria-label="Выйти из системы"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </aside>
  );
}

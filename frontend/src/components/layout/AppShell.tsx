import { Outlet, useLocation } from "react-router-dom";

import { AIDrawerPlaceholder } from "@/components/ai/AIDrawerPlaceholder";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";

export function AppShell() {
  const { pathname } = useLocation();
  const isMapPage = pathname === "/map";

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />

        <main
          className={
            isMapPage
              ? "flex-1 pb-16 md:pb-0"
              : "flex-1 p-4 pb-20 md:p-6 md:pb-6"
          }
        >
          <Outlet />
        </main>
      </div>

      <MobileBottomNav />
      <AIDrawerPlaceholder />
    </div>
  );
}

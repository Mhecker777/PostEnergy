import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToastProvider } from "@/components/ui/toast";
import { AIProvider } from "@/context/AIContext";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { getDefaultRouteForRole } from "@/lib/navigation";
import { AdminTariffsPage } from "@/pages/AdminTariffsPage";
import { AnalyticsPage } from "@/pages/AnalyticsPage";
import { AuditSecurityPage } from "@/pages/AuditSecurityPage";
import { ConstructorPage } from "@/pages/ConstructorPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { HrRatingPage } from "@/pages/HrRatingPage";
import { IntegrationsPage } from "@/pages/IntegrationsPage";
import { LoginPage } from "@/pages/LoginPage";
import { MapPage } from "@/pages/MapPage";
import { MyOfficePage } from "@/pages/MyOfficePage";
import { OfficeDetailPage } from "@/pages/OfficeDetailPage";
import { OfficesPage } from "@/pages/OfficesPage";
import { ReadingsPage } from "@/pages/ReadingsPage";
import { TasksPage } from "@/pages/TasksPage";
import type { UserRole } from "@/types/auth";

function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles?: readonly UserRole[];
  children: React.ReactNode;
}) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <Card className="w-full max-w-md p-5">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="mt-3 h-24 w-full" />
        </Card>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
  }

  return <>{children}</>;
}

function HomeRedirect() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return null;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AIProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />

              <Route
                element={
                  <ProtectedRoute>
                    <AppShell />
                  </ProtectedRoute>
                }
              >
                <Route path="/" element={<HomeRedirect />} />
                <Route
                  path="/my-office"
                  element={
                    <ProtectedRoute allowedRoles={["staff", "manager"]}>
                      <MyOfficePage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <DashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/map"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <MapPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/offices"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <OfficesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/offices/:id"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <OfficeDetailPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/readings"
                  element={<ReadingsPage />}
                />
                <Route
                  path="/tasks"
                  element={<TasksPage />}
                />
                <Route
                  path="/analytics"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <AnalyticsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/hr-rating"
                  element={
                    <ProtectedRoute
                      allowedRoles={["manager", "ops", "regional", "admin"]}
                    >
                      <HrRatingPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/constructor"
                  element={
                    <ProtectedRoute allowedRoles={["admin"]}>
                      <ConstructorPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/tariffs"
                  element={
                    <ProtectedRoute allowedRoles={["admin"]}>
                      <AdminTariffsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/audit"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <AuditSecurityPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/integrations"
                  element={
                    <ProtectedRoute allowedRoles={["regional", "admin"]}>
                      <IntegrationsPage />
                    </ProtectedRoute>
                  }
                />
              </Route>

              <Route path="*" element={<HomeRedirect />} />
            </Routes>
          </BrowserRouter>
        </AIProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

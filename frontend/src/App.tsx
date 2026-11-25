import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToastProvider } from "@/components/ui/toast";
import { AIProvider } from "@/context/AIContext";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { getDefaultRouteForRole } from "@/lib/navigation";
import { LoginPage } from "@/pages/LoginPage";
import { PlaceholderPage } from "@/pages/PlaceholderPage";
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
                      <PlaceholderPage
                        title="Моё отделение"
                        description="Сводка по отделению, задачи на сегодня и быстрая передача показаний."
                        screenPage="my_office"
                        taskRef="T-16"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <PlaceholderPage
                        title="Сводный дашборд сети"
                        description="KPI, динамика энергопотребления с учётом ГСОП и прогресс к цели 261-ФЗ."
                        screenPage="dashboard"
                        taskRef="T-15"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/map"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <PlaceholderPage
                        title="Интерактивная карта сети ОПС"
                        description="Гео-мониторинг отделений с подсветкой проблемных зон и аномалий."
                        screenPage="map"
                        taskRef="T-14"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/offices"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <PlaceholderPage
                        title="Реестр отделений"
                        description="Список ОПС с фильтрами по регионам, классам и полям конструктора."
                        screenPage="offices"
                        taskRef="T-15"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/offices/:id"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <PlaceholderPage
                        title="Карточка отделения"
                        description="Детальная информация, счётчики, ГСОП-аналитика и рекомендации."
                        screenPage="office_detail"
                        taskRef="T-15"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/readings"
                  element={
                    <PlaceholderPage
                      title="Показания счётчиков и импорт"
                      description="Ручной ввод, OCR по фото, пакетный импорт Excel/CSV и выгрузка для 1С."
                      screenPage="readings"
                      taskRef="T-16"
                    />
                  }
                />
                <Route
                  path="/tasks"
                  element={
                    <PlaceholderPage
                      title="Календарь работ и поверки 261-ФЗ"
                      description="График ТО, уборок, ремонтов и контроль сроков поверки приборов учёта."
                      screenPage="tasks"
                      taskRef="T-17"
                    />
                  }
                />
                <Route
                  path="/analytics"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <PlaceholderPage
                        title="Аналитика, рекомендации и «Что если»"
                        description="Сравнение ОПС, реестр аномалий и симулятор окупаемости энергомер."
                        screenPage="analytics"
                        taskRef="T-18"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/hr-rating"
                  element={
                    <ProtectedRoute
                      allowedRoles={["manager", "ops", "regional", "admin"]}
                    >
                      <PlaceholderPage
                        title="HR-рейтинг «Зелёных ОПС»"
                        description="Рейтинг отделений по энергии, SLA и дисциплине передачи данных."
                        screenPage="hr_rating"
                        taskRef="T-18"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/constructor"
                  element={
                    <ProtectedRoute allowedRoles={["admin"]}>
                      <PlaceholderPage
                        title="No-code Конструктор"
                        description="Управление системными справочниками и пользовательскими полями."
                        screenPage="constructor"
                        taskRef="T-19"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/tariffs"
                  element={
                    <ProtectedRoute allowedRoles={["admin"]}>
                      <PlaceholderPage
                        title="Тарифы и климат (ГСОП)"
                        description="Региональные тарифы на ресурсы и помесячная температура / ГСОП."
                        screenPage="admin_tariffs"
                        taskRef="T-19"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/audit"
                  element={
                    <ProtectedRoute allowedRoles={["ops", "regional", "admin"]}>
                      <PlaceholderPage
                        title="Алерты безопасности и Журнал аудита"
                        description="Критичные инциденты (протечки, перегрузки, просрочки) и аудит изменений."
                        screenPage="audit_security"
                        taskRef="T-19"
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/integrations"
                  element={
                    <ProtectedRoute allowedRoles={["regional", "admin"]}>
                      <PlaceholderPage
                        title="Экспорт Excel/CSV и Интеграция 1С"
                        description="Выгрузки реестров, форматы обмена 1С и ссылка на OpenAPI / Swagger."
                        screenPage="integrations"
                        taskRef="T-19"
                      />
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

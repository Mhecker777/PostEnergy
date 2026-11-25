import * as React from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { ShieldCheck, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/context/AuthContext";
import {
  ROLE_DESCRIPTIONS,
  ROLE_DOT_CLASSES,
  ROLE_EMAILS,
  ROLE_LABELS,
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

export function LoginPage() {
  const { user, isLoading, login, demoSwitch } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = React.useState("admin@post-energy.ru");
  const [password, setPassword] = React.useState("demo1234");
  const [submitting, setSubmitting] = React.useState(false);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md p-6">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="mt-4 h-10 w-full" />
          <Skeleton className="mt-3 h-10 w-full" />
        </Card>
      </div>
    );
  }

  if (user) {
    return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
  }

  const handleFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const signedInUser = await login(email.trim(), password);
      navigate(getDefaultRouteForRole(signedInUser.role), { replace: true });
    } catch {
      // Toast об ошибке показан централизованно в api/client.ts
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemo = async (role: UserRole) => {
    setSubmitting(true);
    try {
      const demoUser = await demoSwitch(role);
      navigate(getDefaultRouteForRole(demoUser.role), { replace: true });
    } catch {
      // Toast об ошибке показан централизованно в api/client.ts
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-3xl space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-700 text-white">
            <Zap className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
            Энергоэффективность отделений почтовой связи
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Мониторинг ресурсов, контроль 261-ФЗ и ГОСТ Р ИСО 50001
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-12">
          <Card className="md:col-span-5">
            <CardHeader>
              <CardTitle>Вход по логину</CardTitle>
              <CardDescription>
                Используйте учётную запись сотрудника или выберите демо-роль
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-email"
                    className="text-xs font-medium text-slate-700"
                  >
                    Электронная почта
                  </label>
                  <Input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@post-energy.ru"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-password"
                    className="text-xs font-medium text-slate-700"
                  >
                    Пароль
                  </label>
                  <Input
                    id="login-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Введите пароль"
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={submitting}
                >
                  {submitting ? "Вход..." : "Войти в систему"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="md:col-span-7">
            <CardHeader>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-blue-700" strokeWidth={1.75} />
                <CardTitle>Быстрый демо-вход по ролям</CardTitle>
              </div>
              <CardDescription>
                Мгновенное переключение между 5 сценариями работы без ввода пароля
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {DEMO_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleQuickDemo(role)}
                  className="flex w-full items-start gap-3 rounded-lg border border-slate-200 bg-white p-3 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40 disabled:opacity-60"
                >
                  <span
                    className={cn(
                      "mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full",
                      ROLE_DOT_CLASSES[role],
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {ROLE_LABELS[role]}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        {ROLE_EMAILS[role]} · пароль:{" "}
                        <strong className="text-slate-700">demo1234</strong>
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {ROLE_DESCRIPTIONS[role]}
                    </p>
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

import * as React from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Droplets,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from "lucide-react";

import {
  fetchAuditLogs,
  fetchSecurityAnomalies,
  fetchVerificationRisksAdmin,
  updateAnomalyStatusAdmin,
  type AuditLogOut,
  type VerificationRiskItem,
} from "@/api/admin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import { useAuth } from "@/context/AuthContext";
import { formatDate, formatNum, formatOfficeName, formatRub } from "@/lib/format";
import {
  ANOMALY_STATUS_LABELS,
  ANOMALY_TYPE_LABELS,
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_LABELS,
  RESOURCE_LABELS,
  ROLE_LABELS,
  SEVERITY_LABELS,
  getLabel,
  type AnomalyStatus,
  type AnomalyType,
  type AuditAction,
  type ResourceType,
  type SeverityLevel,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { AnomalyOut } from "@/types/domain";
import type { UserRole } from "@/types/auth";

type SecurityTab = "alerts" | "audit";

const AUDIT_FILTER_ENTITY_KEYS = [
  "post_office",
  "meter_reading",
  "maintenance_task",
  "user",
  "role",
] as const;

function formatDateTimeRu(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return iso;
  }
  return `${formatDate(dt)} ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
}

export function AuditSecurityPage() {
  const { user } = useAuth();
  const { period, setScreenContext } = useAI();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = React.useState<SecurityTab>("alerts");
  const [anomalies, setAnomalies] = React.useState<AnomalyOut[]>([]);
  const [verifications, setVerifications] = React.useState<VerificationRiskItem[]>(
    [],
  );
  const [auditLogs, setAuditLogs] = React.useState<AuditLogOut[]>([]);
  const [entityFilter, setEntityFilter] = React.useState<string>("");
  const [roleFilter, setRoleFilter] = React.useState<string>("");
  const [expandedAuditId, setExpandedAuditId] = React.useState<number | null>(
    null,
  );
  const [loading, setLoading] = React.useState<boolean>(true);

  const loadAlerts = React.useCallback(async () => {
    setLoading(true);
    try {
      const [anomRes, verifRes] = await Promise.all([
        fetchSecurityAnomalies(),
        fetchVerificationRisksAdmin(),
      ]);
      const securityFocused = anomRes.filter(
        (a) =>
          a.is_safety_alert ||
          a.severity === "critical" ||
          a.anomaly_type === "water_leak" ||
          a.anomaly_type === "electric_overuse",
      );
      setAnomalies(securityFocused);
      setVerifications(verifRes.items);
    } catch {
      // Toast показан через apiClient
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAudit = React.useCallback(async () => {
    setLoading(true);
    try {
      const logs = await fetchAuditLogs({
        entity_type: entityFilter || undefined,
        user_role: roleFilter || undefined,
        limit: 100,
      });
      setAuditLogs(logs);
    } catch {
      // Toast показан через apiClient
    } finally {
      setLoading(false);
    }
  }, [entityFilter, roleFilter]);

  React.useEffect(() => {
    if (activeTab === "alerts") {
      void loadAlerts();
    } else {
      void loadAudit();
    }
  }, [activeTab, loadAlerts, loadAudit]);

  React.useEffect(() => {
    setScreenContext({
      page: "audit_security",
      region_id: user?.region_id ?? null,
      period,
      filters: { activeTab, entityFilter, roleFilter },
    });
  }, [activeTab, entityFilter, period, roleFilter, setScreenContext, user?.region_id]);

  const handleAnomalyAction = async (
    id: number,
    status: "acknowledged" | "resolved",
  ) => {
    try {
      const updated = await updateAnomalyStatusAdmin(id, status);
      setAnomalies((prev) =>
        prev.map((a) => (a.id === updated.id ? updated : a)),
      );
      showToast({
        title:
          status === "resolved" ? "Инцидент закрыт" : "Инцидент взят в работу",
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Алерты безопасности и Журнал аудита
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Контроль критичных протечек, перегрузок электросети, просрочек поверок и неизменяемый аудит действий.
          </p>
        </div>

        <div className="flex rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab("alerts")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "alerts"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <ShieldAlert className="h-4 w-4" strokeWidth={1.75} />
            Алерты безопасности
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("audit")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "audit"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
            Журнал аудита
          </button>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-72 w-full rounded-xl" />
      ) : activeTab === "alerts" ? (
        <div className="space-y-6">
          {/* Критичные протечки и перегрузки */}
          <Card>
            <CardHeader>
              <CardTitle>
                Технологические инциденты и критичные перерасходы ({anomalies.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {anomalies.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Критичных инцидентов безопасности не зафиксировано.
                </p>
              ) : (
                anomalies.map((anom) => (
                  <div
                    key={anom.id}
                    className={cn(
                      "rounded-xl border p-4",
                      anom.severity === "critical" || anom.is_safety_alert
                        ? "border-red-200 bg-red-50/50"
                        : "border-amber-200 bg-amber-50/40",
                    )}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {anom.anomaly_type === "water_leak" ? (
                            <Droplets className="h-4 w-4 text-cyan-700" strokeWidth={1.75} />
                          ) : anom.anomaly_type === "electric_overuse" ? (
                            <Zap className="h-4 w-4 text-red-600" strokeWidth={1.75} />
                          ) : (
                            <AlertTriangle className="h-4 w-4 text-amber-600" strokeWidth={1.75} />
                          )}
                          <span className="text-sm font-semibold text-slate-900">
                            {formatOfficeName(
                              anom.post_office_name,
                              anom.postal_code,
                              `ОПС #${anom.post_office_id}`,
                            )}
                          </span>
                          <Badge variant="neutral">
                            {getLabel(
                              RESOURCE_LABELS,
                              anom.resource_type as ResourceType,
                              anom.resource_type,
                            )}
                          </Badge>
                          <Badge
                            variant={
                              anom.severity === "critical" ? "danger" : "warning"
                            }
                          >
                            {getLabel(
                              SEVERITY_LABELS,
                              anom.severity as SeverityLevel,
                              anom.severity,
                            )}
                          </Badge>
                          {anom.is_safety_alert ? (
                            <Badge variant="danger">ИБ / Безопасность</Badge>
                          ) : null}
                        </div>

                        <p className="text-sm font-medium text-slate-800">
                          {getLabel(
                            ANOMALY_TYPE_LABELS,
                            anom.anomaly_type as AnomalyType,
                            anom.anomaly_type,
                          )}
                        </p>
                        <p className="text-xs text-slate-600">
                          {anom.explanation_text}
                        </p>
                        <p className="text-xs font-semibold tabular-nums text-red-700">
                          Ущерб / переплата: {formatRub(anom.overpay_rub_month)} / мес (+
                          {formatNum(anom.deviation_pct, 1)}%) · {anom.norm_ref}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Badge
                          variant={
                            anom.status === "resolved"
                              ? "success"
                              : anom.status === "acknowledged"
                                ? "warning"
                                : "danger"
                          }
                        >
                          {getLabel(
                            ANOMALY_STATUS_LABELS,
                            anom.status as AnomalyStatus,
                            anom.status,
                          )}
                        </Badge>
                        {anom.status === "open" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void handleAnomalyAction(anom.id, "acknowledged")
                            }
                          >
                            В работу
                          </Button>
                        ) : null}
                        {anom.status !== "resolved" ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              void handleAnomalyAction(anom.id, "resolved")
                            }
                          >
                            Устранить
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Просрочки и риски поверок 261-ФЗ */}
          <Card>
            <CardHeader>
              <CardTitle>
                Риски просрочек поверок приборов учёта по 261-ФЗ ({verifications.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="w-full overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="border-b border-t border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                    <tr>
                      <th className="whitespace-nowrap px-4 py-3">ОПС</th>
                      <th className="whitespace-nowrap px-4 py-3">Ресурс и №</th>
                      <th className="whitespace-nowrap px-4 py-3">Срок поверки</th>
                      <th className="whitespace-nowrap px-4 py-3">Статус</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Риск ×1,5</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {verifications.map((item) => (
                      <tr key={item.meter_id}>
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                          {formatOfficeName(item.post_office_name, item.postal_code)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                          {getLabel(
                            RESOURCE_LABELS,
                            item.resource_type as ResourceType,
                            item.resource_type,
                          )}{" "}
                          (№{item.serial_number})
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700">
                          {formatDate(item.next_verification_date)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <Badge
                            className="whitespace-nowrap"
                            variant={
                              item.severity === "critical" ? "danger" : "warning"
                            }
                          >
                            {item.days_left < 0
                              ? `Просрочена на ${Math.abs(item.days_left)} дн.`
                              : `Осталось ${item.days_left} дн.`}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-red-700">
                          {formatRub(item.risk_rub_month)} / мес
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : (
        /* Вкладка 2: Журнал аудита */
        <div className="min-w-0 space-y-4">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 pt-5">
              <select
                aria-label="Фильтр по сущности"
                value={entityFilter}
                onChange={(e) => setEntityFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Все сущности</option>
                {AUDIT_FILTER_ENTITY_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {getLabel(AUDIT_ENTITY_LABELS, key, key)}
                  </option>
                ))}
              </select>

              <select
                aria-label="Фильтр по роли"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Все роли</option>
                {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </CardContent>
          </Card>

          <div className="w-full overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                <tr>
                  <th className="whitespace-nowrap px-4 py-3">Время</th>
                  <th className="whitespace-nowrap px-4 py-3">Роль</th>
                  <th className="whitespace-nowrap px-4 py-3">Действие</th>
                  <th className="whitespace-nowrap px-4 py-3">Сущность</th>
                  <th className="whitespace-nowrap px-4 py-3">Объект</th>
                  <th className="whitespace-nowrap px-4 py-3">IP</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Дифф (Было → Стало)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {auditLogs.map((log) => {
                  const isExpanded = expandedAuditId === log.id;
                  const oldDiff =
                    log.diff_json && "old" in log.diff_json
                      ? log.diff_json.old
                      : null;
                  const newDiff =
                    log.diff_json && "new" in log.diff_json
                      ? log.diff_json.new
                      : log.diff_json;

                  return (
                    <React.Fragment key={log.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-xs text-slate-600">
                          {formatDateTimeRu(log.created_at)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-800">
                          {getLabel(
                            ROLE_LABELS,
                            log.user_role as UserRole,
                            log.user_role,
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <Badge
                            className="whitespace-nowrap"
                            variant={
                              log.action === "confirm_anomaly"
                                ? "warning"
                                : log.action === "delete"
                                  ? "danger"
                                  : "neutral"
                            }
                          >
                            {getLabel(
                              AUDIT_ACTION_LABELS,
                              log.action as AuditAction,
                              log.action,
                            )}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                          {getLabel(
                            AUDIT_ENTITY_LABELS,
                            log.entity_type,
                            log.entity_type,
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-600">
                          {log.entity_id !== null ? `#${log.entity_id}` : "—"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500">
                          {log.ip_address ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setExpandedAuditId(isExpanded ? null : log.id)
                            }
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
                            ) : (
                              <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
                            )}
                            Детали
                          </Button>
                        </td>
                      </tr>
                      {isExpanded ? (
                        <tr className="bg-slate-50">
                          <td colSpan={7} className="max-w-0 px-4 py-3">
                            <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
                              <div className="min-w-0 rounded-lg border border-red-200 bg-white p-3">
                                <p className="mb-1 text-xs font-semibold text-red-700">
                                  Было (old)
                                </p>
                                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-700">
                                  {JSON.stringify(oldDiff, null, 2) || "null"}
                                </pre>
                              </div>
                              <div className="min-w-0 rounded-lg border border-emerald-200 bg-white p-3">
                                <p className="mb-1 text-xs font-semibold text-emerald-700">
                                  Стало (new)
                                </p>
                                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-700">
                                  {JSON.stringify(newDiff, null, 2) || "null"}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

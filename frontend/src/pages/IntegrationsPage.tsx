import * as React from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Server,
} from "lucide-react";

import {
  downloadAuthenticatedExport,
  fetchOneCAccruals,
  type OneCAccrualsResponse,
} from "@/api/admin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import { formatNum, formatRub } from "@/lib/format";
import { RESOURCE_LABELS, getLabel, type ResourceType } from "@/lib/labels";

function parseYearMonth(period: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) {
    return { year: 2026, month: 11 };
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

const CURL_ACCRUALS_EXAMPLE = `curl -X GET "http://localhost:8000/api/v1/integrations/1c/accruals?year=2026&month=11" \\
  -H "X-API-Key: <1C_INTEGRATION_API_KEY>"`;

const CURL_READINGS_EXAMPLE = `curl -X POST "http://localhost:8000/api/v1/integrations/1c/readings" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: <1C_INTEGRATION_API_KEY>" \\
  -d '{
    "readings": [
      {
        "postal_code": "101000",
        "resource_type": "electricity",
        "period_year": 2026,
        "period_month": 11,
        "reading_date": "2026-11-25",
        "value_cumulative": 45210.5
      }
    ]
  }'`;

export function IntegrationsPage() {
  const { period, setScreenContext } = useAI();
  const { showToast } = useToast();

  const [accruals, setAccruals] = React.useState<OneCAccrualsResponse | null>(
    null,
  );
  const [loading, setLoading] = React.useState(true);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const { year, month } = parseYearMonth(period);
    setLoading(true);
    fetchOneCAccruals({ year, month })
      .then(setAccruals)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [period]);

  React.useEffect(() => {
    setScreenContext({
      page: "integrations",
      period,
      filters: {},
    });
  }, [period, setScreenContext]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      showToast({
        title: "Скопировано в буфер обмена",
        variant: "success",
      });
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      showToast({
        title: "Не удалось скопировать",
        description: "Выделите и скопируйте фрагмент вручную.",
        variant: "info",
      });
    }
  };

  const { year, month } = parseYearMonth(period);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Экспорт Excel / CSV и Интеграция 1С
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Выгрузки отчётов с кастомными полями, CSV в UTF-8 BOM для 1С и REST API контракты.
          </p>
        </div>

        <a
          href="/api/docs"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-800"
        >
          <ExternalLink className="h-4 w-4" strokeWidth={1.75} />
          Открыть Swagger / OpenAPI (/api/docs)
        </a>
      </div>

      {/* Карточки выгрузки файлов */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="flex min-w-0 flex-col justify-between overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-700" strokeWidth={1.75} />
              <span>Реестр отделений (.xlsx)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between gap-3">
            <p className="text-xs text-slate-500">
              Полный перечень ОПС с характеристиками, классами энергоэффективности и активными полями конструктора.
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-full min-w-0 overflow-hidden"
              title="Скачать ОПС (.xlsx)"
              onClick={() =>
                void downloadAuthenticatedExport(
                  "/export/offices.xlsx",
                  "offices_export.xlsx",
                )
              }
            >
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 truncate" title="Скачать ОПС (.xlsx)">
                Скачать ОПС (.xlsx)
              </span>
            </Button>
          </CardContent>
        </Card>

        <Card className="flex min-w-0 flex-col justify-between overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-blue-700" strokeWidth={1.75} />
              <span>Показания для 1С (.csv)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between gap-3">
            <p className="text-xs text-slate-500">
              Кодировка UTF-8 BOM с разделителем «;» для прямой загрузки в 1С:Бухгалтерия и российский Excel.
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-full min-w-0 overflow-hidden"
              title="Скачать для 1С (.csv)"
              onClick={() =>
                void downloadAuthenticatedExport(
                  `/export/readings-1c.csv?year=${year}&month=${month}`,
                  `readings_1c_${year}_${month}.csv`,
                )
              }
            >
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 truncate" title="Скачать для 1С (.csv)">
                Скачать для 1С (.csv)
              </span>
            </Button>
          </CardContent>
        </Card>

        <Card className="flex min-w-0 flex-col justify-between overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-indigo-700" strokeWidth={1.75} />
              <span>Рекомендации и ROI (.xlsx)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between gap-3">
            <p className="text-xs text-slate-500">
              Реестр энергосберегающих мероприятий, CAPEX, расчёт окупаемости и нормативные ссылки 261-ФЗ.
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-full min-w-0 overflow-hidden"
              title="Скачать меры (.xlsx)"
              onClick={() =>
                void downloadAuthenticatedExport(
                  "/export/recommendations.xlsx",
                  "recommendations_export.xlsx",
                )
              }
            >
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 truncate" title="Скачать меры (.xlsx)">
                Скачать меры (.xlsx)
              </span>
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Примеры curl и JSON контрактов 1С */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Server className="h-4 w-4 text-blue-700" strokeWidth={1.75} />
              GET /integrations/1c/accruals
            </CardTitle>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void handleCopy("accruals", CURL_ACCRUALS_EXAMPLE)}
            >
              {copiedId === "accruals" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Скопировано
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Скопировать
                </>
              )}
            </Button>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800">
              {CURL_ACCRUALS_EXAMPLE}
            </pre>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Server className="h-4 w-4 text-blue-700" strokeWidth={1.75} />
              POST /integrations/1c/readings
            </CardTitle>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void handleCopy("readings", CURL_READINGS_EXAMPLE)}
            >
              {copiedId === "readings" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Скопировано
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Скопировать
                </>
              )}
            </Button>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800">
              {CURL_READINGS_EXAMPLE}
            </pre>
          </CardContent>
        </Card>
      </div>

      {/* Живой предпросмотр реестра начислений 1С */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Предпросмотр начислений для 1С ({accruals?.period ?? period})</CardTitle>
            <p className="mt-0.5 text-xs text-slate-500">
              Первые 15 строк ответа `/api/v1/integrations/1c/accruals`.
            </p>
          </div>
          {accruals ? (
            <Badge variant="info" className="tabular-nums">
              Итого: {formatRub(accruals.total_amount_rub)}
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-5">
              <Skeleton className="h-40 w-full" />
            </div>
          ) : !accruals || accruals.items.length === 0 ? (
            <p className="p-5 text-sm text-slate-500">
              Нет начислений за выбранный период.
            </p>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="border-b border-t border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Индекс ОПС</th>
                    <th className="px-4 py-3">Наименование</th>
                    <th className="px-4 py-3">Ресурс</th>
                    <th className="px-4 py-3 text-right">Расход</th>
                    <th className="px-4 py-3 text-right">Сумма, ₽</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {accruals.items.slice(0, 15).map((row) => (
                    <tr key={`${row.postal_code}-${row.resource_type}`}>
                      <td className="px-4 py-2.5 font-medium tabular-nums text-slate-900">
                        {row.postal_code}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {row.post_office_name}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {getLabel(
                          RESOURCE_LABELS,
                          row.resource_type as ResourceType,
                          row.resource_type,
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                        {formatNum(row.consumption, 2)} {row.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                        {formatRub(row.amount_rub, 2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

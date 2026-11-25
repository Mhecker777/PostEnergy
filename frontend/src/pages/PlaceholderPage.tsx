import * as React from "react";
import { Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAI } from "@/context/AIContext";
import { formatPeriod } from "@/lib/format";

interface PlaceholderPageProps {
  title: string;
  description: string;
  screenPage: string;
  taskRef: string;
}

export function PlaceholderPage({
  title,
  description,
  screenPage,
  taskRef,
}: PlaceholderPageProps) {
  const { period, setScreenContext, openWithPrompt } = useAI();

  React.useEffect(() => {
    setScreenContext({
      page: screenPage,
      period,
      filters: {},
    });
  }, [screenPage, period, setScreenContext]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            {title}
          </h2>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <Badge variant="info">Период: {formatPeriod(period)}</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Раздел готов к наполнению ({taskRef})</CardTitle>
          <CardDescription>
            Маршрут, контроль доступа и передача контекста экрана в ИИ-ассистент
            уже подключены.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="ai"
            onClick={() =>
              openWithPrompt(`Подскажи ключевые показатели раздела «${title}»`)
            }
          >
            <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            <span>Открыть контекст в ИИ-ассистенте</span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

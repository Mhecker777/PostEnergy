import * as React from "react";
import {
  BookOpen,
  Bot,
  Send,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";
import { useLocation } from "react-router-dom";

import {
  sendAiChatMessage,
  type AiChatHistoryItem,
} from "@/api/ai";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAI } from "@/context/AIContext";
import { formatPeriod } from "@/lib/format";
import { getBreadcrumbTitle } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { ScreenContext } from "@/types/auth";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: string[];
  mode?: "llm" | "fallback";
}

function getDefaultQuickPrompts(ctx: ScreenContext): string[] {
  switch (ctx.page) {
    case "office_detail":
      return [
        "Почему здесь перерасход и что сделать в первую очередь?",
        "Оцени влияние климата (ГСОП) на отопление",
        "Какие меры окупятся быстрее 12 месяцев?",
      ];
    case "map":
      return [
        "Какие отделения сейчас в критичной зоне и почему?",
        "Где наибольший потенциал экономии в ₽/мес?",
        "Есть ли алерты протечек или перегрузок?",
      ];
    case "dashboard":
      return [
        "Достижима ли цель 261-ФЗ (−3%) по текущим данным?",
        "Назови топ-3 причины перерасхода по сети",
        "Какие регионы лидируют по удельным затратам ₽/м²?",
      ];
    case "tasks":
      return [
        "Какие приборы грозят штрафом 261-ФЗ (норматив ×1,5)?",
        "Какие работы просрочены и требуют приоритета?",
        "Как спланировать регламент ТО и поверок?",
      ];
    case "analytics":
      return [
        "Сравни передовиков и отстающих по кВт·ч/м² и ГСОП",
        "Какие 3 меры из симулятора «Что если» дадут максимум эффекта?",
      ];
    case "readings":
      return [
        "Как подтвердить показание при предупреждении об опечатке?",
        "Что проверить перед выгрузкой показаний в 1С?",
      ];
    case "my_office":
      return [
        "Как улучшить рейтинг моего ОПС в следующем месяце?",
        "На что обратить внимание при передаче показаний?",
      ];
    default:
      return [
        "Подведи краткий энергоаудит по текущему экрану",
        "Какие меры дают быструю экономию по 261-ФЗ?",
      ];
  }
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  // Безопасный разбор **жирного текста**, `инлайн-кода`, *курсива* и _курсива_ без HTML-инъекций
  const parts: React.ReactNode[] = [];
  const tokenRegex =
    /(\*\*[^*]+\*\*|`[^`]+`|(?<!\*)\*(?!\*)[^*\n]+?(?<!\*)\*(?!\*)|(?<![\p{L}\p{N}_])_[^_\n]+?_(?![\p{L}\p{N}_]))/gu;
  let lastIdx = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(text);
  let keyIdx = 0;

  while (match !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`c-${keyIdx++}`}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] tabular-nums text-slate-800"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (
      (token.startsWith("_") && token.endsWith("_")) ||
      (token.startsWith("*") && token.endsWith("*") && !token.startsWith("**"))
    ) {
      parts.push(
        <em key={`i-${keyIdx++}`} className="italic text-slate-600">
          {token.slice(1, -1)}
        </em>,
      );
    }
    lastIdx = match.index + token.length;
    match = tokenRegex.exec(text);
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

export function SafeMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: { ordered: boolean; items: string[] } | null = null;
  let blockKey = 0;

  const flushList = () => {
    if (!listItems) {
      return;
    }
    const Tag = listItems.ordered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={`list-${blockKey++}`}
        className={cn(
          "my-1.5 space-y-1 pl-4 text-xs leading-relaxed text-slate-700",
          listItems.ordered ? "list-decimal" : "list-disc",
        )}
      >
        {listItems.items.map((item, idx) => (
          <li key={`li-${idx}`}>{renderInlineMarkdown(item)}</li>
        ))}
      </Tag>,
    );
    listItems = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const bulletMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      if (!listItems || listItems.ordered) {
        flushList();
        listItems = { ordered: false, items: [] };
      }
      listItems.items.push(bulletMatch[1]);
      continue;
    }

    const orderedMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (orderedMatch) {
      if (!listItems || !listItems.ordered) {
        flushList();
        listItems = { ordered: true, items: [] };
      }
      listItems.items.push(orderedMatch[1]);
      continue;
    }

    flushList();

    const headingMatch = /^#{1,3}\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push(
        <p
          key={`h-${blockKey++}`}
          className="mt-2 text-xs font-semibold text-slate-900"
        >
          {renderInlineMarkdown(headingMatch[1])}
        </p>,
      );
    } else {
      blocks.push(
        <p
          key={`p-${blockKey++}`}
          className="my-1 text-xs leading-relaxed text-slate-700 tabular-nums"
        >
          {renderInlineMarkdown(trimmed)}
        </p>,
      );
    }
  }

  flushList();

  return <div className="space-y-0.5">{blocks}</div>;
}

export function AIDrawer() {
  const { isOpen, setIsOpen, screenContext, pendingPrompt, clearPendingPrompt } =
    useAI();
  const { pathname } = useLocation();

  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [serverContextLabel, setServerContextLabel] = React.useState<
    string | null
  >(null);
  const [activeQuickPrompts, setActiveQuickPrompts] = React.useState<string[]>(
    [],
  );
  const [lastMode, setLastMode] = React.useState<"llm" | "fallback" | null>(
    null,
  );
  const [errorText, setErrorText] = React.useState<string | null>(null);

  const messagesEndRef = React.useRef<HTMLDivElement | null>(null);
  const msgCounterRef = React.useRef(1);

  const contextFingerprint = `${screenContext.page}|${screenContext.office_id ?? ""}|${screenContext.region_id ?? ""}|${screenContext.period ?? ""}`;

  // Сбрасываем кэшированный контекстный лейбл при переходе на другой экран/ОПС
  React.useEffect(() => {
    setServerContextLabel(null);
    setActiveQuickPrompts([]);
  }, [contextFingerprint]);

  // Закрытие по Escape
  React.useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, setIsOpen]);

  // Автопрокрутка диалога вниз
  React.useEffect(() => {
    if (messagesEndRef.current && typeof messagesEndRef.current.scrollIntoView === "function") {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, sending]);

  const sendQuestion = React.useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sending) {
        return;
      }

      const userMsg: ChatMessage = {
        id: `m-${msgCounterRef.current++}`,
        role: "user",
        content: text,
      };
      const nextHistory: AiChatHistoryItem[] = messages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg]);
      setInputValue("");
      setErrorText(null);
      setSending(true);

      try {
        const res = await sendAiChatMessage({
          message: text,
          history: nextHistory,
          screen_context: screenContext,
        });

        setServerContextLabel(res.context_label);
        setLastMode(res.mode);
        if (res.quick_prompts.length > 0) {
          setActiveQuickPrompts(res.quick_prompts.slice(0, 3));
        }

        const assistantMsg: ChatMessage = {
          id: `m-${msgCounterRef.current++}`,
          role: "assistant",
          content: res.answer_md,
          sources: res.sources,
          mode: res.mode,
        };
        setMessages((prev) => [...prev, assistantMsg]);
      } catch (err) {
        const fallbackMsg =
          err instanceof Error && err.message
            ? err.message
            : "Не удалось получить ответ ИИ-ассистента.";
        setErrorText(fallbackMsg);
      } finally {
        setSending(false);
      }
    },
    [messages, screenContext, sending],
  );

  // Автозапуск вопроса, переданного кнопкой «Разобрать с ИИ» / «Спросить ИИ»
  React.useEffect(() => {
    if (isOpen && pendingPrompt) {
      const queued = pendingPrompt;
      clearPendingPrompt();
      void sendQuestion(queued);
    }
  }, [clearPendingPrompt, isOpen, pendingPrompt, sendQuestion]);

  if (!isOpen) {
    return null;
  }

  const fallbackContextLabel = screenContext.office_id
    ? `ОПС #${screenContext.office_id} · ${formatPeriod(screenContext.period)}`
    : `${getBreadcrumbTitle(pathname)} · ${formatPeriod(screenContext.period)}`;

  const displayedContextLabel = serverContextLabel ?? fallbackContextLabel;
  const quickPromptsToShow =
    activeQuickPrompts.length > 0
      ? activeQuickPrompts
      : getDefaultQuickPrompts(screenContext);

  const handleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void sendQuestion(inputValue);
  };

  const handleClearChat = () => {
    setMessages([]);
    setErrorText(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/25"
        onClick={() => setIsOpen(false)}
        aria-hidden="true"
      />
      <aside
        aria-label="ИИ-ассистент"
        data-testid="ai-drawer"
        className="relative z-10 flex h-full w-full max-w-[400px] flex-col border-l border-slate-200 bg-white"
      >
        {/* Шапка */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                ИИ-энергоаудитор
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {messages.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearChat}
                aria-label="Очистить диалог"
                className="h-8 px-2 text-xs text-slate-500 hover:text-slate-900"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Очистить диалог
              </Button>
            ) : null}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setIsOpen(false)}
              aria-label="Закрыть панель ИИ"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </Button>
          </div>
        </div>

        {/* Контекст и режим работы */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <Badge variant="ai" data-testid="ai-context-chip" className="max-w-full truncate">
            Контекст: {displayedContextLabel}
          </Badge>

          <Badge
            variant={lastMode === "fallback" ? "warning" : "neutral"}
            data-testid="ai-mode-badge"
          >
            {lastMode === "fallback"
              ? "Автономный режим"
              : lastMode === "llm"
                ? "ИИ-модель"
                : "261-ФЗ / ИСО 50001"}
          </Badge>
        </div>

        {/* История диалога */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {messages.length === 0 ? (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-slate-900">
                <Bot className="h-4 w-4 text-indigo-600" strokeWidth={1.75} />
                <p className="text-sm font-semibold">
                  Контекстная помощь по энергоэффективности
                </p>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Задайте вопрос по текущему экрану — ответы опираются на реальные показания,
                ГСОП, выявленные аномалии и базу знаний (261-ФЗ, ГОСТ Р ИСО 50001).
              </p>

              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Быстрые вопросы
                </p>
                <div className="flex flex-col gap-1.5">
                  {quickPromptsToShow.slice(0, 3).map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => void sendQuestion(prompt)}
                      className="rounded-lg border border-indigo-200 bg-white px-3 py-2 text-left text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={cn(
                    "flex gap-2.5",
                    msg.role === "user" ? "justify-end" : "justify-start",
                  )}
                >
                  {msg.role === "assistant" ? (
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700">
                      <Bot className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </div>
                  ) : null}

                  <div
                    className={cn(
                      "max-w-[85%] rounded-xl px-3.5 py-2.5",
                      msg.role === "user"
                        ? "bg-indigo-600 text-xs leading-relaxed text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-900",
                    )}
                  >
                    {msg.role === "user" ? (
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <>
                        <SafeMarkdown content={msg.content} />
                        {msg.sources && msg.sources.length > 0 ? (
                          <div
                            data-testid="ai-message-sources"
                            className="mt-2.5 flex flex-wrap gap-1 border-t border-slate-200 pt-2"
                          >
                            {msg.sources.map((src) => (
                              <span
                                key={src}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600"
                              >
                                <BookOpen className="h-2.5 w-2.5 text-indigo-600" strokeWidth={1.75} />
                                {src}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>

                  {msg.role === "user" ? (
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                      <UserIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </div>
                  ) : null}
                </div>
              ))}

              {/* Кнопки последующих быстрых вопросов */}
              {!sending && quickPromptsToShow.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {quickPromptsToShow.slice(0, 3).map((prompt) => (
                    <button
                      key={`followup-${prompt}`}
                      type="button"
                      onClick={() => void sendQuestion(prompt)}
                      className="rounded-full border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-100"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          )}

          {sending ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500">
              <Sparkles className="h-4 w-4 animate-pulse text-indigo-600" strokeWidth={1.75} />
              <span>Анализирую данные и нормативы...</span>
            </div>
          ) : null}

          {errorText ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errorText}
            </div>
          ) : null}

          <div ref={messagesEndRef} />
        </div>

        {/* Поле ввода */}
        <form
          onSubmit={handleFormSubmit}
          className="shrink-0 border-t border-slate-200 bg-white p-3"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              aria-label="Вопрос ИИ-ассистенту"
              placeholder="Спросите про перерасход, поверку или меры 261-ФЗ..."
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendQuestion(inputValue);
                }
              }}
              className="min-h-[42px] flex-1 resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            />
            <Button
              type="submit"
              variant="ai"
              size="icon"
              disabled={sending || !inputValue.trim()}
              aria-label="Отправить сообщение"
              className="h-10 w-10 shrink-0"
            >
              <Send className="h-4 w-4" strokeWidth={1.75} />
            </Button>
          </div>
        </form>
      </aside>
    </div>
  );
}

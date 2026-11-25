import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AIDrawer } from "@/components/ai/AIDrawer";
import { ToastProvider } from "@/components/ui/toast";
import { AIProvider, useAI } from "@/context/AIContext";

function ContextTriggerHarness() {
  const { setScreenContext, setIsOpen, openWithPrompt } = useAI();

  React.useEffect(() => {
    setScreenContext({
      page: "office_detail",
      office_id: 14,
      region_id: 3,
      period: "2026-11",
      filters: { tab: "analytics" },
    });
  }, [setScreenContext]);

  return (
    <div>
      <button type="button" onClick={() => setIsOpen(true)}>
        Открыть ИИ
      </button>
      <button
        type="button"
        onClick={() => openWithPrompt("Разбери перерасход в этом отделении")}
      >
        Разобрать с ИИ
      </button>
    </div>
  );
}

describe("AIDrawer screen_context & sources (T-20)", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("sends screen_context in POST /api/v1/ai/chat and renders sources chips, markdown and context label", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          answer_md:
            "### Диагноз по ОПС\n- Зафиксирован **перетоп ИТП** (+32%)\n- Рекомендуется балансировка узла.",
          context_label: "ОПС №620014 (Екатеринбург)",
          sources: [
            "261-ФЗ ст. 13",
            "ГОСТ Р ИСО 50001 (EnPI/EnB)",
            "Мера: Балансировка ИТП",
          ],
          quick_prompts: ["Посчитай окупаемость ИТП"],
          mode: "llm",
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter initialEntries={["/offices/14"]}>
        <ToastProvider>
          <AIProvider>
            <ContextTriggerHarness />
            <AIDrawer />
          </AIProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Открыть ИИ/i }));

    expect(await screen.findByTestId("ai-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("ai-context-chip")).toHaveTextContent(
      /Контекст:\s*ОПС #14/i,
    );

    const input = screen.getByLabelText(/Вопрос ИИ-ассистенту/i);
    fireEvent.change(input, {
      target: { value: "Почему здесь перерасход?" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Отправить сообщение/i }),
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/ai/chat");
    expect(init.method).toBe("POST");

    const parsedBody = JSON.parse(String(init.body));
    expect(parsedBody.message).toBe("Почему здесь перерасход?");
    expect(parsedBody.screen_context).toEqual({
      page: "office_detail",
      office_id: 14,
      region_id: 3,
      period: "2026-11",
      filters: { tab: "analytics" },
    });

    expect(await screen.findByTestId("ai-context-chip")).toHaveTextContent(
      "Контекст: ОПС №620014 (Екатеринбург)",
    );
    expect(screen.getByTestId("ai-mode-badge")).toHaveTextContent("ИИ-модель");
    expect(screen.getByText("перетоп ИТП").tagName).toBe("STRONG");

    const sourcesBox = screen.getByTestId("ai-message-sources");
    expect(sourcesBox).toHaveTextContent("261-ФЗ ст. 13");
    expect(sourcesBox).toHaveTextContent("ГОСТ Р ИСО 50001 (EnPI/EnB)");
    expect(sourcesBox).toHaveTextContent("Мера: Балансировка ИТП");

    // Clear conversation
    fireEvent.click(screen.getByRole("button", { name: /Очистить диалог/i }));
    await waitFor(() => {
      expect(screen.queryByTestId("ai-message-sources")).not.toBeInTheDocument();
    });
  });

  it("auto-submits pendingPrompt and displays fallback mode badge", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          answer_md: "Рекомендация сформирована из базы знаний.",
          context_label: "ОПС №620014 (Екатеринбург)",
          sources: ["База знаний 261-ФЗ"],
          quick_prompts: [],
          mode: "fallback",
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter initialEntries={["/offices/14"]}>
        <ToastProvider>
          <AIProvider>
            <ContextTriggerHarness />
            <AIDrawer />
          </AIProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Разобрать с ИИ/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsedBody = JSON.parse(String(init.body));
    expect(parsedBody.message).toBe("Разбери перерасход в этом отделении");
    expect(parsedBody.screen_context.office_id).toBe(14);

    expect(await screen.findByTestId("ai-mode-badge")).toHaveTextContent(
      "Автономный режим",
    );
  });

  it("displays loading animation indicator while AI response is pending", async () => {
    let resolveFetch!: (value: Response) => void;
    const pendingPromise = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(pendingPromise));

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <ToastProvider>
          <AIProvider>
            <ContextTriggerHarness />
            <AIDrawer />
          </AIProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Разобрать с ИИ/i }));

    expect(await screen.findByTestId("ai-loading-indicator")).toHaveTextContent(
      "ИИ анализирует данные ОПС...",
    );

    resolveFetch(
      new Response(
        JSON.stringify({
          answer_md: "Готово.",
          context_label: "Сводный дашборд",
          sources: [],
          quick_prompts: [],
          mode: "llm",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await waitFor(() => {
      expect(screen.queryByTestId("ai-loading-indicator")).not.toBeInTheDocument();
    });

    // AIDrawer is non-modal: outer container allows click-through to map/sidebar
    expect(screen.getByTestId("ai-drawer-container").className).toContain(
      "pointer-events-none",
    );
    expect(screen.getByTestId("ai-drawer").className).toContain(
      "pointer-events-auto",
    );
  });
});

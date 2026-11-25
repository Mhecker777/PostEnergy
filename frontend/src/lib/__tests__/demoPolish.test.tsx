import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SafeMarkdown } from "@/components/ai/AIDrawer";
import { Topbar } from "@/components/layout/Topbar";
import { GlossaryTooltip } from "@/components/ui/GlossaryTooltip";
import { AIProvider } from "@/context/AIContext";
import * as officesApi from "@/api/offices";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: 1,
      email: "admin@post-energy.ru",
      full_name: "Админ",
      role: "admin",
      region_id: null,
      post_office_id: null,
      is_demo: true,
    },
    demoSwitch: vi.fn(),
  }),
}));

vi.mock("@/api/offices", async () => {
  const actual = await vi.importActual<typeof import("@/api/offices")>("@/api/offices");
  return {
    ...actual,
    fetchOffices: vi.fn(),
  };
});

describe("Demo Polish features", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders glossary tooltips on focus/hover for GSOP, EnPI, class and risk x1.5", () => {
    render(
      <div>
        <GlossaryTooltip term="gsop" />
        <GlossaryTooltip term="enpi" />
        <GlossaryTooltip term="efficiency_class" />
        <GlossaryTooltip term="risk_1_5" />
      </div>,
    );

    const gsopBtn = screen.getByRole("button", { name: /Справка: ГСОП/i });
    fireEvent.focus(gsopBtn);
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      /Градусо-сутки отопительного периода/i,
    );
    fireEvent.blur(gsopBtn);

    const enpiBtn = screen.getByRole("button", { name: /Справка: EnPI/i });
    fireEvent.mouseEnter(enpiBtn.parentElement!);
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      /Индекс энергоэффективности/i,
    );
  });

  it("opens Ctrl+K quick search modal in Topbar and redirects to /offices/{id} on Enter", async () => {
    vi.mocked(officesApi.fetchOffices).mockResolvedValue({
      items: [
        {
          id: 1,
          postal_code: "101000",
          name: "ОПС №101000 Главпочтамт",
          address: "г. Москва, ул. Мясницкая, д. 26",
          region_id: 1,
          region_name: "Москва и область",
          office_type_code: "flagship",
          heating_type: "central",
          lat: 55.7623,
          lon: 37.6383,
          area_m2: 290,
          floors: 2,
          monthly_visitors: 12400,
          efficiency_class: "D",
          status: "critical",
          is_safety_alert: false,
          open_anomalies_count: 1,
          cost_rub_month: 85000,
          cost_per_m2: 293,
          custom_fields: {},
        },
      ],
      total: 1,
    });

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AIProvider>
          <Topbar />
          <Routes>
            <Route path="/dashboard" element={<div>Dashboard View</div>} />
            <Route path="/offices/1" element={<div>Office 101000 Page</div>} />
          </Routes>
        </AIProvider>
      </MemoryRouter>,
    );

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });

    const input = await screen.findByPlaceholderText(
      "Введите индекс ОПС (например, 101000)",
    );
    fireEvent.change(input, { target: { value: "101000" } });

    await waitFor(() => {
      expect(officesApi.fetchOffices).toHaveBeenCalled();
    });

    fireEvent.submit(input.closest("form")!);

    expect(await screen.findByText("Office 101000 Page")).toBeInTheDocument();
  });

  it("renders SafeMarkdown italics (_text_ and *text*) and bullet lists cleanly", () => {
    const { container } = render(
      <SafeMarkdown
        content={"**Итог**\n- _Первый_ пункт\n- *Второй* пункт"}
      />,
    );

    const emTags = container.querySelectorAll("em");
    expect(emTags).toHaveLength(2);
    expect(emTags[0].textContent).toBe("Первый");
    expect(emTags[1].textContent).toBe("Второй");
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
  });

  it("renders 3-column GFM markdown tables, EnPI math formulas, and task lists", () => {
    const md = [
      "### Расчёт EnPI",
      "$$\\text{EnPI} = \\frac{E_{\\text{факт}}}{E_{\\text{база}}}$$",
      "Норма выполняется при $EnPI \\le 1.0$.",
      "| ОПС | Факт | Норма |",
      "| --- | --- | --- |",
      "| №101000 | 1200 | 1000 |",
      "| №125009 | 800 | 950 |",
      "- [x] Проверить ИТП",
      "- [ ] Настроить график",
    ].join("\n");

    const { container } = render(<SafeMarkdown content={md} />);

    const table = container.querySelector("table.markdown-table");
    expect(table).not.toBeNull();
    expect(table?.querySelectorAll("th")).toHaveLength(3);
    expect(table?.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(table?.querySelectorAll("td")).toHaveLength(6);

    expect(screen.getByTestId("ai-math-block")).toHaveTextContent(
      "EnPI = E_факт / E_база",
    );
    expect(screen.getByTestId("ai-inline-math")).toHaveTextContent("EnPI ≤ 1.0");
    expect(screen.getByText("Проверить ИТП")).toBeInTheDocument();
    expect(screen.getByText("Настроить график")).toBeInTheDocument();
  });

  it("strips \\left, \\right, \\qquad, \\max cleanly without <=ft corruption", () => {
    render(
      <SafeMarkdown
        content={"$$E = \\left( \\frac{Q}{S \\times \\text{ГСОП}} \\right) \\qquad \\max(a, b)$$"}
      />,
    );
    const block = screen.getByTestId("ai-math-block");
    expect(block.textContent).not.toContain("≤ft");
    expect(block.textContent).not.toContain("\\left");
    expect(block).toHaveTextContent("E = ( Q / (S × ГСОП) ) max(a, b)");
  });
});

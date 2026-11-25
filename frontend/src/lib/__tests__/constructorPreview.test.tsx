import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as adminApi from "@/api/admin";
import * as constructorApi from "@/api/constructor";
import { ToastProvider } from "@/components/ui/toast";
import { AIProvider } from "@/context/AIContext";
import { ConstructorPage, toSnakeKey } from "@/pages/ConstructorPage";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: 1,
      email: "admin@post-energy.ru",
      full_name: "Администратор",
      role: "admin" as const,
      region_id: null,
      post_office_id: null,
    },
    isLoading: false,
    isAuthenticated: true,
    login: vi.fn(),
    demoSwitch: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("@/api/constructor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/constructor")>();
  return {
    ...actual,
    fetchDictionaries: vi.fn(),
  };
});

vi.mock("@/api/admin", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/admin")>();
  return {
    ...actual,
    fetchConstructorFields: vi.fn(),
    createCustomFieldDef: vi.fn(),
  };
});

describe("ConstructorPage live preview & custom field creation (T-19)", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("transliterates Russian field labels into valid snake_case keys", () => {
    expect(toSnakeKey("Мощность завесы")).toBe("moshchnost_zavesy");
    expect(toSnakeKey("Тип остекления 2")).toBe("tip_ostekleniya_2");
  });

  it("renders live field preview dynamically across field types and creates custom field", async () => {
    vi.mocked(constructorApi.fetchDictionaries).mockResolvedValue([
      {
        id: 5,
        code: "glazing_type",
        name: "Тип остекления",
        description: null,
        is_system: false,
        created_at: "2026-11-01T10:00:00Z",
        items: [
          {
            id: 51,
            dictionary_id: 5,
            code: "pvc_double",
            label: "ПВХ двухкамерный",
            meta_json: {},
            is_active: true,
            sort_order: 10,
          },
        ],
      },
    ]);

    vi.mocked(adminApi.fetchConstructorFields).mockResolvedValue([]);
    vi.mocked(adminApi.createCustomFieldDef).mockResolvedValue({
      id: 90,
      entity_type: "post_office",
      field_key: "tip_ostekleniya",
      label: "Тип остекления фасада",
      field_type: "dictionary",
      dictionary_id: 5,
      unit: null,
      is_required: false,
      is_filterable: true,
      is_active: true,
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <AIProvider>
            <ConstructorPage />
          </AIProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const fieldsTabBtn = await screen.findByRole("button", {
      name: /Пользовательские поля/i,
    });
    fireEvent.click(fieldsTabBtn);

    const addFieldBtn = await screen.findByRole("button", {
      name: /Добавить параметр/i,
    });
    fireEvent.click(addFieldBtn);

    const previewBox = await screen.findByTestId("custom-field-live-preview");
    expect(previewBox).toHaveTextContent(/Live-превью поля в карточке/i);

    fireEvent.change(screen.getByLabelText(/Название поля в интерфейсе/i), {
      target: { value: "Тип остекления фасада" },
    });

    expect(previewBox).toHaveTextContent("Тип остекления фасада");
    expect(previewBox).toHaveTextContent("Фильтр реестра");

    // Switch field type to dictionary -> preview shows dictionary <option>
    fireEvent.change(screen.getByLabelText(/Тип поля/i), {
      target: { value: "dictionary" },
    });

    expect(previewBox).toHaveTextContent("ПВХ двухкамерный");

    // Save custom field
    fireEvent.click(screen.getByRole("button", { name: /Сохранить параметр/i }));

    await waitFor(() => {
      expect(adminApi.createCustomFieldDef).toHaveBeenCalledWith(
        expect.objectContaining({
          entity_type: "post_office",
          label: "Тип остекления фасада",
          field_key: "tip_ostekleniya_fasada",
          field_type: "dictionary",
          dictionary_id: 5,
          is_filterable: true,
        }),
      );
    });
  });
});

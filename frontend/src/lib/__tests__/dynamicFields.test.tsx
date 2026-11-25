import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DynamicFieldsRenderer } from "@/components/dynamic/DynamicFieldsRenderer";
import { DynamicFilterBar } from "@/components/dynamic/DynamicFilterBar";
import type { CustomFieldDefOut, DictionaryOut } from "@/types/domain";

const SAMPLE_DICTIONARIES: DictionaryOut[] = [
  {
    id: 10,
    code: "roof_type",
    name: "Тип кровли",
    description: null,
    is_system: false,
    created_at: "2026-11-24T00:00:00Z",
    items: [
      {
        id: 1,
        dictionary_id: 10,
        code: "metal",
        label: "Металлочерепица",
        meta_json: {},
        is_active: true,
        sort_order: 1,
      },
      {
        id: 2,
        dictionary_id: 10,
        code: "old_slate",
        label: "Архивный шифер",
        meta_json: {},
        is_active: false,
        sort_order: 2,
      },
    ],
  },
];

const SAMPLE_FIELDS: CustomFieldDefOut[] = [
  {
    id: 1,
    entity_type: "post_office",
    field_key: "note_text",
    label: "Примечание",
    field_type: "text",
    dictionary_id: null,
    unit: null,
    is_required: false,
    is_filterable: false,
    is_active: true,
  },
  {
    id: 2,
    entity_type: "post_office",
    field_key: "renovation_year",
    label: "Год ремонта",
    field_type: "number",
    dictionary_id: null,
    unit: "г.",
    is_required: true,
    is_filterable: true,
    is_active: true,
  },
  {
    id: 3,
    entity_type: "post_office",
    field_key: "audit_date",
    label: "Дата аудита",
    field_type: "date",
    dictionary_id: null,
    unit: null,
    is_required: false,
    is_filterable: false,
    is_active: true,
  },
  {
    id: 4,
    entity_type: "post_office",
    field_key: "has_led",
    label: "LED-освещение",
    field_type: "boolean",
    dictionary_id: null,
    unit: null,
    is_required: false,
    is_filterable: true,
    is_active: true,
  },
  {
    id: 5,
    entity_type: "post_office",
    field_key: "roof",
    label: "Кровля",
    field_type: "dictionary",
    dictionary_id: 10,
    unit: null,
    is_required: false,
    is_filterable: true,
    is_active: true,
  },
];

describe("DynamicFieldsRenderer.tsx — all 5 field types", () => {
  it("renders all 5 types in view mode with Russian formatting", () => {
    render(
      <DynamicFieldsRenderer
        fields={SAMPLE_FIELDS}
        dictionaries={SAMPLE_DICTIONARIES}
        mode="view"
        values={{
          note_text: "Установлен ИТП",
          renovation_year: 2023,
          audit_date: "2026-11-15",
          has_led: true,
          roof: "metal",
        }}
      />,
    );

    expect(screen.getByText("Установлен ИТП")).toBeInTheDocument();
    expect(screen.getByText("2 023 г.")).toBeInTheDocument();
    expect(screen.getByText("15.11.2026")).toBeInTheDocument();
    expect(screen.getByText("Да")).toBeInTheDocument();
    expect(screen.getByText("Металлочерепица")).toBeInTheDocument();
  });

  it("renders and emits changes for all 5 types in edit mode", () => {
    const onChange = vi.fn();
    render(
      <DynamicFieldsRenderer
        fields={SAMPLE_FIELDS}
        dictionaries={SAMPLE_DICTIONARIES}
        mode="edit"
        values={{
          note_text: "",
          renovation_year: 2020,
          audit_date: "",
          has_led: false,
          roof: "",
        }}
        onChange={onChange}
      />,
    );

    fireEvent.change(screen.getByLabelText("Примечание"), {
      target: { value: "Новый щит" },
    });
    expect(onChange).toHaveBeenCalledWith("note_text", "Новый щит");

    fireEvent.change(screen.getByLabelText(/Год ремонта/), {
      target: { value: "2024" },
    });
    expect(onChange).toHaveBeenCalledWith("renovation_year", 2024);

    fireEvent.change(screen.getByLabelText("Дата аудита"), {
      target: { value: "2026-11-24" },
    });
    expect(onChange).toHaveBeenCalledWith("audit_date", "2026-11-24");

    fireEvent.click(screen.getByLabelText("LED-освещение"));
    expect(onChange).toHaveBeenCalledWith("has_led", true);

    const roofSelect = screen.getByLabelText("Кровля");
    expect(screen.queryByText("Архивный шифер")).not.toBeInTheDocument();
    fireEvent.change(roofSelect, { target: { value: "metal" } });
    expect(onChange).toHaveBeenCalledWith("roof", "metal");
  });
});

describe("DynamicFilterBar.tsx", () => {
  it("renders only is_filterable active fields and updates filter state", () => {
    const onChange = vi.fn();
    render(
      <DynamicFilterBar
        fields={SAMPLE_FIELDS}
        dictionaries={SAMPLE_DICTIONARIES}
        values={{}}
        onChange={onChange}
      />,
    );

    expect(screen.queryByLabelText("Примечание")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Дата аудита")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("LED-освещение"), {
      target: { value: "true" },
    });
    expect(onChange).toHaveBeenCalledWith("has_led", "true");
  });
});

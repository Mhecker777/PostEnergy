import { Input } from "@/components/ui/input";
import { formatDate, formatNum } from "@/lib/format";
import type {
  CustomFieldDefOut,
  CustomFieldValue,
  DictionaryOut,
} from "@/types/domain";

interface DynamicFieldsRendererProps {
  fields: readonly CustomFieldDefOut[];
  dictionaries: readonly DictionaryOut[];
  values: Record<string, CustomFieldValue>;
  mode?: "view" | "edit";
  onChange?: (fieldKey: string, value: CustomFieldValue) => void;
}

function isYearCustomField(field: CustomFieldDefOut): boolean {
  return (
    field.field_key.toLowerCase().includes("year") ||
    field.unit?.trim() === "г." ||
    /год/i.test(field.label)
  );
}

export function DynamicFieldsRenderer({
  fields,
  dictionaries,
  values,
  mode = "view",
  onChange,
}: DynamicFieldsRendererProps) {
  const activeFields = fields.filter((f) => f.is_active);

  if (activeFields.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        Дополнительные параметры конструктора не настроены.
      </p>
    );
  }

  const dictById = new Map<number, DictionaryOut>(
    dictionaries.map((d) => [d.id, d]),
  );

  if (mode === "view") {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {activeFields.map((field) => {
          const rawVal = values[field.field_key];
          let displayValue = "—";
          if (field.field_type === "boolean") {
            if (typeof rawVal === "boolean") {
              displayValue = rawVal ? "Да" : "Нет";
            }
          } else if (field.field_type === "date") {
            displayValue = formatDate(
              typeof rawVal === "string" ? rawVal : null,
            );
          } else if (field.field_type === "number") {
            if (typeof rawVal === "number") {
              const formatted = formatNum(rawVal, 2, {
                disableGrouping: isYearCustomField(field),
              });
              displayValue = field.unit ? `${formatted} ${field.unit}` : formatted;
            }
          } else if (field.field_type === "dictionary") {
            const dict =
              field.dictionary_id !== null
                ? dictById.get(field.dictionary_id)
                : undefined;
            const matched = dict?.items.find((item) => item.code === rawVal);
            displayValue = matched
              ? matched.label
              : typeof rawVal === "string" && rawVal
                ? rawVal
                : "—";
          } else if (rawVal !== null && rawVal !== undefined && rawVal !== "") {
            displayValue = String(rawVal);
          }

          return (
            <div
              key={field.field_key}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
            >
              <p className="text-xs text-slate-500">{field.label}</p>
              <p className="mt-0.5 text-sm font-medium tabular-nums text-slate-900">
                {displayValue}
              </p>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {activeFields.map((field) => {
        const inputId = `cf-${field.field_key}`;
        const rawVal = values[field.field_key];

        if (field.field_type === "boolean") {
          return (
            <label
              key={field.field_key}
              htmlFor={inputId}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5"
            >
              <span className="text-sm font-medium text-slate-800">
                {field.label}
                {field.is_required ? (
                  <span className="ml-1 text-red-600">*</span>
                ) : null}
              </span>
              <input
                id={inputId}
                type="checkbox"
                checked={Boolean(rawVal)}
                onChange={(e) => onChange?.(field.field_key, e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
            </label>
          );
        }

        if (field.field_type === "dictionary") {
          const dict =
            field.dictionary_id !== null
              ? dictById.get(field.dictionary_id)
              : undefined;
          const activeItems = (dict?.items ?? []).filter((item) => item.is_active);
          return (
            <div key={field.field_key} className="space-y-1.5">
              <label
                htmlFor={inputId}
                className="text-xs font-medium text-slate-700"
              >
                {field.label}
                {field.is_required ? (
                  <span className="ml-1 text-red-600">*</span>
                ) : null}
              </label>
              <select
                id={inputId}
                value={typeof rawVal === "string" ? rawVal : ""}
                required={field.is_required}
                onChange={(e) =>
                  onChange?.(field.field_key, e.target.value || null)
                }
                className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Выберите значение...</option>
                {activeItems.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          );
        }

        if (field.field_type === "number") {
          return (
            <div key={field.field_key} className="space-y-1.5">
              <label
                htmlFor={inputId}
                className="text-xs font-medium text-slate-700"
              >
                {field.label}
                {field.unit ? ` (${field.unit})` : ""}
                {field.is_required ? (
                  <span className="ml-1 text-red-600">*</span>
                ) : null}
              </label>
              <Input
                id={inputId}
                type="number"
                step="any"
                required={field.is_required}
                value={
                  typeof rawVal === "number" || typeof rawVal === "string"
                    ? String(rawVal)
                    : ""
                }
                onChange={(e) => {
                  const val = e.target.value;
                  onChange?.(
                    field.field_key,
                    val === "" ? null : Number(val),
                  );
                }}
              />
            </div>
          );
        }

        if (field.field_type === "date") {
          return (
            <div key={field.field_key} className="space-y-1.5">
              <label
                htmlFor={inputId}
                className="text-xs font-medium text-slate-700"
              >
                {field.label}
                {field.is_required ? (
                  <span className="ml-1 text-red-600">*</span>
                ) : null}
              </label>
              <Input
                id={inputId}
                type="date"
                required={field.is_required}
                value={typeof rawVal === "string" ? rawVal : ""}
                onChange={(e) =>
                  onChange?.(field.field_key, e.target.value || null)
                }
              />
            </div>
          );
        }

        return (
          <div key={field.field_key} className="space-y-1.5">
            <label
              htmlFor={inputId}
              className="text-xs font-medium text-slate-700"
            >
              {field.label}
              {field.is_required ? (
                <span className="ml-1 text-red-600">*</span>
              ) : null}
            </label>
            <Input
              id={inputId}
              type="text"
              required={field.is_required}
              value={typeof rawVal === "string" ? rawVal : ""}
              onChange={(e) =>
                onChange?.(field.field_key, e.target.value || null)
              }
            />
          </div>
        );
      })}
    </div>
  );
}

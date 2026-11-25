import { Input } from "@/components/ui/input";
import type { CustomFieldDefOut, DictionaryOut } from "@/types/domain";

interface DynamicFilterBarProps {
  fields: readonly CustomFieldDefOut[];
  dictionaries: readonly DictionaryOut[];
  values: Record<string, string>;
  onChange: (fieldKey: string, value: string) => void;
}

export function DynamicFilterBar({
  fields,
  dictionaries,
  values,
  onChange,
}: DynamicFilterBarProps) {
  const filterableFields = fields.filter((f) => f.is_active && f.is_filterable);
  if (filterableFields.length === 0) {
    return null;
  }

  const dictById = new Map<number, DictionaryOut>(
    dictionaries.map((d) => [d.id, d]),
  );

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
      <span className="text-xs font-medium text-slate-500">
        Параметры конструктора:
      </span>
      {filterableFields.map((field) => {
        const currentVal = values[field.field_key] ?? "";

        if (field.field_type === "boolean") {
          return (
            <select
              key={field.field_key}
              aria-label={field.label}
              value={currentVal}
              onChange={(e) => onChange(field.field_key, e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">{field.label}: все</option>
              <option value="true">{field.label}: Да</option>
              <option value="false">{field.label}: Нет</option>
            </select>
          );
        }

        if (field.field_type === "dictionary") {
          const dict =
            field.dictionary_id !== null
              ? dictById.get(field.dictionary_id)
              : undefined;
          const activeItems = (dict?.items ?? []).filter((item) => item.is_active);
          return (
            <select
              key={field.field_key}
              aria-label={field.label}
              value={currentVal}
              onChange={(e) => onChange(field.field_key, e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">{field.label}: все</option>
              {activeItems.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          );
        }

        return (
          <Input
            key={field.field_key}
            aria-label={field.label}
            type={
              field.field_type === "number"
                ? "number"
                : field.field_type === "date"
                  ? "date"
                  : "text"
            }
            placeholder={field.label}
            value={currentVal}
            onChange={(e) => onChange(field.field_key, e.target.value)}
            className="h-8 w-44 text-xs"
          />
        );
      })}
    </div>
  );
}

import * as React from "react";
import {
  Archive,
  BookOpen,
  Plus,
  RotateCcw,
  Sliders,
  X,
} from "lucide-react";

import {
  createCustomFieldDef,
  createDictionary,
  createDictionaryItem,
  fetchConstructorFields,
  updateCustomFieldDef,
  updateDictionaryItem,
} from "@/api/admin";
import { fetchDictionaries } from "@/api/constructor";
import { DynamicFieldsRenderer } from "@/components/dynamic/DynamicFieldsRenderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import {
  CUSTOM_FIELD_TYPE_LABELS,
  getLabel,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type {
  CustomFieldDefOut,
  CustomFieldType,
  CustomFieldValue,
  DictionaryItemOut,
  DictionaryOut,
  EntityType,
} from "@/types/domain";

type ConstructorTab = "dictionaries" | "fields";

const ENTITY_OPTIONS: readonly { value: EntityType; label: string }[] = [
  { value: "post_office", label: "Отделение" },
  { value: "equipment", label: "Оборудование" },
  { value: "maintenance_task", label: "Работа" },
];

const FIELD_TYPES: readonly CustomFieldType[] = [
  "text",
  "number",
  "date",
  "boolean",
  "dictionary",
];

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

export function toSnakeKey(label: string): string {
  const lower = label.trim().toLowerCase();
  let translit = "";
  for (const ch of lower) {
    if (ch in CYRILLIC_TO_LATIN) {
      translit += CYRILLIC_TO_LATIN[ch];
    } else if (/[a-z0-9]/.test(ch)) {
      translit += ch;
    } else {
      translit += "_";
    }
  }
  const normalized = translit.replace(/_+/g, "_").replace(/^_+|_+$/g, "");
  if (!normalized) {
    return "custom_field";
  }
  return /^[a-z]/.test(normalized) ? normalized.slice(0, 48) : `f_${normalized.slice(0, 46)}`;
}

export function ConstructorPage() {
  const { period, setScreenContext } = useAI();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = React.useState<ConstructorTab>("dictionaries");
  const [entityType, setEntityType] = React.useState<EntityType>("post_office");

  const [dictionaries, setDictionaries] = React.useState<DictionaryOut[]>([]);
  const [selectedDictId, setSelectedDictId] = React.useState<number | null>(null);
  const [fields, setFields] = React.useState<CustomFieldDefOut[]>([]);
  const [loading, setLoading] = React.useState<boolean>(true);

  // New dictionary modal
  const [newDictOpen, setNewDictOpen] = React.useState(false);
  const [newDictName, setNewDictName] = React.useState("");
  const [newDictCode, setNewDictCode] = React.useState("");
  const [newDictDesc, setNewDictDesc] = React.useState("");
  const [creatingDict, setCreatingDict] = React.useState(false);

  // New dictionary item form
  const [newItemLabel, setNewItemLabel] = React.useState("");
  const [newItemCode, setNewItemCode] = React.useState("");
  const [creatingItem, setCreatingItem] = React.useState(false);

  // New custom field modal
  const [newFieldOpen, setNewFieldOpen] = React.useState(false);
  const [fieldLabel, setFieldLabel] = React.useState("");
  const [fieldKey, setFieldKey] = React.useState("");
  const [fieldKeyTouched, setFieldKeyTouched] = React.useState(false);
  const [fieldType, setFieldType] = React.useState<CustomFieldType>("text");
  const [fieldDictId, setFieldDictId] = React.useState<number | null>(null);
  const [fieldUnit, setFieldUnit] = React.useState("");
  const [fieldRequired, setFieldRequired] = React.useState(false);
  const [fieldFilterable, setFieldFilterable] = React.useState(true);
  const [previewSampleValue, setPreviewSampleValue] =
    React.useState<CustomFieldValue>("");
  const [creatingField, setCreatingField] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [dictsRes, fieldsRes] = await Promise.all([
        fetchDictionaries(),
        fetchConstructorFields(entityType, true),
      ]);
      setDictionaries(dictsRes);
      setFields(fieldsRes);
      if (dictsRes.length > 0) {
        setSelectedDictId((prev) =>
          prev && dictsRes.some((d) => d.id === prev) ? prev : dictsRes[0].id,
        );
        setFieldDictId((prev) =>
          prev && dictsRes.some((d) => d.id === prev) ? prev : dictsRes[0].id,
        );
      }
    } catch {
      // Toast показан через apiClient
    } finally {
      setLoading(false);
    }
  }, [entityType]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  React.useEffect(() => {
    setScreenContext({
      page: "constructor",
      period,
      filters: { activeTab, entityType },
    });
  }, [activeTab, entityType, period, setScreenContext]);

  const selectedDictionary = React.useMemo(
    () => dictionaries.find((d) => d.id === selectedDictId) ?? null,
    [dictionaries, selectedDictId],
  );

  const dictById = React.useMemo(
    () => new Map<number, DictionaryOut>(dictionaries.map((d) => [d.id, d])),
    [dictionaries],
  );

  const previewFieldDef = React.useMemo<CustomFieldDefOut>(
    () => ({
      id: -1,
      entity_type: entityType,
      field_key: fieldKey.trim() || "preview_field",
      label: fieldLabel.trim() || "Название нового параметра",
      field_type: fieldType,
      dictionary_id: fieldType === "dictionary" ? fieldDictId : null,
      unit: fieldUnit.trim() || null,
      is_required: fieldRequired,
      is_filterable: fieldFilterable,
      is_active: true,
    }),
    [
      entityType,
      fieldDictId,
      fieldFilterable,
      fieldKey,
      fieldLabel,
      fieldRequired,
      fieldType,
      fieldUnit,
    ],
  );

  const handleCreateDictionary = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newDictName.trim()) {
      return;
    }
    const code = newDictCode.trim() || toSnakeKey(newDictName);
    setCreatingDict(true);
    try {
      const created = await createDictionary({
        code,
        name: newDictName.trim(),
        description: newDictDesc.trim() || null,
      });
      setDictionaries((prev) => [...prev, created]);
      setSelectedDictId(created.id);
      setNewDictOpen(false);
      setNewDictName("");
      setNewDictCode("");
      setNewDictDesc("");
      showToast({
        title: "Справочник создан",
        description: created.name,
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setCreatingDict(false);
    }
  };

  const handleAddDictionaryItem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedDictionary || !newItemLabel.trim()) {
      return;
    }
    const code = newItemCode.trim() || toSnakeKey(newItemLabel);
    setCreatingItem(true);
    try {
      const created = await createDictionaryItem(selectedDictionary.id, {
        code,
        label: newItemLabel.trim(),
        sort_order: (selectedDictionary.items.length + 1) * 10,
      });
      setDictionaries((prev) =>
        prev.map((d) =>
          d.id === selectedDictionary.id
            ? { ...d, items: [...d.items, created] }
            : d,
        ),
      );
      setNewItemLabel("");
      setNewItemCode("");
      showToast({
        title: "Элемент добавлен в справочник",
        description: created.label,
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setCreatingItem(false);
    }
  };

  const handleToggleItemArchive = async (item: DictionaryItemOut) => {
    try {
      const updated = await updateDictionaryItem(item.id, {
        is_active: !item.is_active,
      });
      setDictionaries((prev) =>
        prev.map((d) =>
          d.id === updated.dictionary_id
            ? {
                ...d,
                items: d.items.map((it) => (it.id === updated.id ? updated : it)),
              }
            : d,
        ),
      );
      showToast({
        title: updated.is_active ? "Элемент восстановлен" : "Элемент архивирован",
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    }
  };

  const handleCreateCustomField = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!fieldLabel.trim()) {
      return;
    }
    const key = fieldKey.trim() || toSnakeKey(fieldLabel);
    setCreatingField(true);
    try {
      const created = await createCustomFieldDef({
        entity_type: entityType,
        field_key: key,
        label: fieldLabel.trim(),
        field_type: fieldType,
        dictionary_id: fieldType === "dictionary" ? fieldDictId : null,
        unit: fieldUnit.trim() || null,
        is_required: fieldRequired,
        is_filterable: fieldFilterable,
      });
      setFields((prev) => [...prev, created]);
      setNewFieldOpen(false);
      setFieldLabel("");
      setFieldKey("");
      setFieldKeyTouched(false);
      setFieldType("text");
      setFieldUnit("");
      setFieldRequired(false);
      setFieldFilterable(true);
      setPreviewSampleValue("");
      showToast({
        title: "Пользовательское поле создано",
        description: `Поле «${created.label}» сразу доступно в карточке и фильтрах.`,
        variant: "success",
      });
    } catch {
      // Toast показан через apiClient
    } finally {
      setCreatingField(false);
    }
  };

  const handleToggleFieldActive = async (field: CustomFieldDefOut) => {
    try {
      const updated = await updateCustomFieldDef(field.id, {
        is_active: !field.is_active,
      });
      setFields((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      showToast({
        title: updated.is_active ? "Поле активировано" : "Поле скрыто",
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
            No-code Конструктор
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Настройка справочников и пользовательских полей без доработок кода и перезапуска сервера.
          </p>
        </div>

        <div className="flex rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab("dictionaries")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "dictionaries"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <BookOpen className="h-4 w-4" strokeWidth={1.75} />
            Справочники
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("fields")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "fields"
                ? "bg-blue-700 text-white"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <Sliders className="h-4 w-4" strokeWidth={1.75} />
            Пользовательские поля
          </button>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-72 w-full rounded-xl" />
      ) : activeTab === "dictionaries" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Список справочников слева */}
          <Card className="lg:col-span-4">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <CardTitle>Справочники</CardTitle>
              <Button
                type="button"
                size="sm"
                onClick={() => setNewDictOpen(true)}
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                Новый справочник
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {dictionaries.map((dict) => (
                <button
                  key={dict.id}
                  type="button"
                  onClick={() => setSelectedDictId(dict.id)}
                  className={cn(
                    "flex w-full items-start justify-between gap-2 rounded-xl border p-3 text-left transition-colors",
                    selectedDictId === dict.id
                      ? "border-blue-600 bg-blue-50/70"
                      : "border-slate-200 bg-white hover:bg-slate-50",
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {dict.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {dict.code} · эл.: {dict.items.length}
                    </p>
                  </div>
                  {dict.is_system ? (
                    <Badge variant="info">Системный</Badge>
                  ) : null}
                </button>
              ))}
            </CardContent>
          </Card>

          {/* Элементы выбранного справочника справа */}
          <Card className="min-w-0 lg:col-span-8">
            <CardHeader>
              <CardTitle>
                {selectedDictionary
                  ? `Элементы справочника «${selectedDictionary.name}»`
                  : "Выберите справочник"}
              </CardTitle>
              {selectedDictionary?.description ? (
                <p className="text-sm text-slate-500">
                  {selectedDictionary.description}
                </p>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              {selectedDictionary ? (
                <>
                  <form
                    onSubmit={handleAddDictionaryItem}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-12"
                  >
                    <Input
                      type="text"
                      required
                      placeholder="Название элемента (например: ПВХ двухкамерный)"
                      value={newItemLabel}
                      onChange={(e) => setNewItemLabel(e.target.value)}
                      className="bg-white sm:col-span-6"
                    />
                    <Input
                      type="text"
                      placeholder="Код snake_case (авто)"
                      value={newItemCode}
                      onChange={(e) => setNewItemCode(e.target.value)}
                      className="bg-white font-mono text-xs sm:col-span-3"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={creatingItem}
                      className="h-9 sm:col-span-3"
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.75} />
                      Добавить
                    </Button>
                  </form>

                  <div className="w-full overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                        <tr>
                          <th className="whitespace-nowrap px-4 py-2.5">Название</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Код</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Статус</th>
                          <th className="whitespace-nowrap px-4 py-2.5 text-right">Действие</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {selectedDictionary.items.map((item) => (
                          <tr
                            key={item.id}
                            className={cn(!item.is_active && "bg-slate-50 opacity-60")}
                          >
                            <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900">
                              {item.label}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-500">
                              {item.code}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              <Badge
                                className="whitespace-nowrap"
                                variant={item.is_active ? "success" : "neutral"}
                              >
                                {item.is_active ? "Активен" : "В архиве"}
                              </Badge>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => void handleToggleItemArchive(item)}
                              >
                                {item.is_active ? (
                                  <>
                                    <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                                    Архивировать
                                  </>
                                ) : (
                                  <>
                                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                                    Восстановить
                                  </>
                                )}
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : (
        /* Вкладка 2: Пользовательские поля */
        <div className="min-w-0 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {ENTITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setEntityType(opt.value)}
                  className={cn(
                    "rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors",
                    entityType === opt.value
                      ? "border-blue-700 bg-blue-700 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Button type="button" onClick={() => setNewFieldOpen(true)}>
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              Добавить параметр
            </Button>
          </div>

          <div className="w-full overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                <tr>
                  <th className="whitespace-nowrap px-4 py-3">Название</th>
                  <th className="whitespace-nowrap px-4 py-3">Ключ (field_key)</th>
                  <th className="whitespace-nowrap px-4 py-3">Тип</th>
                  <th className="whitespace-nowrap px-4 py-3">Справочник / Ед.</th>
                  <th className="whitespace-nowrap px-4 py-3">В фильтрах</th>
                  <th className="whitespace-nowrap px-4 py-3">Статус</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Действие</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {fields.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-sm text-slate-500"
                    >
                      Для этой сущности пока нет пользовательских полей. Нажмите «Добавить параметр».
                    </td>
                  </tr>
                ) : (
                  fields.map((field) => (
                    <tr
                      key={field.id}
                      className={cn(!field.is_active && "bg-slate-50 opacity-65")}
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                        {field.label}
                        {field.is_required ? (
                          <span className="ml-1 text-red-600">*</span>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                        {field.field_key}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Badge className="whitespace-nowrap" variant="neutral">
                          {getLabel(
                            CUSTOM_FIELD_TYPE_LABELS,
                            field.field_type,
                            field.field_type,
                          )}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        {field.dictionary_id
                          ? dictById.get(field.dictionary_id)?.name ??
                            `Справочник #${field.dictionary_id}`
                          : field.unit || "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {field.is_filterable ? (
                          <Badge className="whitespace-nowrap" variant="info">
                            В реестре
                          </Badge>
                        ) : (
                          <span className="text-xs text-slate-400">Нет</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Badge
                          className="whitespace-nowrap"
                          variant={field.is_active ? "success" : "neutral"}
                        >
                          {field.is_active ? "Активно" : "Скрыто"}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleToggleFieldActive(field)}
                        >
                          {field.is_active ? "Скрыть" : "Включить"}
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Модальное окно создания справочника */}
      {newDictOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-dict-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 id="new-dict-title" className="text-lg font-semibold text-slate-900">
                Новый справочник
              </h2>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setNewDictOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <form onSubmit={handleCreateDictionary} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="dict-name-input"
                  className="block text-sm font-medium text-slate-700"
                >
                  Название справочника
                </label>
                <Input
                  id="dict-name-input"
                  type="text"
                  required
                  placeholder="Например: Тип остекления"
                  value={newDictName}
                  onChange={(e) => setNewDictName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="dict-code-input"
                  className="block text-sm font-medium text-slate-700"
                >
                  Системный код (snake_case, опционально)
                </label>
                <Input
                  id="dict-code-input"
                  type="text"
                  placeholder={newDictName ? toSnakeKey(newDictName) : "window_type"}
                  value={newDictCode}
                  onChange={(e) => setNewDictCode(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="dict-desc-input"
                  className="block text-sm font-medium text-slate-700"
                >
                  Описание
                </label>
                <Input
                  id="dict-desc-input"
                  type="text"
                  value={newDictDesc}
                  onChange={(e) => setNewDictDesc(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setNewDictOpen(false)}
                >
                  Отмена
                </Button>
                <Button type="submit" disabled={creatingDict}>
                  {creatingDict ? "Создание..." : "Создать"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Модальное окно создания параметра с live-превью справа (DESIGN_SYSTEM п.4) */}
      {newFieldOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-field-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h2
                id="new-field-title"
                className="text-lg font-semibold text-slate-900"
              >
                Добавить параметр конструктора
              </h2>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setNewFieldOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <form
              onSubmit={handleCreateCustomField}
              className="grid grid-cols-1 gap-6 lg:grid-cols-12"
            >
              {/* Форма параметров слева */}
              <div className="space-y-4 lg:col-span-7">
                <div className="space-y-1.5">
                  <label
                    htmlFor="cf-label-input"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Название поля в интерфейсе
                  </label>
                  <Input
                    id="cf-label-input"
                    type="text"
                    required
                    placeholder="Например: Мощность тепловой завесы"
                    value={fieldLabel}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFieldLabel(val);
                      if (!fieldKeyTouched) {
                        setFieldKey(toSnakeKey(val));
                      }
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cf-key-input"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Ключ (snake_case)
                    </label>
                    <Input
                      id="cf-key-input"
                      type="text"
                      required
                      placeholder="air_curtain_kw"
                      value={fieldKey}
                      onChange={(e) => {
                        setFieldKeyTouched(true);
                        setFieldKey(e.target.value);
                      }}
                      className="font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cf-type-select"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Тип поля
                    </label>
                    <select
                      id="cf-type-select"
                      value={fieldType}
                      onChange={(e) => {
                        const nextType = e.target.value as CustomFieldType;
                        setFieldType(nextType);
                        setPreviewSampleValue(nextType === "boolean" ? false : "");
                      }}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                    >
                      {FIELD_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {CUSTOM_FIELD_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {fieldType === "dictionary" ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cf-dict-select"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Связанный справочник
                    </label>
                    <select
                      id="cf-dict-select"
                      value={fieldDictId ?? ""}
                      onChange={(e) => setFieldDictId(Number(e.target.value))}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                    >
                      {dictionaries.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.items.filter((i) => i.is_active).length} эл.)
                        </option>
                      ))}
                    </select>
                  </div>
                ) : fieldType === "number" || fieldType === "text" ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cf-unit-input"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Единица измерения (опционально)
                    </label>
                    <Input
                      id="cf-unit-input"
                      type="text"
                      placeholder="кВт, м², шт., г."
                      value={fieldUnit}
                      onChange={(e) => setFieldUnit(e.target.value)}
                    />
                  </div>
                ) : null}

                <div className="space-y-2 pt-1">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={fieldFilterable}
                      onChange={(e) => setFieldFilterable(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>Показывать в фильтрах реестра</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={fieldRequired}
                      onChange={(e) => setFieldRequired(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>Обязательное поле при заполнении</span>
                  </label>
                </div>
              </div>

              {/* Live-превью поля справа */}
              <div className="space-y-3 lg:col-span-5">
                <div
                  data-testid="custom-field-live-preview"
                  className="rounded-xl border border-blue-200 bg-slate-50 p-4"
                >
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-blue-700">
                    Live-превью поля в карточке
                  </p>

                  <DynamicFieldsRenderer
                    fields={[previewFieldDef]}
                    dictionaries={dictionaries}
                    values={{ [previewFieldDef.field_key]: previewSampleValue }}
                    mode="edit"
                    onChange={(_k, val) => setPreviewSampleValue(val)}
                  />

                  <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-200 pt-3">
                    <Badge variant="neutral">
                      Сущность:{" "}
                      {ENTITY_OPTIONS.find((e) => e.value === entityType)?.label}
                    </Badge>
                    {fieldFilterable ? (
                      <Badge variant="info">Фильтр реестра</Badge>
                    ) : null}
                    {fieldRequired ? (
                      <Badge variant="warning">Обязательное</Badge>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 lg:col-span-12">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setNewFieldOpen(false)}
                >
                  Отмена
                </Button>
                <Button type="submit" disabled={creatingField}>
                  {creatingField ? "Сохранение..." : "Сохранить параметр"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

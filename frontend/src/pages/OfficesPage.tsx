import * as React from "react";
import { Download, Plus, Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { fetchCustomFields, fetchDictionaries } from "@/api/constructor";
import {
  createOffice,
  downloadOfficesXlsx,
  fetchOffices,
  fetchRegions,
} from "@/api/offices";
import { DynamicFieldsRenderer } from "@/components/dynamic/DynamicFieldsRenderer";
import { DynamicFilterBar } from "@/components/dynamic/DynamicFilterBar";
import { MiniLocationPicker } from "@/components/map/MiniLocationPicker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAI } from "@/context/AIContext";
import { useAuth } from "@/context/AuthContext";
import { formatNum, formatOfficeName, formatRub } from "@/lib/format";
import {
  EFFICIENCY_CLASS_BADGE_CLASSES,
  OFFICE_STATUS_LABELS,
  OFFICE_TYPE_LABELS,
  getLabel,
  type EfficiencyClass,
  type OfficeTypeCode,
} from "@/lib/labels";
import { cn } from "@/lib/utils";
import type {
  CustomFieldDefOut,
  CustomFieldValue,
  DictionaryOut,
  OfficeListItem,
  RegionSummary,
} from "@/types/domain";

const OFFICE_TYPES: readonly OfficeTypeCode[] = [
  "flagship",
  "urban",
  "suburban",
  "rural",
];

const EFFICIENCY_CLASSES: readonly EfficiencyClass[] = [
  "A++",
  "A+",
  "A",
  "B",
  "C",
  "D",
  "E",
];

export function OfficesPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { period, setScreenContext } = useAI();

  const [search, setSearch] = React.useState("");
  const [regionId, setRegionId] = React.useState<number | null>(null);
  const [officeTypeCode, setOfficeTypeCode] = React.useState("");
  const [efficiencyClass, setEfficiencyClass] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [customFilters, setCustomFilters] = React.useState<Record<string, string>>(
    {},
  );

  const [regions, setRegions] = React.useState<RegionSummary[]>([]);
  const [customDefs, setCustomDefs] = React.useState<CustomFieldDefOut[]>([]);
  const [dictionaries, setDictionaries] = React.useState<DictionaryOut[]>([]);
  const [items, setItems] = React.useState<OfficeListItem[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);

  const [isCreateOpen, setIsCreateOpen] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [newPostalCode, setNewPostalCode] = React.useState("");
  const [newName, setNewName] = React.useState("");
  const [newRegionId, setNewRegionId] = React.useState<number>(1);
  const [newTypeCode, setNewTypeCode] = React.useState<OfficeTypeCode>("urban");
  const [newAddress, setNewAddress] = React.useState("");
  const [newArea, setNewArea] = React.useState("110");
  const [newFloors, setNewFloors] = React.useState("1");
  const [newVisitors, setNewVisitors] = React.useState("4000");
  const [newSchedule, setNewSchedule] = React.useState("Пн-Сб 08:00-20:00");
  const [newHeating, setNewHeating] = React.useState<
    "central" | "gas_boiler" | "electric"
  >("central");
  const [newLat, setNewLat] = React.useState(55.7558);
  const [newLon, setNewLon] = React.useState(37.6173);
  const [newCustomFields, setNewCustomFields] = React.useState<
    Record<string, CustomFieldValue>
  >({});

  React.useEffect(() => {
    Promise.all([
      fetchRegions(),
      fetchCustomFields("post_office"),
      fetchDictionaries(),
    ])
      .then(([regionsRes, fieldsRes, dictsRes]) => {
        setRegions(regionsRes);
        if (regionsRes.length > 0) {
          const initialRegion =
            user?.region_id ?? regionsRes[0].id;
          setNewRegionId(initialRegion);
        }
        setCustomDefs(fieldsRes);
        setDictionaries(dictsRes);
      })
      .catch(() => {
        // Ошибка показана в Toast
      });
  }, [user?.region_id]);

  const loadOffices = React.useCallback(() => {
    setLoading(true);
    fetchOffices({
      search,
      region_id: regionId,
      office_type_code: officeTypeCode || undefined,
      efficiency_class: efficiencyClass || undefined,
      status: statusFilter || undefined,
      customFilters,
      limit: 100,
    })
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
      })
      .catch(() => {
        // Ошибка показана в Toast
      })
      .finally(() => setLoading(false));
  }, [
    search,
    regionId,
    officeTypeCode,
    efficiencyClass,
    statusFilter,
    customFilters,
  ]);

  React.useEffect(() => {
    loadOffices();
  }, [loadOffices]);

  React.useEffect(() => {
    setScreenContext({
      page: "offices",
      region_id: regionId,
      period,
      filters: {
        search: search || undefined,
        office_type_code: officeTypeCode || undefined,
        efficiency_class: efficiencyClass || undefined,
        status: statusFilter || undefined,
        ...customFilters,
      },
    });
  }, [
    period,
    regionId,
    search,
    officeTypeCode,
    efficiencyClass,
    statusFilter,
    customFilters,
    setScreenContext,
  ]);

  const canCreate = user?.role === "admin" || user?.role === "regional";

  const handleCreateSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await createOffice({
        postal_code: newPostalCode.trim(),
        name: newName.trim(),
        region_id: newRegionId,
        office_type_code: newTypeCode,
        address: newAddress.trim(),
        lat: newLat,
        lon: newLon,
        area_m2: Number(newArea),
        floors: Number(newFloors),
        work_schedule: newSchedule.trim(),
        monthly_visitors: Number(newVisitors),
        heating_type: newHeating,
        custom_fields: newCustomFields,
      });
      showToast({
        title: "Отделение добавлено",
        description: `ОПС №${created.postal_code} успешно создано`,
        variant: "success",
      });
      setIsCreateOpen(false);
      loadOffices();
    } catch {
      // Toast показан через api/client.ts
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            Реестр отделений почтовой связи
          </h2>
          <p className="mt-1 text-sm tabular-nums text-slate-500">
            Найдено отделений: {total}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              void downloadOfficesXlsx({
                search,
                region_id: regionId,
                office_type_code: officeTypeCode || undefined,
                efficiency_class: efficiencyClass || undefined,
                status: statusFilter || undefined,
                customFilters,
              })
            }
          >
            <Download className="h-4 w-4" strokeWidth={1.75} />
            <span>Экспорт .xlsx</span>
          </Button>

          {canCreate ? (
            <Button type="button" onClick={() => setIsCreateOpen(true)}>
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              <span>Новое отделение</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Filters bar */}
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
              strokeWidth={1.75}
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по индексу, названию или адресу..."
              className="pl-9"
            />
          </div>

          <select
            aria-label="Регион"
            value={regionId === null ? "" : String(regionId)}
            onChange={(e) =>
              setRegionId(e.target.value ? Number(e.target.value) : null)
            }
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Все регионы</option>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Тип ОПС"
            value={officeTypeCode}
            onChange={(e) => setOfficeTypeCode(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Все типы</option>
            {OFFICE_TYPES.map((t) => (
              <option key={t} value={t}>
                {OFFICE_TYPE_LABELS[t]}
              </option>
            ))}
          </select>

          <select
            aria-label="Класс"
            value={efficiencyClass}
            onChange={(e) => setEfficiencyClass(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Все классы</option>
            {EFFICIENCY_CLASSES.map((c) => (
              <option key={c} value={c}>
                Класс {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Статус"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Все статусы</option>
            <option value="ok">Норма</option>
            <option value="warning">Внимание</option>
            <option value="critical">Аномалия</option>
          </select>
        </div>

        <DynamicFilterBar
          fields={customDefs}
          dictionaries={dictionaries}
          values={customFilters}
          onChange={(key, val) =>
            setCustomFilters((prev) => ({ ...prev, [key]: val }))
          }
        />
      </Card>

      {/* Table (<= 7 columns, tabular-nums) */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Отделения по заданным фильтрам не найдены.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                  <th className="px-4 py-3">Отделение</th>
                  <th className="px-4 py-3">Регион и тип</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Площадь</th>
                  <th className="whitespace-nowrap px-4 py-3">Класс</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Затраты/мес</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">₽/м²</th>
                  <th className="whitespace-nowrap px-4 py-3">Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((office) => (
                  <tr
                    key={office.id}
                    onClick={() => navigate(`/offices/${office.id}`)}
                    className="cursor-pointer transition-colors hover:bg-slate-50"
                  >
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {formatOfficeName(office.name, office.postal_code)}
                      </p>
                      <p className="text-xs text-slate-500">
                        Индекс {office.postal_code} · {office.address}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-800">{office.region_name}</p>
                      <p className="text-xs text-slate-500">
                        {getLabel(
                          OFFICE_TYPE_LABELS,
                          office.office_type_code,
                          office.office_type_code,
                        )}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatNum(office.area_m2, 0)} м²
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={cn(
                          "inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums",
                          EFFICIENCY_CLASS_BADGE_CLASSES[
                            office.efficiency_class as EfficiencyClass
                          ] ?? "border border-slate-200 bg-slate-100 text-slate-700",
                        )}
                      >
                        {office.efficiency_class}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatRub(office.cost_rub_month)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatNum(office.cost_per_m2, 0)} ₽/м²
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <Badge
                        className="whitespace-nowrap"
                        variant={
                          office.status === "critical"
                            ? "danger"
                            : office.status === "warning"
                              ? "warning"
                              : "success"
                        }
                      >
                        {getLabel(OFFICE_STATUS_LABELS, office.status)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create Office Modal */}
      {isCreateOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Добавление нового ОПС
              </h3>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Почтовый индекс *
                  </label>
                  <Input
                    required
                    value={newPostalCode}
                    onChange={(e) => setNewPostalCode(e.target.value)}
                    placeholder="109000"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Наименование ОПС *
                  </label>
                  <Input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="ОПС №109000 Таганское"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Регион *
                  </label>
                  <select
                    value={newRegionId}
                    onChange={(e) => setNewRegionId(Number(e.target.value))}
                    className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  >
                    {regions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Тип отделения *
                  </label>
                  <select
                    value={newTypeCode}
                    onChange={(e) =>
                      setNewTypeCode(e.target.value as OfficeTypeCode)
                    }
                    className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  >
                    {OFFICE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {OFFICE_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-medium text-slate-700">
                    Адрес *
                  </label>
                  <Input
                    required
                    value={newAddress}
                    onChange={(e) => setNewAddress(e.target.value)}
                    placeholder="г. Москва, ул. Таганская, д. 15"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Площадь (м²) *
                  </label>
                  <Input
                    required
                    type="number"
                    min="1"
                    step="0.1"
                    value={newArea}
                    onChange={(e) => setNewArea(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Посетителей в месяц *
                  </label>
                  <Input
                    required
                    type="number"
                    min="0"
                    value={newVisitors}
                    onChange={(e) => setNewVisitors(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Этажность *
                  </label>
                  <Input
                    required
                    type="number"
                    min="1"
                    value={newFloors}
                    onChange={(e) => setNewFloors(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Тип отопления *
                  </label>
                  <select
                    value={newHeating}
                    onChange={(e) =>
                      setNewHeating(
                        e.target.value as "central" | "gas_boiler" | "electric",
                      )
                    }
                    className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="central">Центральное отопление</option>
                    <option value="gas_boiler">Автономный газовый котёл</option>
                    <option value="electric">Электроотопление</option>
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-medium text-slate-700">
                    График работы *
                  </label>
                  <Input
                    required
                    value={newSchedule}
                    onChange={(e) => setNewSchedule(e.target.value)}
                  />
                </div>
              </div>

              <MiniLocationPicker
                lat={newLat}
                lon={newLon}
                onChange={(lat, lon) => {
                  setNewLat(lat);
                  setNewLon(lon);
                }}
              />

              <div className="space-y-2 border-t border-slate-200 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Поля конструктора
                </p>
                <DynamicFieldsRenderer
                  fields={customDefs}
                  dictionaries={dictionaries}
                  values={newCustomFields}
                  mode="edit"
                  onChange={(k, v) =>
                    setNewCustomFields((prev) => ({ ...prev, [k]: v }))
                  }
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsCreateOpen(false)}
                >
                  Отмена
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? "Сохранение..." : "Создать ОПС"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

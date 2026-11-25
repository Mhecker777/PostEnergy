import * as React from "react";
import { Check, Copy, Download, KeyRound, Plus, Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { fetchCustomFields, fetchDictionaries } from "@/api/constructor";
import {
  createOffice,
  createOfficeStaff,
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
  MeterCreatePayload,
  OfficeListItem,
  OfficeStaffCredentialsOut,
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
  const [newManagerName, setNewManagerName] = React.useState("");
  const [newEngineerName, setNewEngineerName] = React.useState("");
  const [newLat, setNewLat] = React.useState(55.7558);
  const [newLon, setNewLon] = React.useState(37.6173);
  const [newCustomFields, setNewCustomFields] = React.useState<
    Record<string, CustomFieldValue>
  >({});

  // Начальные приборы учёта при создании ОПС
  const [enableElectricityMeter, setEnableElectricityMeter] = React.useState(true);
  const [enableWaterMeter, setEnableWaterMeter] = React.useState(true);
  const [enableHeatingMeter, setEnableHeatingMeter] = React.useState(true);
  const [nextVerifDate, setNextVerifDate] = React.useState("2028-06-15");

  // Опциональное создание учётных записей при создании ОПС
  const [createManagerAcc, setCreateManagerAcc] = React.useState(true);
  const [managerEmail, setManagerEmail] = React.useState("");
  const [managerPassword, setManagerPassword] = React.useState("");
  const [createStaffAcc, setCreateStaffAcc] = React.useState(true);
  const [staffFullName, setStaffFullName] = React.useState("");
  const [staffEmail, setStaffEmail] = React.useState("");
  const [staffPassword, setStaffPassword] = React.useState("");
  const [issuedCreds, setIssuedCreds] = React.useState<
    OfficeStaffCredentialsOut[]
  >([]);
  const [copiedEmail, setCopiedEmail] = React.useState<string | null>(null);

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
      const cleanCode = newPostalCode.trim();
      const installedToday = new Date().toISOString().slice(0, 10);
      const initialMeters: MeterCreatePayload[] = [];
      if (enableElectricityMeter) {
        initialMeters.push({
          resource_type: "electricity",
          serial_number: `EL-${cleanCode}-01`,
          unit: "кВт·ч",
          installed_at: installedToday,
          verification_interval_months: 72,
          next_verification_date: nextVerifDate,
        });
      }
      if (enableWaterMeter) {
        initialMeters.push({
          resource_type: "water",
          serial_number: `WA-${cleanCode}-02`,
          unit: "м³",
          installed_at: installedToday,
          verification_interval_months: 48,
          next_verification_date: nextVerifDate,
        });
      }
      if (enableHeatingMeter && newHeating !== "electric") {
        const resType = newHeating === "gas_boiler" ? "gas" : "heat";
        initialMeters.push({
          resource_type: resType,
          serial_number: `${resType === "gas" ? "GA" : "HE"}-${cleanCode}-03`,
          unit: resType === "gas" ? "м³" : "Гкал",
          installed_at: installedToday,
          verification_interval_months: 72,
          next_verification_date: nextVerifDate,
        });
      }

      const created = await createOffice({
        postal_code: cleanCode,
        name: newName.trim(),
        region_id: newRegionId,
        office_type_code: newTypeCode,
        address: newAddress.trim(),
        lat: Number(newLat),
        lon: Number(newLon),
        area_m2: Number(newArea),
        floors: Number(newFloors),
        work_schedule: newSchedule.trim(),
        monthly_visitors: Number(newVisitors),
        heating_type: newHeating,
        manager_name: newManagerName.trim() || null,
        engineer_name: newEngineerName.trim() || null,
        custom_fields: newCustomFields,
        initial_meters: initialMeters,
      });

      const createdLogins: OfficeStaffCredentialsOut[] = [];
      if (createManagerAcc) {
        const mgrCred = await createOfficeStaff(created.id, {
          role: "manager",
          full_name:
            newManagerName.trim() || `Руководитель ОПС ${created.postal_code}`,
          email: managerEmail.trim() || undefined,
          password: managerPassword.trim() || undefined,
        });
        createdLogins.push(mgrCred);
      }
      if (createStaffAcc) {
        const stfCred = await createOfficeStaff(created.id, {
          role: "staff",
          full_name:
            staffFullName.trim() || `Сотрудник ОПС ${created.postal_code}`,
          email: staffEmail.trim() || undefined,
          password: staffPassword.trim() || undefined,
        });
        createdLogins.push(stfCred);
      }

      showToast({
        title: "Отделение добавлено",
        description: `ОПС №${created.postal_code} успешно создано`,
        variant: "success",
      });
      setIsCreateOpen(false);
      if (createdLogins.length > 0) {
        setIssuedCreds(createdLogins);
      }
      loadOffices();
    } catch {
      // Toast показан через api/client.ts
    } finally {
      setCreating(false);
    }
  };

  const handleCopyText = async (text: string, marker: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedEmail(marker);
      window.setTimeout(() => setCopiedEmail(null), 1500);
    } catch {
      // ignore clipboard errors in headless mode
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
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Руководитель ОПС (ФИО)
                  </label>
                  <Input
                    value={newManagerName}
                    onChange={(e) => setNewManagerName(e.target.value)}
                    placeholder="Иванова М.А."
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Инженер эксплуатации (ФИО)
                  </label>
                  <Input
                    value={newEngineerName}
                    onChange={(e) => setNewEngineerName(e.target.value)}
                    placeholder="Петров А.С."
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Широта (lat) *
                  </label>
                  <Input
                    required
                    type="number"
                    step="0.00001"
                    min="-90"
                    max="90"
                    value={newLat}
                    onChange={(e) => setNewLat(Number(e.target.value) || 0)}
                    className="tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Долгота (lon) *
                  </label>
                  <Input
                    required
                    type="number"
                    step="0.00001"
                    min="-180"
                    max="180"
                    value={newLon}
                    onChange={(e) => setNewLon(Number(e.target.value) || 0)}
                    className="tabular-nums"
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
                  Начальные приборы учёта
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={enableElectricityMeter}
                      onChange={(e) => setEnableElectricityMeter(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>Электроэнергия (кВт·ч)</span>
                  </label>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={enableWaterMeter}
                      onChange={(e) => setEnableWaterMeter(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>Водоснабжение (м³)</span>
                  </label>
                  {newHeating !== "electric" ? (
                    <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={enableHeatingMeter}
                        onChange={(e) => setEnableHeatingMeter(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                      <span>
                        {newHeating === "gas_boiler"
                          ? "Газ (м³)"
                          : "Теплоснабжение (Гкал)"}
                      </span>
                    </label>
                  ) : null}
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 text-xs text-slate-500">Поверка до:</span>
                    <Input
                      type="date"
                      value={nextVerifDate}
                      onChange={(e) => setNextVerifDate(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 border-t border-slate-200 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Доступы работников и управляющего (логин и пароль)
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={createManagerAcc}
                        onChange={(e) => setCreateManagerAcc(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                      <span>Создать управляющего (manager)</span>
                    </label>
                    {createManagerAcc ? (
                      <div className="space-y-1.5">
                        <Input
                          type="email"
                          value={managerEmail}
                          onChange={(e) => setManagerEmail(e.target.value)}
                          placeholder={`manager.${newPostalCode || "109000"}@post-energy.ru (авто)`}
                          className="h-8 bg-white text-xs"
                        />
                        <Input
                          type="text"
                          value={managerPassword}
                          onChange={(e) => setManagerPassword(e.target.value)}
                          placeholder="Пароль (автогенерация, от 6 симв.)"
                          className="h-8 bg-white text-xs"
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={createStaffAcc}
                        onChange={(e) => setCreateStaffAcc(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                      <span>Создать сотрудника ОПС (staff)</span>
                    </label>
                    {createStaffAcc ? (
                      <div className="space-y-1.5">
                        <Input
                          type="text"
                          value={staffFullName}
                          onChange={(e) => setStaffFullName(e.target.value)}
                          placeholder="ФИО сотрудника (опционально)"
                          className="h-8 bg-white text-xs"
                        />
                        <Input
                          type="email"
                          value={staffEmail}
                          onChange={(e) => setStaffEmail(e.target.value)}
                          placeholder={`staff.${newPostalCode || "109000"}@post-energy.ru (авто)`}
                          className="h-8 bg-white text-xs"
                        />
                        <Input
                          type="text"
                          value={staffPassword}
                          onChange={(e) => setStaffPassword(e.target.value)}
                          placeholder="Пароль (автогенерация, от 6 симв.)"
                          className="h-8 bg-white text-xs"
                        />
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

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

      {/* Модальное окно с выданными логинами и паролями после создания ОПС */}
      {issuedCreds.length > 0 ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Выданные логины и пароли"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-blue-700" strokeWidth={1.75} />
                <h3 className="text-base font-semibold text-slate-900">
                  Созданные доступы сотрудников
                </h3>
              </div>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setIssuedCreds([])}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {issuedCreds.map((cred) => (
                <div
                  key={cred.email}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {cred.user.full_name}
                    </span>
                    <Badge variant={cred.user.role === "manager" ? "info" : "neutral"}>
                      {cred.user.role === "manager" ? "Управляющий" : "Сотрудник ОПС"}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono">
                    <span>
                      Логин: <strong>{cred.email}</strong> · Пароль:{" "}
                      <strong>{cred.password}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          `Логин: ${cred.email}\nПароль: ${cred.password}`,
                          cred.email,
                        )
                      }
                      className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                    >
                      {copiedEmail === cred.email ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Скопировано</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Копировать</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end">
              <Button type="button" onClick={() => setIssuedCreds([])}>
                Готово
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

import type { UserRole } from "@/types/auth";

export const ROLE_LABELS: Record<UserRole, string> = {
  staff: "Сотрудник ОПС",
  manager: "Руководитель ОПС",
  ops: "Инженер эксплуатации",
  regional: "Региональный менеджер",
  admin: "Администратор",
};

export const ROLE_SHORT_LABELS: Record<UserRole, string> = {
  staff: "Сотрудник",
  manager: "Руководитель",
  ops: "Эксплуатация",
  regional: "Регион",
  admin: "Админ",
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  staff: "Сдача показаний, уборки и заявки своего отделения",
  manager: "Контроль показателей, задач и рейтинга своего ОПС",
  ops: "Карта проблемных зон, ТО, поверки 261-ФЗ и ИБ-алерты",
  regional: "Сводная аналитика региона и сравнение отделений",
  admin: "Полный доступ: Конструктор, тарифы, ГСОП, аудит и 1С",
};

export const ROLE_DOT_CLASSES: Record<UserRole, string> = {
  staff: "bg-emerald-500",
  manager: "bg-cyan-600",
  ops: "bg-amber-500",
  regional: "bg-blue-600",
  admin: "bg-indigo-600",
};

export const ROLE_EMAILS: Record<UserRole, string> = {
  staff: "staff@post-energy.ru",
  manager: "manager@post-energy.ru",
  ops: "ops@post-energy.ru",
  regional: "regional@post-energy.ru",
  admin: "admin@post-energy.ru",
};

export type ResourceType = "electricity" | "heat" | "water" | "gas";

export const RESOURCE_LABELS: Record<ResourceType, string> = {
  electricity: "Электроэнергия",
  heat: "Тепловая энергия",
  water: "Вода",
  gas: "Природный газ",
};

export const RESOURCE_UNITS: Record<ResourceType, string> = {
  electricity: "кВт·ч",
  heat: "Гкал",
  water: "м³",
  gas: "м³",
};

export const RESOURCE_COLORS: Record<ResourceType, string> = {
  electricity: "#2563EB",
  heat: "#EA580C",
  water: "#0891B2",
  gas: "#7C3AED",
};

export type OfficeTypeCode = "flagship" | "urban" | "suburban" | "rural";

export const OFFICE_TYPE_LABELS: Record<OfficeTypeCode, string> = {
  flagship: "Флагман",
  urban: "Городское",
  suburban: "Пригородное",
  rural: "Сельское",
};

export type HeatingType = "central" | "gas_boiler" | "electric";

export const HEATING_TYPE_LABELS: Record<HeatingType, string> = {
  central: "Центральное отопление",
  gas_boiler: "Автономный газовый котёл",
  electric: "Электроотопление",
};

export type OfficeStatus = "ok" | "warning" | "critical";

export const OFFICE_STATUS_LABELS: Record<OfficeStatus, string> = {
  ok: "Норма",
  warning: "Внимание",
  critical: "Аномалия",
};

export type AnomalyType =
  | "electric_overuse"
  | "water_leak"
  | "heat_overheat_gsop"
  | "gas_boiler_degradation"
  | "verification_risk";

export const ANOMALY_TYPE_LABELS: Record<AnomalyType, string> = {
  electric_overuse: "Перерасход электроэнергии",
  water_leak: "Подозрение на протечку воды",
  heat_overheat_gsop: "Перетоп сверх ГСОП",
  gas_boiler_degradation: "Деградация газового котла",
  verification_risk: "Риск просрочки поверки (261-ФЗ)",
};

export type SeverityLevel = "warning" | "critical";

export const SEVERITY_LABELS: Record<SeverityLevel, string> = {
  warning: "Предупреждение",
  critical: "Критично",
};

export type AnomalyStatus = "open" | "acknowledged" | "resolved";

export const ANOMALY_STATUS_LABELS: Record<AnomalyStatus, string> = {
  open: "Открыта",
  acknowledged: "Принята в работу",
  resolved: "Устранена",
};

export type RecommendationStatus =
  | "new"
  | "in_progress"
  | "implemented"
  | "dismissed";

export const RECOMMENDATION_STATUS_LABELS: Record<RecommendationStatus, string> =
  {
    new: "Новая",
    in_progress: "В работе",
    implemented: "Внедрена",
    dismissed: "Отклонена",
  };

export type TaskTypeCode = "cleaning" | "to" | "verification" | "repair";

export const TASK_TYPE_LABELS: Record<TaskTypeCode, string> = {
  cleaning: "Уборка",
  to: "Техобслуживание",
  verification: "Поверка прибора",
  repair: "Ремонт",
};

export type TaskStatus = "planned" | "in_progress" | "done" | "overdue";

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  planned: "Запланирована",
  in_progress: "В работе",
  done: "Выполнена",
  overdue: "Просрочена",
};

export type EfficiencyClass = "A++" | "A+" | "A" | "B" | "C" | "D" | "E";

export const EFFICIENCY_CLASS_BADGE_CLASSES: Record<EfficiencyClass, string> = {
  "A++": "bg-emerald-50 text-emerald-700 border border-emerald-200",
  "A+": "bg-emerald-50 text-emerald-700 border border-emerald-200",
  A: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  B: "bg-amber-50 text-amber-700 border border-amber-200",
  C: "bg-amber-50 text-amber-700 border border-amber-200",
  D: "bg-red-50 text-red-700 border border-red-200",
  E: "bg-red-50 text-red-700 border border-red-200",
};

export type AuditAction =
  | "create"
  | "update"
  | "delete"
  | "import"
  | "confirm_anomaly"
  | "role_switch";

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  create: "Создание",
  update: "Изменение",
  delete: "Удаление",
  import: "Пакетный импорт",
  confirm_anomaly: "Подтверждение аномалии",
  role_switch: "Переключение роли",
};

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  user: "Пользователь",
  role: "Роль",
  post_office: "Отделение (ОПС)",
  office: "Отделение (ОПС)",
  meter_reading: "Показание счётчика",
  reading: "Показание счётчика",
  meter: "Прибор учёта",
  equipment: "Оборудование",
  maintenance_task: "Задача / ТО",
  task: "Задача / ТО",
  anomaly: "Аномалия",
  recommendation: "Рекомендация",
  dictionary: "Справочник",
  dictionary_item: "Элемент справочника",
  custom_field_definition: "Поле конструктора",
  tariff: "Тариф",
  weather_monthly: "Погода / ГСОП",
  auth: "Авторизация",
  integration_1c: "Интеграция 1С",
};

export type CustomFieldType =
  | "text"
  | "number"
  | "date"
  | "boolean"
  | "dictionary";

export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: "Текст",
  number: "Число",
  date: "Дата",
  boolean: "Да / Нет",
  dictionary: "Справочник",
};

export function getLabel<T extends string>(
  dictionary: Record<T, string>,
  key: string | null | undefined,
  fallback = "—",
): string {
  if (!key) {
    return fallback;
  }
  return (dictionary as Record<string, string>)[key] ?? fallback;
}

const MONTHS_RU = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
] as const;

function normalizeSpaces(value: string): string {
  return value.replace(/\u00A0|\u202F/g, " ");
}

export interface FormatNumOptions {
  disableGrouping?: boolean;
}

export function formatNum(
  value: number | null | undefined,
  maximumFractionDigits = 2,
  options?: FormatNumOptions,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  const formatted = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits,
    useGrouping: !options?.disableGrouping,
  }).format(value);
  return normalizeSpaces(formatted);
}

export function formatOfficeName(
  name: string | null | undefined,
  postalCode?: string | null,
  fallback = "ОПС",
): string {
  const trimmedName = name?.trim() ?? "";
  const trimmedCode = postalCode?.trim() ?? "";
  if (trimmedName) {
    if (
      trimmedName.startsWith("ОПС №") ||
      (trimmedCode.length > 0 && trimmedName.includes(trimmedCode))
    ) {
      return trimmedName;
    }
    return trimmedCode ? `ОПС №${trimmedCode} · ${trimmedName}` : trimmedName;
  }
  return trimmedCode ? `ОПС №${trimmedCode}` : fallback;
}

export function formatRub(
  value: number | null | undefined,
  maximumFractionDigits = 0,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return `${formatNum(value, maximumFractionDigits)} ₽`;
}

export function formatUnitValue(
  value: number | null | undefined,
  unit: string,
  maximumFractionDigits = 1,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return `${formatNum(value, maximumFractionDigits)} ${unit}`;
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) {
    return "—";
  }
  if (typeof value === "string") {
    const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (isoDateMatch) {
      return `${isoDateMatch[3]}.${isoDateMatch[2]}.${isoDateMatch[1]}`;
    }
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear());
  return `${day}.${month}.${year}`;
}

export function formatPeriod(period: string | null | undefined): string {
  if (!period) {
    return "—";
  }
  const match = /^(\d{4})-(\d{2})$/.exec(period.trim());
  if (!match) {
    return period;
  }
  const year = match[1];
  const monthIndex = Number(match[2]) - 1;
  const monthName = MONTHS_RU[monthIndex];
  if (!monthName) {
    return period;
  }
  return `${monthName} ${year}`;
}

import type { DateRange, ExportOptions } from "./types";

type DateOptions = Pick<ExportOptions, "dateRange" | "startDate" | "endDate">;
type Days = { startDate: string; endDate: string };

/** The days a named range covers today. `custom` has no days of its own. */
export function daysInRange(range: Exclude<DateRange, "custom">, now = new Date()): Days {
  const year = now.getFullYear();
  const month = now.getMonth();

  switch (range) {
    case "all":
      return { startDate: "", endDate: "" };
    case "thisMonth":
      return days(new Date(year, month, 1), new Date(year, month + 1, 0));
    case "lastMonth":
      return days(new Date(year, month - 1, 1), new Date(year, month, 0));
    case "thisYear":
      return days(new Date(year, 0, 1), new Date(year, 11, 31));
  }
}

/** Works named ranges out again, so "Last month" follows the calendar between launches. */
export function rollDateRange<T extends DateOptions>(options: T, now = new Date()): T {
  return options.dateRange === "custom"
    ? options
    : { ...options, ...daysInRange(options.dateRange, now) };
}

export function isWithinDays(date: Date, { startDate, endDate }: Partial<Days>): boolean {
  const day = toDay(date);
  return (!startDate || day >= startDate) && (!endDate || day <= endDate);
}

/** "1 – 30 Nov 2026", in the reader's own date style. */
export function describeDays({ startDate, endDate }: Partial<Days>, locale?: string): string {
  const start = parseDay(startDate);
  const end = parseDay(endDate);
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  if (start && end) {
    return start <= end ? format.formatRange(start, end) : "Check the dates";
  }
  if (start) {
    return `From ${format.format(start)}`;
  }
  return end ? `Up to ${format.format(end)}` : "All dates";
}

/** Returns local midnight for a YYYY-MM-DD day, or `null` when that day does not exist. */
export function parseDay(value?: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value ?? "");
  if (!match) {
    return null;
  }

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return toDay(date) === value ? date : null;
}

export function nextDay(value?: string): string | undefined {
  const date = parseDay(value);
  return date
    ? toDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1))
    : value;
}

function days(start: Date, end: Date): Days {
  return { startDate: toDay(start), endDate: toDay(end) };
}

function toDay(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}-${String(date.getDate()).padStart(2, "0")}`;
}

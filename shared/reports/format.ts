import { WEEKDAYS, clock, duration, weekday } from "../attendance/dates";
import type { CellKind, Report, Value } from "./model";

export function show(value: Value, kind: CellKind): string {
  if (value === null || value === "") return "";
  if (typeof value === "string") return value;
  if (kind === "clock") return clock(value);
  if (kind === "duration") return duration(value);
  if (kind === "percent") return `${Math.round(value * 100)}%`;
  return String(value);
}

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
/** علامة LRM تمنع انقلاب التاريخ داخل سطر عربي. */
export const ltr = (text: string) => `\u200e${text}\u200e`;
export const monthName = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

export function period({ from, to }: Pick<Report, "from" | "to">): string {
  if (from === to) return `${WEEKDAYS[weekday(from)]} ${ltr(from)}`;
  const next = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString();
  const whole = from.endsWith("-01") && next.slice(8, 10) === "01" && from.slice(0, 7) === to.slice(0, 7);
  return whole ? `شهر ${monthName(from)}` : `من ${ltr(from)} إلى ${ltr(to)}`;
}

/** سطر تحت العنوان: الشركة إن كُتبت، ثم المدة. */
export const subtitle = (report: Pick<Report, "company" | "from" | "to">) => [report.company, period(report)].filter(Boolean).join("   |   ");

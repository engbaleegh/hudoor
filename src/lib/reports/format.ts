import { clock, duration } from "../dates";
import type { CellKind, Report, Value } from "./model";

export function show(value: Value, kind: CellKind): string {
  if (value === null || value === "") return "";
  if (typeof value === "string") return value;
  if (kind === "clock") return clock(value);
  if (kind === "duration") return duration(value);
  return String(value);
}

/** علامة LRM تمنع انقلاب التاريخ داخل سطر عربي. */
export const period = ({ from, to }: Pick<Report, "from" | "to">) => `من \u200e${from}\u200e إلى \u200e${to}\u200e`;

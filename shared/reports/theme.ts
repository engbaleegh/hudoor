import type { Tone } from "../attendance/labels";

/** ألوان التقارير، واحدة في الصفحة وExcel وWord. */
export const BRAND = "0F766E";
export const BRAND_SOFT = "E8F3F1";
export const HEAD = "DCE9E6";
export const TOTAL = "EEF2F1";
export const LINE = "C9D3D0";
export const QUIET = "586B66";
export const INK: Record<Tone, string> = { good: "166534", warn: "92400E", bad: "B42318", info: "1D4ED8", quiet: "586B66" };
/** خلفية الخلية */
export const FILL: Record<Tone, string | undefined> = { good: undefined, warn: "FFF3DC", bad: "FCE4E1", info: "E5EDFD", quiet: undefined };
/** في جدول الشهر تُقرأ الألوان قبل الحروف */
export const FILL_DENSE: Record<Tone, string | undefined> = { ...FILL, good: "E6F4EA", quiet: "F0F2F1" };
/** خلفية الصف كله */
export const ROW: Partial<Record<Tone, string>> = { bad: "FDF1EF", quiet: "F3F5F4" };

import type { Status } from "./compute";

export const LEAVE_LABEL = {
  ANNUAL: "سنوية", SICK: "مرضية", UNPAID: "بدون راتب", MISSION: "مهمة عمل", OTHER: "أخرى",
} as const;

export const SOURCE_LABEL = { DEVICE: "جهاز", FILE: "ملف", MANUAL: "إضافة يدوية" } as const;

export const STATUS_LABEL: Record<Status, string> = {
  PRESENT: "حاضر", LATE: "متأخر", EARLY: "خروج مبكر", PARTIAL: "غياب فترة", ABSENT: "غائب", MISSING: "بصمة ناقصة",
  LEAVE: "إجازة", HOLIDAY: "عطلة", REST: "راحة", PENDING: "لم يحضر بعد", NONE: "—",
};

export type Tone = "good" | "warn" | "bad" | "info" | "quiet";
export const STATUS_TONE: Record<Status, Tone | undefined> = {
  PRESENT: "good", LATE: "warn", EARLY: "warn", PARTIAL: "bad", ABSENT: "bad", MISSING: "warn",
  LEAVE: "info", HOLIDAY: "info", REST: "quiet", PENDING: "quiet", NONE: "quiet",
};

/** حرف واحد لجدول الشهر */
export const STATUS_LETTER: Record<Status, string> = {
  PRESENT: "ح", LATE: "ت", EARLY: "خ", PARTIAL: "ف", ABSENT: "غ", MISSING: "ن", LEAVE: "ج", HOLIDAY: "ع", REST: "ر", PENDING: "", NONE: "",
};

/** أرقام طرق التحقق تختلف بين الشركات، فلا نترجم إلا أرقام ZKTeco المعروفة. */
const ZK_VERIFY: Record<number, string> = { 0: "كلمة سر", 1: "بصمة", 2: "بطاقة", 3: "كلمة سر", 4: "بطاقة", 15: "وجه", 25: "راحة اليد" };
export const verifyLabel = (vendor: string | undefined, code: number | null) =>
  vendor === "ZKTECO" && code !== null ? (ZK_VERIFY[code] ?? "") : "";

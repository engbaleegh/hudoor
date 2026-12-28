import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { WALL_TIME } from "../../shared/protocol";
import type { ShiftRule } from "../../shared/attendance/compute";
import { LEAVE_LABEL } from "../../shared/attendance/labels";
import { type AttendanceInput, type Span, punchRange, suggestShift } from "../../shared/attendance/people";
import { dataDir } from "./config";
import { type PullResult, isRealTime, nowWallTime } from "./drivers/types";

const minute = z.number().int().min(0).max(1439);
const day = z.iso.date("اختر التاريخ");
const spanFields = { from: day, to: day };
const ordered = (item: { from: string; to: string }) => item.from <= item.to;
const ORDER = "تاريخ النهاية قبل البداية";

const shiftSchema = z.object({
  id: z.string().min(1).max(40), name: z.string().trim().min(1, "اكتب اسم الدوام").max(60),
  startMinute: minute, endMinute: minute, breakStart: minute.nullable(), breakEnd: minute.nullable(),
  breakMinutes: z.number().int().min(0).max(480), graceLate: z.number().int().min(0).max(240), graceEarly: z.number().int().min(0).max(240),
  overtimeAfter: z.number().int().min(0).max(480).nullable(), restDays: z.array(z.number().int().min(0).max(6)),
}).refine((shift) => shift.startMinute !== shift.endMinute, "بداية الدوام ونهايته متساويتان")
  .refine((shift) => (shift.breakStart === null) === (shift.breakEnd === null) && (shift.breakStart === null || shift.breakStart !== shift.breakEnd), "اكتب نهاية الفترة الأولى وبداية الثانية");

export const settingsSchema = z.object({
  company: z.string().trim().max(120),
  /** الأول هو الدوام الأساسي */
  shifts: z.array(shiftSchema).min(1).max(30),
  /** true ما دام الدوام استنتاجًا لم يؤكده المستخدم */
  guessed: z.boolean(),
  people: z.record(z.string(), z.object({
    name: z.string().trim().max(120).optional(), department: z.string().trim().max(80).optional(), shiftId: z.string().optional(),
    endDate: day.optional(), hidden: z.boolean().optional(),
  })),
  holidays: z.array(z.object({ name: z.string().trim().min(1, "اكتب اسم العطلة").max(80), ...spanFields }).refine(ordered, ORDER)),
  leaves: z.array(z.object({ pin: z.string().min(1, "اختر الموظف"), type: z.enum(["ANNUAL", "SICK", "UNPAID", "MISSION", "OTHER"]), ...spanFields }).refine(ordered, ORDER)),
  /** بصمات نسيها الموظفون؛ تُحفظ منفصلة عن سجل الجهاز */
  corrections: z.array(z.object({ pin: z.string().min(1, "اختر الموظف"), at: z.string().regex(WALL_TIME, "اكتب التاريخ والوقت"), note: z.string().trim().min(1, "اكتب السبب").max(200) })),
});
export type Settings = z.infer<typeof settingsSchema>;

const storeSchema = z.object({
  pulledAt: z.string().nullable(),
  names: z.record(z.string(), z.string()),
  /** بصمات كل موظف مرتبة؛ تُضاف إليها بصمات كل سحب، فتبقى لو امتلأت ذاكرة الجهاز */
  logs: z.record(z.string(), z.array(z.string())),
  settings: settingsSchema.nullable(),
});
type Store = z.infer<typeof storeSchema>;

const file = () => path.join(dataDir(), "attendance.json");
const DEFAULT_SHIFT = {
  startMinute: 480, endMinute: 960, breakStart: null, breakEnd: null, breakMinutes: 0, graceLate: 10, graceEarly: 10, overtimeAfter: 30, restDays: [5],
};

function read(): Store {
  if (!fs.existsSync(file())) return { pulledAt: null, names: {}, logs: {}, settings: null };
  try {
    return storeSchema.parse(JSON.parse(fs.readFileSync(file(), "utf8")));
  } catch {
    // لا نكتب فوق ملف تالف: قد يكون فيه إعدادات يمكن إصلاحها
    fs.renameSync(file(), `${file()}.${Date.now()}.damaged`);
    return { pulledAt: null, names: {}, logs: {}, settings: null };
  }
}

let store: Store | undefined;
const current = () => (store ??= read());

function save(next: Store): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  // كتابة ثم استبدال، حتى لا يتلف الملف إذا انقطعت الكهرباء
  fs.writeFileSync(`${file()}.tmp`, JSON.stringify(next), { mode: 0o600 });
  fs.renameSync(`${file()}.tmp`, file());
  store = next;
}

export function addPull(result: PullResult): void {
  const { logs: known, names, settings } = current();
  const logs: Store["logs"] = { ...known };
  for (const [pin, rows] of Map.groupBy(result.logs, (log) => log.pin)) {
    logs[pin] = [...new Set([...(known[pin] ?? []), ...rows.map((row) => row.at)])].sort();
  }
  const next: Store = {
    pulledAt: nowWallTime(), logs, settings,
    names: { ...names, ...Object.fromEntries(result.users.map((user) => [user.pin, user.name])) },
  };
  if (!settings || settings.guessed) {
    const guess = suggestShift(Object.values(logs).map((rows) => ({ punches: rows.map(toWall) }))) ?? DEFAULT_SHIFT;
    next.settings = {
      ...(settings ?? { company: "", people: {}, holidays: [], leaves: [], corrections: [] }),
      guessed: true, shifts: [{ ...guess, id: "main", name: "الدوام الأساسي" }, ...(settings?.shifts.slice(1) ?? [])],
    };
  }
  save(next);
}

export function saveSettings(input: unknown): void {
  const settings = settingsSchema.parse(input);
  if (settings.corrections.some((item) => !isRealTime(item.at))) throw new Error("التاريخ أو الوقت غير صحيح");
  save({ ...current(), settings });
}

const toWall = (at: string) => new Date(`${at}Z`);
const pins = ({ names, logs }: Store) => [...new Set([...Object.keys(names), ...Object.keys(logs)])].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

/** ما تحتاجه الصفحة لعرض الإعدادات والشهور المتاحة. */
export function overview() {
  const data = current();
  const months = new Set<string>();
  let lastDay = "";
  for (const rows of Object.values(data.logs)) {
    for (const at of rows) months.add(at.slice(0, 7));
    const last = rows.at(-1)?.slice(0, 10) ?? "";
    if (last > lastDay) lastDay = last;
  }
  return {
    pulledAt: data.pulledAt, settings: data.settings, lastDay, months: [...months].sort().reverse(),
    people: pins(data).map((pin) => ({ pin, name: data.names[pin] ?? "", count: data.logs[pin]?.length ?? 0, last: data.logs[pin]?.at(-1)?.slice(0, 10) ?? "" })),
  };
}

export function attendanceInput(span: Span, only?: string): { company: string; input: AttendanceInput } {
  const data = current();
  const { settings } = data;
  if (!settings) throw new Error("اسحب البيانات من الجهاز أولًا");
  const { gte, lt } = punchRange(span);
  const people = pins(data).filter((pin) => (only ? pin === only : !settings.people[pin]?.hidden)).map((pin) => {
    const custom = settings.people[pin] ?? {};
    const added = settings.corrections.filter((item) => item.pin === pin).map((item) => item.at);
    const punches = [...(data.logs[pin] ?? []), ...added].sort().map(toWall);
    const until = punches.filter((punch) => punch < lt);
    return {
      id: pin, pin, name: custom.name || data.names[pin] || `موظف رقم ${pin}`, department: custom.department,
      shiftId: settings.shifts.some((shift) => shift.id === custom.shiftId) ? custom.shiftId : settings.shifts[0].id,
      endDate: custom.endDate, firstPunch: punches[0], lastPunch: until.at(-1), punches: until.filter((punch) => punch >= gte),
      leaves: settings.leaves.filter((leave) => leave.pin === pin).map((leave) => ({ ...leave, label: LEAVE_LABEL[leave.type] })),
    };
  });
  return {
    company: settings.company,
    input: { ...span, people, shifts: settings.shifts satisfies ShiftRule[], overrides: [], holidays: settings.holidays, now: toWall(data.pulledAt ?? nowWallTime()) },
  };
}

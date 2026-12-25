import type { Company } from "@/generated/prisma/client";
import type { DayResult } from "../attendance";
import { WEEKDAYS, addDays, clock, dayOf, daysBetween, toDate, weekday } from "../dates";
import { db } from "../db";
import { SOURCE_LABEL, STATUS_LABEL, STATUS_LETTER, STATUS_TONE, verifyLabel } from "../labels";
import { type EmployeeDays, type Filter, loadAttendance } from "../schedule";
import type { Cell, Column, Report, Section } from "./model";

type Body = Omit<Report, "title" | "company" | "from" | "to">;
interface Definition {
  title: string;
  about: string;
  group: "يومية" | "شهرية" | "ملخصات";
  build: (company: Company, filter: Filter) => Promise<Body>;
}

const col = (label: string, kind: Column["kind"], width: number): Column => ({ label, kind, width });
const PERSON = [col("رقم الموظف", "text", 9), col("الاسم", "text", 20), col("القسم", "text", 14), col("الوظيفة", "text", 14)];
const DAY = [col("التاريخ", "date", 11), col("اليوم", "text", 10)];
const person = (employee: EmployeeDays): Cell[] => [employee.pin, employee.name, employee.department, employee.position];
const dayCells = (day: DayResult): Cell[] => [day.date, WEEKDAYS[weekday(day.date)]];
const dash = (minutes: number) => (minutes > 0 ? minutes : null);
const sum = (days: DayResult[], pick: (day: DayResult) => number) => days.reduce((total, day) => total + pick(day), 0);
const countOf = (days: DayResult[], test: (day: DayResult) => boolean) => days.filter(test).length;
const attended = (day: DayResult) => day.clockIn !== null || day.clockOut !== null;
const statusCell = (day: DayResult): Cell => ({
  value: day.missing === "in" ? "لا توجد بصمة دخول" : day.missing === "out" ? "لا توجد بصمة خروج"
    : day.status === "LEAVE" ? `إجازة ${day.reason}` : day.status === "HOLIDAY" ? (day.reason ?? "عطلة") : STATUS_LABEL[day.status],
  tone: STATUS_TONE[day.status],
});

/** تقرير من صف لكل يوم يحقق الشرط. */
function daily(columns: Column[], keep: (day: DayResult) => boolean, cells: (day: DayResult) => Cell[], total?: (days: DayResult[]) => Cell[]) {
  return async (company: Company, filter: Filter): Promise<Body> => {
    const people = await loadAttendance(company, filter);
    const picked = people.map((employee) => ({ employee, days: employee.days.filter(keep) }));
    const rows = picked.flatMap(({ employee, days }) => days.map((day) => [...person(employee), ...dayCells(day), ...cells(day)]));
    const all = picked.flatMap(({ days }) => days);
    const section: Section = { rows };
    if (total && rows.length) section.totals = ["الإجمالي", null, null, null, null, null, ...(total(all) as (string | number | null)[])];
    return { columns: [...PERSON, ...DAY, ...columns], sections: [section] };
  };
}

/** جدول الشهر: موظف في كل صف ويوم في كل عمود. */
function matrix(kind: Column["kind"], width: number, cell: (day: DayResult) => Cell, totals: { column: Column; value: (days: DayResult[]) => Cell }[], legend?: string) {
  return async (company: Company, filter: Filter): Promise<Body> => {
    const people = await loadAttendance(company, filter);
    return {
      dense: true, legend,
      columns: [
        col("رقم الموظف", "text", 8), col("الاسم", "text", 18),
        ...daysBetween(filter.from, filter.to).map((day) => col(`${Number(day.slice(8))}`, kind, width)),
        ...totals.map((item) => item.column),
      ],
      sections: [{
        rows: people.map((employee) => [
          employee.pin, employee.name, ...employee.days.map(cell), ...totals.map((item) => item.value(employee.days)),
        ]),
      }],
    };
  };
}

const TIME_CARD = [
  col("الدوام", "text", 12), col("مدة الدوام", "duration", 9), col("الدخول", "clock", 8), col("الخروج", "clock", 8),
  col("ساعات العمل", "duration", 9), col("الأساسي", "duration", 9), col("التأخير", "duration", 8), col("خروج مبكر", "duration", 8),
  col("الإضافي", "duration", 8), col("الحالة", "text", 14),
];
const timeCard = (day: DayResult): Cell[] => [
  day.shift?.name ?? "", dash(day.duty), day.clockIn, day.clockOut, dash(day.worked), dash(day.regular),
  { value: dash(day.late), tone: day.late ? "warn" : undefined }, { value: dash(day.early), tone: day.early ? "warn" : undefined },
  dash(day.overtime), statusCell(day),
];
const timeCardTotals = (days: DayResult[]) => [
  null, sum(days, (d) => d.duty), null, null, sum(days, (d) => d.worked), sum(days, (d) => d.regular),
  sum(days, (d) => d.late), sum(days, (d) => d.early), sum(days, (d) => d.overtime), null,
];

const SUMMARY = [
  col("أيام الحضور", "count", 9), col("أيام الغياب", "count", 9), col("مرات التأخير", "count", 9), col("مرات الخروج المبكر", "count", 10),
  col("بصمات ناقصة", "count", 9), col("أيام الإجازة", "count", 9), col("الأساسي", "duration", 9), col("التأخير", "duration", 9),
  col("خروج مبكر", "duration", 9), col("الغياب", "duration", 9), col("الإضافي", "duration", 9),
];
const summary = (days: DayResult[]): number[] => [
  countOf(days, attended), countOf(days, (d) => d.status === "ABSENT"), countOf(days, (d) => d.late > 0), countOf(days, (d) => d.early > 0),
  countOf(days, (d) => d.missing !== null), countOf(days, (d) => d.status === "LEAVE"), sum(days, (d) => d.regular), sum(days, (d) => d.late),
  sum(days, (d) => d.early), sum(days, (d) => d.absence), sum(days, (d) => d.overtime),
];

export const REPORTS = {
  transactions: {
    title: "سجل البصمات", about: "كل بصمة كما وصلت من الجهاز", group: "يومية",
    build: async (company, filter) => {
      const punches = await db.punch.findMany({
        where: {
          companyId: company.id, employeeId: filter.employeeId, employee: filter.departmentId ? { departmentId: filter.departmentId } : undefined,
          at: { gte: toDate(filter.from), lt: toDate(addDays(filter.to, 1)) },
        },
        include: { employee: { include: { department: true } }, device: true }, orderBy: { at: "asc" },
      });
      return {
        columns: [...PERSON, col("التاريخ", "date", 11), col("الوقت", "text", 9), col("طريقة التحقق", "text", 11), col("المصدر", "text", 14)],
        sections: [{
          rows: punches.map(({ employee, at, verify, source, device }) => [
            employee.pin, employee.name, employee.department?.name ?? "", employee.position ?? "", dayOf(at), at.toISOString().slice(11, 19),
            verifyLabel(device?.vendor, verify), source === "DEVICE" && device ? device.name : SOURCE_LABEL[source],
          ]),
        }],
      };
    },
  },
  "first-last": {
    title: "أول وآخر بصمة", about: "الدخول والخروج ومجموع الوقت لكل يوم", group: "يومية",
    build: daily([col("أول بصمة", "clock", 9), col("آخر بصمة", "clock", 9), col("مجموع الوقت", "duration", 10)], attended,
      (day) => [day.clockIn, day.clockOut, dash(day.total)], (days) => [null, null, sum(days, (d) => d.total)]),
  },
  "time-card": {
    title: "بطاقة الدوام التفصيلية", about: "الدوام والدخول والخروج والساعات والحالة لكل يوم", group: "يومية",
    build: daily(TIME_CARD, (day) => day.status !== "NONE" && day.status !== "PENDING", timeCard, timeCardTotals),
  },
  late: {
    title: "التأخير", about: "من حضر بعد وقت السماح ومدة تأخيره", group: "يومية",
    build: daily([col("بداية الدوام", "clock", 9), col("الدخول", "clock", 9), col("التأخير", "duration", 9)], (day) => day.late > 0,
      (day) => [day.shift!.startMinute, day.clockIn, { value: day.late, tone: "warn" }], (days) => [null, null, sum(days, (d) => d.late)]),
  },
  early: {
    title: "الخروج المبكر", about: "من خرج قبل نهاية الدوام", group: "يومية",
    build: daily([col("نهاية الدوام", "clock", 9), col("الخروج", "clock", 9), col("المدة", "duration", 9)], (day) => day.early > 0,
      (day) => [day.shift!.endMinute, day.clockOut, { value: day.early, tone: "warn" }], (days) => [null, null, sum(days, (d) => d.early)]),
  },
  absent: {
    title: "الغياب", about: "أيام الغياب دون إجازة أو عطلة", group: "يومية",
    build: daily([col("الدوام", "text", 12), col("مدة الغياب", "duration", 10)], (day) => day.status === "ABSENT",
      (day) => [day.shift!.name, { value: day.absence, tone: "bad" }], (days) => [null, sum(days, (d) => d.absence)]),
  },
  missing: {
    title: "البصمات الناقصة", about: "من سجّل دخولًا دون خروج أو العكس", group: "يومية",
    build: daily([col("الدخول", "clock", 9), col("الخروج", "clock", 9), col("الملاحظة", "text", 18)], (day) => day.missing !== null,
      (day) => [day.clockIn, day.clockOut, statusCell(day)]),
  },
  overtime: {
    title: "العمل الإضافي", about: "الساعات بعد الدوام وفي أيام الراحة", group: "يومية",
    build: daily([col("الدخول", "clock", 9), col("الخروج", "clock", 9), col("نوع اليوم", "text", 12), col("الإضافي", "duration", 9)], (day) => day.overtime > 0,
      (day) => [day.clockIn, day.clockOut, ["REST", "HOLIDAY", "LEAVE"].includes(day.status) ? STATUS_LABEL[day.status] : "يوم عمل", day.overtime],
      (days) => [null, null, null, sum(days, (d) => d.overtime)]),
  },
  "month-status": {
    title: "حالة الحضور الشهرية", about: "حرف لكل يوم: حاضر أو متأخر أو غائب", group: "شهرية",
    build: matrix("text", 3.2, (day) => ({ value: STATUS_LETTER[day.status], tone: STATUS_TONE[day.status] }), [
      { column: col("حضور", "count", 5.5), value: (days) => countOf(days, attended) },
      { column: col("تأخير", "count", 5.5), value: (days) => countOf(days, (d) => d.late > 0) },
      { column: col("غياب", "count", 5.5), value: (days) => countOf(days, (d) => d.status === "ABSENT") },
    ], "ح حاضر، ت متأخر، خ خروج مبكر، ن بصمة ناقصة، غ غائب، ج إجازة، ع عطلة، ر راحة"),
  },
  "month-inout": {
    title: "الدخول والخروج الشهري", about: "وقت الدخول والخروج في كل يوم من الشهر", group: "شهرية",
    build: matrix("text", 5.4, (day) => (attended(day) ? { value: `${showClock(day.clockIn)}\n${showClock(day.clockOut)}`, tone: day.missing ? "warn" : undefined } : { value: STATUS_LETTER[day.status], tone: STATUS_TONE[day.status] }), [],
      "السطر الأول الدخول والثاني الخروج. غ غائب، ج إجازة، ع عطلة، ر راحة"),
  },
  "month-hours": {
    title: "ساعات العمل الشهرية", about: "ساعات كل يوم ومجموع الشهر", group: "شهرية",
    build: matrix("duration", 5.2, (day) => dash(day.worked), [
      { column: col("المجموع", "duration", 7), value: (days) => sum(days, (d) => d.worked) },
      { column: col("الإضافي", "duration", 7), value: (days) => sum(days, (d) => d.overtime) },
    ]),
  },
  "employee-summary": {
    title: "ملخص الموظفين", about: "أيام الحضور والغياب والساعات لكل موظف", group: "ملخصات",
    build: async (company, filter) => {
      const people = await loadAttendance(company, filter);
      const totals = summary(people.flatMap((employee) => employee.days));
      return {
        columns: [...PERSON, ...SUMMARY],
        sections: [{ rows: people.map((employee) => [...person(employee), ...summary(employee.days)]), totals: ["الإجمالي", null, null, null, ...totals] }],
      };
    },
  },
  "department-summary": {
    title: "ملخص الأقسام", about: "عدد الموظفين والتأخير والغياب لكل قسم", group: "ملخصات",
    build: async (company, filter) => {
      const people = await loadAttendance(company, filter);
      const groups = [...Map.groupBy(people, (employee) => employee.department || "بدون قسم")].sort(([a], [b]) => a.localeCompare(b, "ar"));
      const line = (list: EmployeeDays[]) => [list.length, ...summary(list.flatMap((employee) => employee.days))];
      return {
        columns: [col("القسم", "text", 20), col("عدد الموظفين", "count", 9), ...SUMMARY],
        sections: [{ rows: groups.map(([name, list]) => [name, ...line(list)]), totals: ["الإجمالي", ...line(people)] }],
      };
    },
  },
  "employee-card": {
    title: "كشف حضور الموظف", about: "صفحة لكل موظف مع مكان للتوقيع", group: "ملخصات",
    build: async (company, filter) => {
      const people = await loadAttendance(company, filter);
      return {
        signature: true,
        columns: [...DAY, ...TIME_CARD],
        sections: people.map((employee) => ({
          heading: [
            { label: "الاسم", value: employee.name }, { label: "رقم الموظف", value: employee.pin },
            { label: "القسم", value: employee.department || "—" }, { label: "الوظيفة", value: employee.position || "—" },
            { label: "أيام الحضور", value: String(countOf(employee.days, attended)) },
            { label: "أيام الغياب", value: String(countOf(employee.days, (d) => d.status === "ABSENT")) },
          ],
          rows: employee.days.map((day) => [...dayCells(day), ...timeCard(day)]),
          totals: ["الإجمالي", null, ...timeCardTotals(employee.days)],
        })),
      };
    },
  },
  employees: {
    title: "بيانات الموظفين", about: "قائمة الموظفين وأقسامهم ودوامهم", group: "ملخصات",
    build: async (company, filter) => {
      const people = await db.employee.findMany({
        where: { companyId: company.id, id: filter.employeeId, departmentId: filter.departmentId },
        include: { department: { include: { shift: true } }, shift: true },
      });
      const usual = await db.shift.findFirst({ where: { companyId: company.id, id: company.defaultShiftId ?? "" } });
      people.sort((a, b) => a.pin.localeCompare(b.pin, "en", { numeric: true }));
      return {
        columns: [...PERSON, col("الدوام", "text", 14), col("تاريخ التعيين", "date", 11), col("آخر يوم عمل", "date", 11)],
        sections: [{
          rows: people.map((employee) => [
            employee.pin, employee.name, employee.department?.name ?? "", employee.position ?? "",
            (employee.shift ?? employee.department?.shift ?? usual)?.name ?? "",
            employee.startDate && dayOf(employee.startDate), employee.endDate && dayOf(employee.endDate),
          ]),
        }],
      };
    },
  },
} satisfies Record<string, Definition>;

const showClock = (minutes: number | null) => (minutes === null ? "--:--" : clock(minutes));

export type ReportKey = keyof typeof REPORTS;
export const isReportKey = (key: string | null | undefined): key is ReportKey => !!key && Object.hasOwn(REPORTS, key);

/** أطول مدة لتقرير واحد؛ وجداول الأيام شهر واحد لأن كل يوم عمود. */
export const maxDays = (key: ReportKey) => (REPORTS[key].group === "شهرية" ? 31 : 366);

export async function buildReport(key: ReportKey, company: Company, filter: Filter): Promise<Report> {
  const { title, build } = REPORTS[key];
  return { title, company: company.name, from: filter.from, to: filter.to, ...(await build(company, filter)) };
}

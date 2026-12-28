import { type DayResult, type ShiftRule, periodsOf, remarks } from "../attendance/compute";
import { WEEKDAYS, clock, daysBetween, duration, weekday } from "../attendance/dates";
import { STATUS_LABEL, STATUS_LETTER, STATUS_TONE, type Tone } from "../attendance/labels";
import type { Attendance, PersonDays } from "../attendance/people";
import { ltr } from "./format";
import type { Cell, Column, Fact, Report, Section, Value } from "./model";

export type ReportBody = Omit<Report, "title" | "company" | "from" | "to">;
export type ReportGroup = "يومية" | "شهرية" | "تفصيلية";
export interface ReportEntry {
  title: string;
  about: string;
  group: ReportGroup;
}
interface AttendanceReport extends ReportEntry {
  build: (data: Attendance) => ReportBody;
}

export const col = (label: string, kind: Column["kind"], width: number, group?: string): Column => ({ label, kind, width, group });
const dash = (minutes: number) => (minutes > 0 ? minutes : null);
const warn = (minutes: number): Cell => ({ value: dash(minutes), tone: minutes > 0 ? "warn" : undefined });
const sum = (days: DayResult[], pick: (day: DayResult) => number) => days.reduce((total, day) => total + pick(day), 0);
const countOf = (days: DayResult[], test: (day: DayResult) => boolean) => days.filter(test).length;
const attended = (day: DayResult) => day.punches.length > 0 && day.status !== "NONE";
const isWorkday = (day: DayResult) => !["LEAVE", "HOLIDAY", "REST", "PENDING", "NONE"].includes(day.status);
const cameToWork = (day: DayResult) => isWorkday(day) && attended(day);
const isAbsent = (day: DayResult) => day.status === "ABSENT";
const isLate = (day: DayResult) => day.late > 0;
const isEarly = (day: DayResult) => day.early > 0;
const isMissing = (day: DayResult) => day.missing.length > 0;
const allDays = (data: Attendance) => data.people.flatMap((person) => person.days);

/** أعمدة الموظف؛ القسم والوظيفة يظهران فقط إذا كُتبا لأحد. */
function personColumns(people: PersonDays[]) {
  const department = people.some((person) => person.department);
  const position = people.some((person) => person.position);
  return {
    columns: [
      col("الرقم", "text", 6), col("الاسم", "text", 20),
      ...(department ? [col("القسم", "text", 13)] : []), ...(position ? [col("الوظيفة", "text", 13)] : []),
    ],
    cells: (person: PersonDays): Cell[] => [
      person.pin, person.name, ...(department ? [person.department] : []), ...(position ? [person.position] : []),
    ],
  };
}

const DAY = [col("التاريخ", "date", 10.5), col("اليوم", "text", 9)];
const dayCells = (day: DayResult): Cell[] => [day.date, WEEKDAYS[weekday(day.date)]];

/** دخول وخروج لكل فترة. إذا كان دوام بعض الموظفين فترتين ظهرت أربعة أعمدة. */
function periodColumns(days: DayResult[]) {
  const split = days.some((day) => day.shift && day.shift.breakStart !== null);
  const columns = split
    ? ["الفترة الأولى", "الفترة الثانية"].flatMap((group) => [col("دخول", "clock", 7.5, group), col("خروج", "clock", 7.5, group)])
    : [col("الدخول", "clock", 8), col("الخروج", "clock", 8)];
  const cells = (day: DayResult): Cell[] => {
    const work = isWorkday(day) && !isAbsent(day);
    const mark = (value: number | null, period: number, late: boolean): Cell => {
      if (value !== null) return { value, tone: late ? "warn" : undefined };
      if (!work || day.breakNotPunched) return null;
      return day.absentPeriods.includes(period) ? { value: "غائب", tone: "bad" } : day.missing.length ? { value: "ناقصة", tone: "bad" } : null;
    };
    const plan = day.shift ? periodsOf(day.shift) : [];
    const each = day.periods.map((period, i) => {
      const { graceLate = 0, graceEarly = 0 } = day.shift ?? {};
      const lateIn = work && period.in !== null && !!plan[i] && period.in - plan[i].start > graceLate;
      const earlyOut = isEarly(day) && period.out !== null && !!plan[i] && plan[i].end - period.out > graceEarly;
      return [mark(period.in, i, lateIn), mark(period.out, i, earlyOut)];
    });
    if (!split) return each[0];
    return each.length === 2 ? each.flat() : [each[0][0], null, null, each[0][1]];
  };
  return { split, columns, cells };
}

const statusCell = (day: DayResult): Cell => ({ value: STATUS_LABEL[day.status], tone: STATUS_TONE[day.status] });
const RESULT = [
  col("ساعات العمل", "duration", 8), col("التأخير", "duration", 7.5), col("خروج مبكر", "duration", 7.5), col("الإضافي", "duration", 7.5),
  col("الحالة", "text", 10.5), col("ملاحظات", "text", 24),
];
const resultCells = (day: DayResult): Cell[] => [
  dash(day.worked), warn(day.late), warn(day.early), dash(day.overtime), statusCell(day), remarks(day),
];
const resultTotals = (days: DayResult[]): Value[] => [
  sum(days, (d) => d.worked), sum(days, (d) => d.late), sum(days, (d) => d.early), sum(days, (d) => d.overtime), null, null,
];
const rowTone = (day: DayResult): Tone | undefined =>
  isAbsent(day) ? "bad" : ["REST", "HOLIDAY", "LEAVE"].includes(day.status) ? "quiet" : undefined;

export function describeShift(shift: ShiftRule): string {
  const times = periodsOf(shift).map((period) => `من ${clock(period.start)} إلى ${clock(period.end)}`).join(" و");
  const rest = shift.restDays.map((day) => WEEKDAYS[day]).join(" و");
  return `${times}${rest ? `، الراحة ${rest}` : ""}، السماح ${shift.graceLate} دقائق`;
}

function shiftInfo(days: DayResult[]): string | undefined {
  const shifts = [...new Map(days.flatMap((day) => (day.shift ? [[day.shift.id, day.shift] as const] : []))).values()];
  if (shifts.length === 0 || shifts.length > 3) return undefined;
  return shifts.length === 1 ? `الدوام: ${describeShift(shifts[0])}` : shifts.map((shift) => `${shift.name}: ${describeShift(shift)}`).join(" | ");
}

const STOPPED_DAYS = 6;

/** ما افترضه الحساب ويجب أن يعرفه القارئ. */
function dataNotes(data: Attendance): string[] {
  const notes: string[] = [];
  if (data.silentDays.length) {
    notes.push(`لم يبصم أحد في: ${data.silentDays.map(ltr).join("، ")}. حُسبت عطلة لا غيابًا؛ إن كانت أيام عمل فتأكد من جهاز البصمة.`);
  }
  if (data.inactive.length) {
    notes.push(`بلا أي بصمة في المدة، فلم يدخلوا في التقرير: ${data.inactive.map((person) => (person.name === person.pin ? `رقم ${person.pin}` : `${person.name} (${person.pin})`)).join("، ")}.`);
  }
  const stopped = data.people.flatMap(({ pin, name, days }) => {
    const known = days.filter((day) => isWorkday(day) || day.status === "LEAVE");
    const last = known.findLastIndex((day) => !isAbsent(day));
    return last >= 0 && known.length - 1 - last >= STOPPED_DAYS ? [`${name} (${pin}) بعد ${ltr(known[last].date)}`] : [];
  });
  if (stopped.length) notes.push(`انقطعت بصماتهم حتى نهاية المدة: ${stopped.join("، ")}. من ترك العمل منهم فسجّل تاريخ تركه حتى لا تُحسب عليه الأيام التالية غيابًا.`);
  return notes;
}

const LETTERS = "ح حاضر، ت متأخر، خ خروج مبكر، ن بصمة ناقصة، ف غاب فترة، غ غائب، ج إجازة، ع عطلة، ر راحة";
const fact = (label: string, value: number | string, tone?: Tone): Fact => ({ label, value: String(value), tone: value === 0 || value === "00:00" ? undefined : tone });

function personStats(days: DayResult[]): Fact[] {
  return [
    fact("أيام العمل", countOf(days, isWorkday)), fact("حضر", countOf(days, cameToWork), "good"), fact("غاب", countOf(days, isAbsent), "bad"),
    fact("إجازة", countOf(days, (d) => d.status === "LEAVE"), "info"), fact("مرات التأخير", countOf(days, isLate), "warn"),
    fact("مدة التأخير", duration(sum(days, (d) => d.late)), "warn"), fact("بصمات ناقصة", countOf(days, isMissing), "warn"),
    fact("ساعات العمل", duration(sum(days, (d) => d.worked))), fact("الإضافي", duration(sum(days, (d) => d.overtime))),
  ];
}

/** تقرير من صف لكل يوم يحقق الشرط، لكل الموظفين في جدول واحد. */
function flat(columns: Column[], keep: (day: DayResult) => boolean, cells: (day: DayResult) => Cell[], totals?: (days: DayResult[]) => Value[]) {
  return (data: Attendance): ReportBody => {
    const person = personColumns(data.people);
    const rows = data.people.flatMap((item) => item.days.filter(keep).map((day) => [...person.cells(item), ...dayCells(day), ...cells(day)]));
    const section: Section = { rows };
    if (totals && rows.length) {
      section.totals = ["المجموع", ...Array(person.columns.length + DAY.length - 1).fill(null), ...totals(allDays(data).filter(keep))];
    }
    return { columns: [...person.columns, ...DAY, ...columns], sections: [section], info: shiftInfo(allDays(data)), notes: dataNotes(data) };
  };
}

/** جدول الشهر: موظف في كل صف ويوم في كل عمود. */
function matrix(kind: Column["kind"], width: number, cell: (day: DayResult) => Cell, totals: { column: Column; value: (days: DayResult[]) => Cell }[], legend?: string) {
  return (data: Attendance): ReportBody => ({
    dense: true, info: shiftInfo(allDays(data)), notes: [...(legend ? [legend] : []), ...dataNotes(data)],
    columns: [
      col("الرقم", "text", 6), col("الاسم", "text", 17),
      ...daysBetween(data.from, data.to).map((day) => col(String(Number(day.slice(8))), kind, width, WEEKDAYS[weekday(day)].replace("ال", "").slice(0, 3))),
      ...totals.map((item) => item.column),
    ],
    sections: [{
      rows: data.people.map((person) => [person.pin, person.name, ...person.days.map(cell), ...totals.map((item) => item.value(person.days))]),
    }],
  });
}

/** مخالفة واحدة في كل صف، لأن الموظف قد يتأخر ويخرج مبكرًا في اليوم نفسه. */
function violations(day: DayResult): { kind: string; tone: Tone; minutes: number | null; detail: string }[] {
  if (isAbsent(day)) return [{ kind: "غياب", tone: "bad", minutes: null, detail: "يوم كامل دون إجازة" }];
  const list: ReturnType<typeof violations> = [];
  if (day.absentPeriods.length && isWorkday(day)) list.push({ kind: "غياب فترة", tone: "bad", minutes: day.absence, detail: remarks({ ...day, missing: [] }) });
  if (isMissing(day)) list.push({ kind: "بصمة ناقصة", tone: "warn", minutes: null, detail: day.missing.join(" و") });
  if (isLate(day)) list.push({ kind: "تأخير", tone: "warn", minutes: day.late, detail: "" });
  if (isEarly(day)) list.push({ kind: "خروج مبكر", tone: "warn", minutes: day.early, detail: "" });
  return list;
}
const punchList = (day: DayResult) => (day.punches.length ? ltr(day.punches.map(clock).join("   ")) : "");

const SUMMARY = (split: boolean): Column[] => [
  col("أيام العمل", "count", 7, "الأيام"), col("حضر", "count", 7, "الأيام"), col("غاب", "count", 7, "الأيام"), ...(split ? [col("غاب فترة", "count", 7, "الأيام")] : []),
  col("إجازة", "count", 7, "الأيام"), col("نسبة الحضور", "percent", 8, "الأيام"),
  col("مرات", "count", 7, "التأخير"), col("المدة", "duration", 8, "التأخير"), col("مرات", "count", 7, "الخروج المبكر"), col("المدة", "duration", 8, "الخروج المبكر"),
  col("بصمات ناقصة", "count", 8), col("المطلوبة", "duration", 9, "الساعات"), col("الفعلية", "duration", 9, "الساعات"), col("الإضافي", "duration", 9, "الساعات"),
];
function summary(days: DayResult[], split: boolean): Cell[] {
  const work = countOf(days, isWorkday);
  const came = countOf(days, cameToWork);
  const count = (value: number, tone?: Tone): Cell => ({ value, tone: value ? tone : undefined });
  return [
    work, came, count(countOf(days, isAbsent), "bad"), ...(split ? [count(countOf(days, (d) => isWorkday(d) && !isAbsent(d) && d.absentPeriods.length > 0), "bad")] : []),
    countOf(days, (d) => d.status === "LEAVE"), work ? came / work : null,
    count(countOf(days, isLate), "warn"), warn(sum(days, (d) => d.late)), count(countOf(days, isEarly), "warn"), warn(sum(days, (d) => d.early)),
    count(countOf(days, isMissing), "warn"), sum(days, (d) => (d.status === "PENDING" ? 0 : d.duty)), sum(days, (d) => d.worked), dash(sum(days, (d) => d.overtime)),
  ];
}
const values = (cells: Cell[]): Value[] => cells.map((cell) => (cell !== null && typeof cell === "object" ? cell.value : cell));

export const ATTENDANCE_REPORTS = {
  daily: {
    title: "كشف الحضور اليومي", about: "كل الموظفين في يوم واحد: من حضر ومن تأخر ومن غاب", group: "يومية",
    build: (data) => {
      const person = personColumns(data.people);
      const period = periodColumns(allDays(data));
      const dates = daysBetween(data.from, data.to);
      return {
        columns: [...person.columns, ...period.columns, ...RESULT],
        info: shiftInfo(allDays(data)), notes: dataNotes(data), paged: dates.length > 1,
        sections: dates.map((date, i) => {
          const rows = data.people.map((item) => ({ item, day: item.days[i] })).filter(({ day }) => day.status !== "NONE");
          const days = rows.map(({ day }) => day);
          return {
            heading: dates.length > 1 ? [{ label: WEEKDAYS[weekday(date)], value: ltr(date) }] : undefined,
            stats: [
              fact("الموظفون", days.length), fact("حضروا", countOf(days, attended), "good"), fact("متأخرون", countOf(days, isLate), "warn"),
              fact("غائبون", countOf(days, isAbsent), "bad"), fact("بصمات ناقصة", countOf(days, isMissing), "warn"),
              fact("في إجازة", countOf(days, (d) => d.status === "LEAVE"), "info"),
            ],
            rows: rows.map(({ item, day }) => [...person.cells(item), ...period.cells(day), ...resultCells(day)]),
            rowTones: days.map(rowTone),
          };
        }).filter((section) => section.rows.length > 0),
      };
    },
  },
  followup: {
    title: "كشف المتابعة", about: "الغياب والتأخير والخروج المبكر والبصمات الناقصة فقط، مرتبة بالتاريخ", group: "يومية",
    build: (data) => {
      const person = personColumns(data.people);
      const found = data.people.flatMap((item) => item.days.flatMap((day) => violations(day).map((issue) => ({ item, day, issue }))));
      found.sort((a, b) => a.day.date.localeCompare(b.day.date));
      const count = (...kinds: string[]) => found.filter(({ issue }) => kinds.includes(issue.kind)).length;
      return {
        info: shiftInfo(allDays(data)), notes: dataNotes(data),
        columns: [...DAY, ...person.columns, col("المخالفة", "text", 11), col("المدة", "duration", 7.5), col("بصمات اليوم", "text", 26), col("التفاصيل", "text", 28), col("إجراء الموارد البشرية", "text", 20)],
        sections: [{
          stats: [
            fact("غياب", count("غياب"), "bad"), ...(count("غياب فترة") ? [fact("غياب فترة", count("غياب فترة"), "bad")] : []), fact("تأخير", count("تأخير"), "warn"),
            fact("خروج مبكر", count("خروج مبكر"), "warn"), fact("بصمة ناقصة", count("بصمة ناقصة"), "warn"),
          ],
          rows: found.map(({ item, day, issue }) => [...dayCells(day), ...person.cells(item), { value: issue.kind, tone: issue.tone }, issue.minutes, punchList(day), issue.detail, ""]),
        }],
      };
    },
  },
  "month-summary": {
    title: "خلاصة الشهر", about: "سطر لكل موظف: الأيام والغياب والتأخير والساعات، جاهزة للرواتب", group: "شهرية",
    build: (data) => {
      const person = personColumns(data.people);
      const days = allDays(data);
      const { split } = periodColumns(days);
      return {
        columns: [...person.columns, ...SUMMARY(split)], info: shiftInfo(days), notes: dataNotes(data),
        sections: [{
          rows: data.people.map((item) => [...person.cells(item), ...summary(item.days, split)]),
          totals: ["المجموع", ...Array(person.columns.length - 1).fill(null), ...values(summary(days, split))],
        }],
      };
    },
  },
  "employee-card": {
    title: "كشف حضور الموظف", about: "صفحة لكل موظف بكل أيام الشهر، ومكان للتوقيع", group: "شهرية",
    build: (data) => {
      const period = periodColumns(allDays(data));
      return {
        signature: true, portrait: true, paged: true, notes: dataNotes(data), info: shiftInfo(allDays(data)),
        columns: [...DAY, ...period.columns, ...RESULT],
        sections: data.people.map((person) => {
          const days = person.days.filter((day) => day.status !== "NONE");
          return {
            heading: [
              { label: "الموظف", value: person.name }, { label: "الرقم", value: person.pin },
              ...(person.department ? [{ label: "القسم", value: person.department }] : []), ...(person.position ? [{ label: "الوظيفة", value: person.position }] : []),
            ],
            stats: personStats(days),
            rows: days.map((day) => [...dayCells(day), ...period.cells(day), ...resultCells(day)]),
            rowTones: days.map(rowTone),
            totals: ["المجموع", null, ...period.columns.map(() => null), ...resultTotals(days)],
          };
        }),
      };
    },
  },
  "month-status": {
    title: "جدول الشهر", about: "الموظفون وأيام الشهر في صفحة واحدة، حرف لكل يوم", group: "شهرية",
    build: matrix("text", 3.4, (day) => ({ value: STATUS_LETTER[day.status], tone: STATUS_TONE[day.status] }), [
      { column: col("حضر", "count", 5), value: (days) => countOf(days, cameToWork) },
      { column: col("غاب", "count", 5), value: (days) => countOf(days, isAbsent) },
      { column: col("تأخر", "count", 5), value: (days) => countOf(days, isLate) },
    ], LETTERS),
  },
  "month-inout": {
    title: "أوقات الدخول والخروج في الشهر", about: "أوقات البصمات لكل موظف في كل يوم", group: "شهرية",
    build: matrix("text", 5.4, (day) => (attended(day) && day.punches.length
      ? { value: day.periods.flatMap((period) => [period.in, period.out]).map((time) => (time === null ? "--:--" : clock(time))).join("\n"), tone: isMissing(day) ? "warn" : undefined }
      : { value: STATUS_LETTER[day.status], tone: STATUS_TONE[day.status] }), [], "في كل يوم من الأعلى: دخول ثم خروج لكل فترة. غ غائب، ج إجازة، ع عطلة، ر راحة"),
  },
  "month-hours": {
    title: "ساعات العمل في الشهر", about: "ساعات كل يوم ومجموع الشهر لكل موظف", group: "شهرية",
    build: matrix("duration", 5.2, (day) => dash(day.worked), [
      { column: col("المجموع", "duration", 7), value: (days) => sum(days, (d) => d.worked) },
      { column: col("الإضافي", "duration", 7), value: (days) => dash(sum(days, (d) => d.overtime)) },
    ]),
  },
  "punch-log": {
    title: "سجل البصمات المرتب", about: "كل بصمات الموظف في اليوم بسطر واحد، دون المكرر", group: "تفصيلية",
    build: flat([col("العدد", "count", 6), col("البصمات", "text", 34)], attended, (day) => [day.punches.length, punchList(day)]),
  },
  "time-card": {
    title: "الدوام التفصيلي", about: "كل الأيام لكل الموظفين في جدول واحد، للتصفية في Excel", group: "تفصيلية",
    build: (data) => {
      const period = periodColumns(allDays(data));
      const build = flat([...period.columns, ...RESULT], (day) => day.status !== "NONE" && day.status !== "PENDING", (day) => [...period.cells(day), ...resultCells(day)],
        (days) => [...period.columns.map(() => null), ...resultTotals(days)]);
      return build(data);
    },
  },
  overtime: {
    title: "العمل الإضافي", about: "الساعات بعد الدوام وفي أيام الراحة", group: "تفصيلية",
    build: flat([col("الدخول", "clock", 8), col("الخروج", "clock", 8), col("نوع اليوم", "text", 11), col("الإضافي", "duration", 8)], (day) => day.overtime > 0,
      (day) => [day.clockIn, day.clockOut, isWorkday(day) ? "يوم عمل" : STATUS_LABEL[day.status], day.overtime], (days) => [null, null, null, sum(days, (d) => d.overtime)]),
  },
  "department-summary": {
    title: "خلاصة الأقسام", about: "الحضور والتأخير والغياب لكل قسم", group: "تفصيلية",
    build: (data) => {
      const groups = [...Map.groupBy(data.people, (person) => person.department || "بدون قسم")].sort(([a], [b]) => a.localeCompare(b, "ar"));
      const { split } = periodColumns(allDays(data));
      const line = (list: PersonDays[]) => [list.length, ...summary(list.flatMap((person) => person.days), split)];
      return {
        columns: [col("القسم", "text", 20), col("الموظفون", "count", 9), ...SUMMARY(split)], notes: dataNotes(data),
        sections: [{ rows: groups.map(([name, list]) => [name, ...line(list)]), totals: ["المجموع", ...values(line(data.people))] }],
      };
    },
  },
} satisfies Record<string, AttendanceReport>;

export type AttendanceReportKey = keyof typeof ATTENDANCE_REPORTS;
export const isAttendanceReport = (key: string): key is AttendanceReportKey => Object.hasOwn(ATTENDANCE_REPORTS, key);

export function attendanceReport(key: AttendanceReportKey, company: string, data: Attendance): Report {
  const { title, build } = ATTENDANCE_REPORTS[key];
  return { title, company, from: data.from, to: data.to, ...build(data) };
}

/** ملف واحد يكفي موظف الموارد البشرية في نهاية الشهر. */
export const MONTH_BOOK: readonly AttendanceReportKey[] = ["month-summary", "followup", "month-status", "employee-card", "punch-log"];

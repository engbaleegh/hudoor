import { type DayResult, type ShiftRule, computeDays, withoutRepeats } from "./compute";
import { addDays, dayOf, daysBetween, toDate, weekday } from "./dates";

export interface Span {
  /** YYYY-MM-DD */
  from: string;
  to: string;
}

export interface PersonInput {
  id: string;
  pin: string;
  name: string;
  position?: string;
  department?: string;
  departmentId?: string;
  /** دوامه المعتاد */
  shiftId?: string;
  /** فارغ: من أول بصمة له */
  startDate?: string;
  endDate?: string;
  firstPunch?: Date;
  /** آخر بصمة له حتى نهاية المدة */
  lastPunch?: Date;
  leaves: (Span & { label: string })[];
  /** وقت ساعة الجهاز محفوظ كأنه UTC، مرتبة تصاعديًا */
  punches: Date[];
}

export interface AttendanceInput extends Span {
  people: PersonInput[];
  shifts: ShiftRule[];
  /** الأحدث أولًا */
  overrides: (Span & { shiftId: string; employeeId?: string; departmentId?: string })[];
  holidays: (Span & { name: string })[];
  /** آخر وقت نعرف بصماته: وقت آخر سحب. ما بعده لا يُحسب غيابًا */
  now: Date;
}

export interface PersonDays {
  id: string;
  pin: string;
  name: string;
  position: string;
  department: string;
  days: DayResult[];
}

export interface Attendance extends Span {
  people: PersonDays[];
  /** لا بصمة لهم ولا إجازة في المدة كلها؛ غالبًا تركوا العمل أو لم يبدؤوا */
  inactive: { pin: string; name: string }[];
  /** أيام عمل لم يبصم فيها أحد، حسبناها عطلة */
  silentDays: string[];
}

const byPin = (a: { pin: string }, b: { pin: string }) => a.pin.localeCompare(b.pin, "en", { numeric: true });
const QUIET_DAYS = 14;
const covers = (span: Span, day: string) => span.from <= day && span.to >= day;

export function computeAttendance(input: AttendanceInput): Attendance {
  const { from, to } = input;
  const start = toDate(from).getTime();
  const minutes = (date: Date) => Math.floor((date.getTime() - start) / 60_000);
  const now = minutes(input.now);
  const dates = daysBetween(from, to);
  const rules = new Map(input.shifts.map((shift) => [shift.id, shift]));

  const seen = (person: PersonInput) =>
    person.punches.some((punch) => covers(input, dayOf(punch))) || person.leaves.some((leave) => leave.from <= to && leave.to >= from);
  // من لم يبصم أسبوعين فأكثر غالبًا ليس على رأس العمل؛ نذكر اسمه بدل أن نملأ التقرير بغيابه
  const quiet = (person: PersonInput) =>
    !seen(person) && !person.startDate && (dates.length > QUIET_DAYS || !person.lastPunch || dayOf(person.lastPunch) < addDays(from, -QUIET_DAYS));
  const employed = input.people
    .filter((person) => (!person.startDate || person.startDate <= to) && (!person.endDate || person.endDate >= from)).sort(byPin);
  const active = employed.filter((person) => !quiet(person));
  const inactive = employed.filter(quiet).map(({ pin, name }) => ({ pin, name }));

  const plan = (person: PersonInput, date: string) => {
    const now = input.overrides.filter((override) => covers(override, date));
    const special =
      now.find((override) => override.employeeId === person.id) ??
      now.find((override) => override.departmentId && override.departmentId === person.departmentId) ??
      now.find((override) => !override.employeeId && !override.departmentId);
    return rules.get(special?.shiftId ?? person.shiftId ?? "") ?? null;
  };

  // يوم عمل لم يبصم فيه أحد من عدة موظفين: عطلة أو عطل في الجهاز، لا غياب جماعي
  const punched = new Set(active.flatMap((person) => person.punches.map(dayOf)));
  const lastKnown = dayOf(input.now);
  const silentDays = active.length < 3 ? [] : dates.filter((date) =>
    date < lastKnown && !punched.has(date) && !input.holidays.some((holiday) => covers(holiday, date)) &&
    active.some((person) => {
      const shift = plan(person, date);
      return shift && !shift.restDays.includes(weekday(date));
    }));

  const people = active.map((person) => {
    const begins = person.startDate ?? (person.firstPunch ? dayOf(person.firstPunch) : from);
    const days = dates.map((date) => ({
      date,
      shift: plan(person, date),
      holiday: input.holidays.find((holiday) => covers(holiday, date))?.name ?? (silentDays.includes(date) ? "لم يبصم أحد" : undefined),
      leave: person.leaves.find((leave) => covers(leave, date))?.label,
      outside: date < begins || (!!person.endDate && date > person.endDate),
    }));
    return {
      id: person.id, pin: person.pin, name: person.name, position: person.position ?? "", department: person.department ?? "",
      days: computeDays(days, person.punches.map(minutes), now),
    };
  });
  return { from, to, people, inactive, silentDays };
}

/** المدة التي يلزم قراءة بصماتها، لأن الوردية الليلية تمتد خارج المدة. */
export const punchRange = ({ from, to }: Span) => ({ gte: toDate(addDays(from, -1)), lt: toDate(addDays(to, 3)) });

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const roundTo = (value: number, step: number) => (Math.round(value / step) * step) % 1440;

/**
 * يستنتج الدوام من البصمات نفسها، ليبدأ المستخدم من اقتراح قريب بدل نموذج فارغ.
 * يعمل للدوام النهاري؛ يعيد null إذا كانت البصمات قليلة.
 */
export function suggestShift(people: { punches: Date[] }[]): Omit<ShiftRule, "id" | "name"> | null {
  const days: { weekday: number; marks: number[] }[] = [];
  for (const person of people) {
    for (const [day, punches] of Map.groupBy(person.punches, dayOf)) {
      const marks = withoutRepeats(punches.map((punch) => punch.getUTCHours() * 60 + punch.getUTCMinutes()));
      if (marks.length > 1) days.push({ weekday: weekday(day), marks });
    }
  }
  if (days.length < 10) return null;

  const full = days.filter((day) => day.marks.length === 4);
  // فترتان إذا كان أكثر من ثلث الأيام فيه أربع بصمات
  const split = full.length > days.length / 3;
  const base = split ? full : days;
  const at = (index: number, step = 30) => roundTo(median(base.map((day) => day.marks.at(index)!)), step);
  const counts = Array.from({ length: 7 }, (_, day) => days.filter((item) => item.weekday === day).length);
  const usual = median(counts);
  const breakStart = split ? at(1) : null;
  const breakEnd = split ? at(2) : null;
  return {
    startMinute: at(0), endMinute: at(-1), ...(breakStart === breakEnd ? { breakStart: null, breakEnd: null } : { breakStart, breakEnd }), breakMinutes: 0,
    graceLate: 10, graceEarly: 10, overtimeAfter: 30, restDays: counts.flatMap((count, day) => (count < usual / 5 ? [day] : [])),
  };
}

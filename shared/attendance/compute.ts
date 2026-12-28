import { weekday } from "./dates";

/** الأوقات بالدقائق من منتصف الليل. النهاية قبل البداية تعني أن الدوام يمتد لليوم التالي. */
export interface ShiftRule {
  id: string;
  name: string;
  startMinute: number;
  endMinute: number;
  /** دوام من فترتين: يخرج الموظف في breakStart ويعود في breakEnd ويبصم في المرتين */
  breakStart: number | null;
  breakEnd: number | null;
  /** استراحة دون بصمة، للدوام المتصل فقط */
  breakMinutes: number;
  graceLate: number;
  graceEarly: number;
  overtimeAfter: number | null;
  restDays: number[];
}

export type Status =
  | "PRESENT" | "LATE" | "EARLY" | "PARTIAL" | "ABSENT" | "MISSING"
  | "LEAVE" | "HOLIDAY" | "REST" | "PENDING" | "NONE";

export interface DayInput {
  /** YYYY-MM-DD */
  date: string;
  shift: ShiftRule | null;
  holiday?: string;
  leave?: string;
  /** قبل تعيينه أو بعد انتهاء عمله */
  outside?: boolean;
}

export interface Period {
  in: number | null;
  out: number | null;
}

export interface DayResult {
  date: string;
  shift: ShiftRule | null;
  status: Status;
  /** اسم العطلة أو نوع الإجازة */
  reason?: string;
  /** كل الأوقات بالدقائق من منتصف ليل date؛ أكبر من 1440 يعني اليوم التالي */
  punches: number[];
  /** فترة واحدة، أو فترتان لمن دوامه على فترتين */
  periods: Period[];
  clockIn: number | null;
  clockOut: number | null;
  /** البصمات الناقصة، مثل «خروج الفترة الأولى» */
  missing: string[];
  /** رقم الفترة التي غابها كاملة (من 0) */
  absentPeriods: number[];
  /** بصم أول الدوام وآخره ولم يبصم للاستراحة */
  breakNotPunched: boolean;
  duty: number;
  worked: number;
  regular: number;
  late: number;
  early: number;
  overtime: number;
  absence: number;
}

/** بصمات متتالية خلال هذه الدقائق تُحسب بصمة واحدة (يضع الموظف إصبعه أكثر من مرة). */
export const REPEAT_MINUTES = 5;

export function withoutRepeats(punches: number[]): number[] {
  const kept: number[] = [];
  for (const punch of punches) {
    if (kept.length === 0 || punch - kept.at(-1)! >= REPEAT_MINUTES) kept.push(punch);
  }
  return kept;
}

/** فترات الدوام مرتبة، وما بعد منتصف الليل أكبر من 1440. */
export function periodsOf(shift: ShiftRule): { start: number; end: number }[] {
  const after = (value: number, previous: number) => (value <= previous ? value + 1440 : value);
  const start = shift.startMinute;
  if (shift.breakStart === null || shift.breakEnd === null) return [{ start, end: after(shift.endMinute, start) }];
  const breakStart = after(shift.breakStart, start);
  const breakEnd = after(shift.breakEnd, breakStart);
  return [{ start, end: breakStart }, { start: breakEnd, end: after(shift.endMinute, breakEnd) }];
}

function span(shift: ShiftRule | null): { start: number; end: number } {
  if (!shift) return { start: 0, end: 1440 };
  const periods = periodsOf(shift);
  return { start: periods[0].start, end: periods.at(-1)!.end };
}

/**
 * يوزع البصمات على خانات الدخول والخروج المتوقعة دون تغيير ترتيبها،
 * ويختار التوزيع الأقرب لأوقات الدوام. فمن بصم 8:00 و20:00 فقط
 * يُعرف أنه دخول الأولى وخروج الثانية، لا دخول الأولى وخروجها.
 */
function assign(punches: number[], expected: number[]): (number | null)[] {
  const slots = expected.length;
  // البصمات الزائدة: الأولى والأخيرة ثابتتان، ونختار ما بينهما
  const fixed = punches.length >= slots;
  let best: (number | null)[] = expected.map(() => null);
  let bestCost = Infinity;
  const place = (slot: number, from: number, used: number, cost: number, chosen: (number | null)[]) => {
    if (cost >= bestCost) return;
    if (slot === slots) {
      if (used === Math.min(punches.length, slots)) [best, bestCost] = [chosen, cost];
      return;
    }
    if (!fixed) place(slot + 1, from, used, cost, [...chosen, null]);
    const first = fixed && slot === 0 ? 0 : fixed && slot === slots - 1 ? punches.length - 1 : from;
    const last = fixed && slot === 0 ? 0 : punches.length - 1;
    for (let i = Math.max(first, from); i <= last; i++) {
      place(slot + 1, i + 1, used + 1, cost + Math.abs(punches[i] - expected[slot]), [...chosen, punches[i]]);
    }
  };
  place(0, 0, 0, 0, []);
  return best;
}

/** مجموع الوقت بين كل دخول وخروج، لمن يعمل في يوم ليس عليه فيه دوام. */
function pairedTime(punches: number[]): number {
  if (punches.length < 2) return 0;
  if (punches.length % 2) return punches.at(-1)! - punches[0];
  return punches.reduce((sum, punch, i) => sum + (i % 2 ? punch : -punch), 0);
}

/**
 * يحسب أيامًا متتالية لموظف واحد.
 *
 * كل بصمة تتبع يومًا واحدًا بالضبط: الحد بين يومين هو منتصف المدة بين نهاية دوام
 * اليوم وبداية دوام الغد. لذلك تعمل الوردية الليلية وساعات الإضافي الطويلة
 * دون إعدادات، ولا تضيع أي بصمة.
 *
 * @param punches دقائق من منتصف ليل أول يوم في days، مرتبة تصاعديًا
 * @param now     الدقيقة الحالية بالمرجع نفسه
 */
export function computeDays(days: DayInput[], punches: number[], now: number): DayResult[] {
  const spans = days.map((day) => span(day.shift));
  const boundaryAfter = (i: number) => {
    const next = spans[i + 1] ?? spans[i];
    return i * 1440 + (spans[i].end + next.start + 1440) / 2;
  };

  let cursor = 0;
  const from = days.length ? (spans[0].end - 1440 + spans[0].start) / 2 : 0;
  while (cursor < punches.length && punches[cursor] < from) cursor++;

  return days.map((day, i) => {
    const until = boundaryAfter(i);
    const own: number[] = [];
    for (; cursor < punches.length && punches[cursor] < until; cursor++) {
      own.push(punches[cursor] - i * 1440);
    }
    return computeDay(day, withoutRepeats(own), now - i * 1440);
  });
}

const PERIOD_NAMES = ["الفترة الأولى", "الفترة الثانية"];

function computeDay(day: DayInput, punches: number[], now: number): DayResult {
  const { shift } = day;
  const result: DayResult = {
    date: day.date, shift, status: "NONE", punches, periods: [{ in: null, out: null }], clockIn: null, clockOut: null,
    missing: [], absentPeriods: [], breakNotPunched: false,
    duty: 0, worked: 0, regular: 0, late: 0, early: 0, overtime: 0, absence: 0,
  };

  // يوم ليس عليه فيه دوام: ما عمله فيه كله إضافي
  const free = day.outside
    ? "NONE"
    : day.leave ? "LEAVE" : day.holiday ? "HOLIDAY" : shift?.restDays.includes(weekday(day.date)) ? "REST" : null;
  if (free || !shift) {
    result.clockIn = punches[0] ?? null;
    result.clockOut = punches.length > 1 ? punches.at(-1)! : null;
    result.periods = [{ in: result.clockIn, out: result.clockOut }];
    result.worked = pairedTime(punches);
    if (free) {
      result.status = free;
      result.reason = day.leave ?? day.holiday;
      if (free !== "NONE" && shift?.overtimeAfter != null) result.overtime = result.worked;
    } else if (punches.length) {
      result.status = punches.length > 1 ? "PRESENT" : "MISSING";
      if (punches.length === 1) result.missing.push("خروج");
    }
    return result;
  }

  const plan = periodsOf(shift);
  const split = plan.length === 2;
  const end = plan.at(-1)!.end;
  const slots = assign(punches, plan.flatMap((period) => [period.start, period.end]));
  const periods = plan.map((_, i): Period => ({ in: slots[i * 2], out: slots[i * 2 + 1] }));
  const lengths = plan.map((period) => period.end - period.start);
  result.periods = periods;
  result.clockIn = periods[0].in;
  result.clockOut = periods.at(-1)!.out;
  result.duty = split ? lengths[0] + lengths[1] : Math.max(0, lengths[0] - shift.breakMinutes);

  if (punches.length === 0) {
    result.status = now >= end ? "ABSENT" : "PENDING";
    if (now >= end) {
      result.absence = result.duty;
      result.absentPeriods = plan.map((_, i) => i);
    }
    return result;
  }

  result.breakNotPunched = split && periods[0].in !== null && periods[1].out !== null && periods[0].out === null && periods[1].in === null;

  plan.forEach((period, i) => {
    const mark = periods[i];
    const label = (kind: string) => (split ? `${kind} ${PERIOD_NAMES[i]}` : kind);
    // قبل نهاية الفترة قد يعود الموظف، فلا نحكم على خروجه ولا على غيابه
    const over = now >= period.end;
    if (mark.in === null && mark.out === null) {
      if (over) {
        result.absentPeriods.push(i);
        result.absence += lengths[i];
      }
      return;
    }
    if (over && !result.breakNotPunched) {
      if (mark.in === null) result.missing.push(label("دخول"));
      if (mark.out === null) result.missing.push(label("خروج"));
    }
    if (mark.in !== null && mark.in - period.start > shift.graceLate) result.late += Math.min(mark.in, period.end) - period.start;
    if (mark.out !== null && over && period.end - mark.out > shift.graceEarly) result.early += period.end - Math.max(mark.out, period.start);
    if (mark.in !== null && mark.out !== null) {
      const inside = Math.max(0, Math.min(mark.out, period.end) - Math.max(mark.in, period.start));
      // الاستراحة تُخصم ممن حضر أكثر من نصف الدوام فقط
      const rest = !split && inside > lengths[0] / 2 ? shift.breakMinutes : 0;
      result.regular += inside - rest;
      result.worked += Math.max(0, mark.out - mark.in - rest);
    }
  });

  const { clockIn, clockOut } = result;
  if (result.breakNotPunched && clockIn !== null && clockOut !== null) {
    // نخصم الاستراحة المقررة، لأننا لا نعرف متى خرج ومتى عاد
    const rest = plan[1].start - plan[0].end;
    result.worked = Math.max(0, clockOut - clockIn - rest);
    result.regular = Math.max(0, Math.min(clockOut, end) - Math.max(clockIn, plan[0].start) - rest);
  }
  const lastIn = periods.at(-1)!.in ?? (result.breakNotPunched ? clockIn : null);
  if (clockOut !== null && lastIn !== null && shift.overtimeAfter !== null) {
    const extra = clockOut - Math.max(end, lastIn);
    if (extra > 0 && extra >= shift.overtimeAfter) result.overtime = extra;
  }

  result.status = result.missing.length ? "MISSING"
    : result.absentPeriods.length ? "PARTIAL"
    : result.late ? "LATE"
    : result.early ? "EARLY" : "PRESENT";
  return result;
}

/** سطر يشرح ما يحتاج متابعة في هذا اليوم؛ فارغ إذا لم يكن شيء. */
export function remarks(day: DayResult): string {
  const notes: string[] = [];
  if (day.status === "HOLIDAY" && day.reason) notes.push(day.reason);
  if (day.status === "LEAVE") notes.push(`إجازة ${day.reason}`);
  if (["HOLIDAY", "LEAVE", "REST"].includes(day.status) && day.punches.length) notes.push("عمل في يوم راحته");
  if (day.missing.length) notes.push(`بصمة ناقصة: ${day.missing.join(" و")}`);
  if (day.status !== "ABSENT") for (const i of day.absentPeriods) notes.push(`غاب ${PERIOD_NAMES[i]}`);
  if (day.breakNotPunched) notes.push("لم يبصم للاستراحة");
  return notes.join("، ");
}

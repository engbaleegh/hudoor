import { weekday } from "./dates";

export interface ShiftRule {
  id: string;
  name: string;
  startMinute: number;
  endMinute: number;
  graceLate: number;
  graceEarly: number;
  breakMinutes: number;
  overtimeAfter: number | null;
  restDays: number[];
}

export type Status =
  | "PRESENT" | "LATE" | "EARLY" | "ABSENT" | "MISSING"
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

export interface DayResult {
  date: string;
  shift: ShiftRule | null;
  status: Status;
  /** اسم العطلة أو نوع الإجازة */
  reason?: string;
  /** كل الأوقات بالدقائق من منتصف ليل date؛ أكبر من 1440 يعني اليوم التالي */
  punches: number[];
  clockIn: number | null;
  clockOut: number | null;
  missing: "in" | "out" | null;
  duty: number;
  total: number;
  worked: number;
  regular: number;
  late: number;
  early: number;
  overtime: number;
  absence: number;
}

/** بصمتان خلال هذه الدقائق تُحسبان بصمة واحدة (يضع الموظف إصبعه مرتين). */
const REPEAT_MINUTES = 3;

function span(shift: ShiftRule | null): { start: number; end: number } {
  if (!shift) return { start: 0, end: 1440 };
  const end = shift.endMinute <= shift.startMinute ? shift.endMinute + 1440 : shift.endMinute;
  return { start: shift.startMinute, end };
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
    return computeDay(day, own, now - i * 1440);
  });
}

function computeDay(day: DayInput, punches: number[], now: number): DayResult {
  const { shift } = day;
  const { start, end } = span(shift);
  const result: DayResult = {
    date: day.date, shift, status: "NONE", punches, clockIn: null, clockOut: null, missing: null,
    duty: 0, total: 0, worked: 0, regular: 0, late: 0, early: 0, overtime: 0, absence: 0,
  };

  const first = punches[0];
  const last = punches.at(-1);
  if (first !== undefined && last !== undefined) {
    if (last - first >= REPEAT_MINUTES) {
      result.clockIn = first;
      result.clockOut = last;
    } else if (shift && first > (start + end) / 2) {
      result.clockOut = first;
      result.missing = "in";
    } else {
      result.clockIn = first;
      result.missing = "out";
    }
  }
  const { clockIn, clockOut } = result;
  const complete = clockIn !== null && clockOut !== null;
  if (complete) result.total = clockOut - clockIn;

  // يوم ليس عليه فيه دوام: ما عمله فيه كله إضافي
  const free = day.outside
    ? "NONE"
    : day.leave ? "LEAVE" : day.holiday ? "HOLIDAY" : shift?.restDays.includes(weekday(day.date)) ? "REST" : null;
  if (free) {
    result.status = free;
    result.reason = day.leave ?? day.holiday;
    result.missing = null;
    if (complete && free !== "NONE") {
      result.worked = result.total;
      if (shift?.overtimeAfter != null) result.overtime = result.total;
    }
    return result;
  }

  if (!shift) {
    result.worked = result.total;
    result.status = punches.length === 0 ? "NONE" : complete ? "PRESENT" : "MISSING";
    return result;
  }

  result.duty = Math.max(0, end - start - shift.breakMinutes);
  const over = now >= end;

  if (punches.length === 0) {
    result.status = over ? "ABSENT" : "PENDING";
    if (over) result.absence = result.duty;
    return result;
  }

  if (clockIn !== null && clockIn - start > shift.graceLate) result.late = Math.min(clockIn, end) - start;
  // قبل نهاية الدوام قد يعود الموظف، فلا نحكم على خروجه
  if (clockOut !== null && over && end - clockOut > shift.graceEarly) result.early = end - Math.max(clockOut, start);
  if (!over) result.missing = null;

  if (complete) {
    const inside = Math.max(0, Math.min(clockOut, end) - Math.max(clockIn, start));
    // الاستراحة تُخصم ممن حضر أكثر من نصف الدوام فقط
    const rest = inside > (end - start) / 2 ? shift.breakMinutes : 0;
    result.regular = inside - rest;
    result.worked = Math.max(0, result.total - rest);
    const extra = clockOut - Math.max(end, clockIn);
    if (shift.overtimeAfter !== null && extra > 0 && extra >= shift.overtimeAfter) result.overtime = extra;
  }

  result.status = result.missing ? "MISSING" : result.late ? "LATE" : result.early ? "EARLY" : "PRESENT";
  return result;
}

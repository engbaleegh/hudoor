import { describe, expect, it } from "vitest";
import { type DayInput, type ShiftRule, computeDays } from "@shared/attendance/compute";
import { parseClock, wallNow } from "@shared/attendance/dates";
import { type AttendanceInput, computeAttendance, suggestShift } from "@shared/attendance/people";

const day: ShiftRule = {
  id: "d", name: "صباحي", startMinute: 480, endMinute: 960, graceLate: 10, graceEarly: 10,
  breakStart: null, breakEnd: null, breakMinutes: 60, overtimeAfter: 30, restDays: [5],
};
const night: ShiftRule = { ...day, id: "n", name: "ليلي", startMinute: 22 * 60, endMinute: 6 * 60, breakMinutes: 0 };
const LATER = 1e9;
// 2026-12-21 اثنين، 2026-12-25 جمعة
const one = (times: string[], extra: Partial<DayInput> = {}, now = LATER) =>
  computeDays([{ date: "2026-12-21", shift: day, ...extra }], times.map(parseClock), now)[0];

describe("حساب يوم واحد", () => {
  it("حضور كامل مع خصم الاستراحة", () => {
    expect(one(["07:55", "16:05"])).toMatchObject({ status: "PRESENT", late: 0, early: 0, regular: 420, worked: 430, overtime: 0, duty: 420 });
  });
  it("السماح: عند الحد لا تأخير، وبعده يُحسب من بداية الدوام", () => {
    expect(one(["08:10", "16:00"]).late).toBe(0);
    expect(one(["08:11", "16:00"])).toMatchObject({ status: "LATE", late: 11 });
  });
  it("خروج مبكر", () => {
    expect(one(["08:00", "15:50"]).early).toBe(0);
    expect(one(["08:00", "15:00"])).toMatchObject({ status: "EARLY", early: 60, regular: 360 });
  });
  it("إضافي بعد تجاوز الحد", () => {
    expect(one(["08:00", "16:29"]).overtime).toBe(0);
    expect(one(["08:00", "18:00"])).toMatchObject({ overtime: 120, regular: 420, status: "PRESENT" });
    expect(one(["08:00", "18:00"], { shift: { ...day, overtimeAfter: null } }).overtime).toBe(0);
  });
  it("إضافي طويل حتى 23:00 لا يضيع", () => expect(one(["08:00", "23:00"]).overtime).toBe(420));
  it("غياب", () => expect(one([])).toMatchObject({ status: "ABSENT", absence: 420 }));
  it("بصمة واحدة: تُعرف من قربها لبداية الدوام أو نهايته", () => {
    expect(one(["08:02"])).toMatchObject({ status: "MISSING", missing: ["خروج"], clockIn: 482, clockOut: null });
    expect(one(["16:02"])).toMatchObject({ status: "MISSING", missing: ["دخول"], clockIn: null, clockOut: 962 });
  });
  it("بصمتان متتاليتان تُحسبان واحدة", () => expect(one(["08:00", "08:01"]).missing).toEqual(["خروج"]));
  it("بصمات كثيرة: الأولى دخول والأخيرة خروج", () =>
    expect(one(["08:00", "12:00", "13:00", "16:00"])).toMatchObject({ clockIn: 480, clockOut: 960 }));
  it("جاء بعد نهاية الدوام: لا قيم سالبة", () => {
    const result = one(["17:00", "19:00"]);
    expect(result).toMatchObject({ regular: 0, late: 480, early: 0, overtime: 120 });
  });
});

describe("اليوم الجاري", () => {
  it("لا غياب قبل نهاية الدوام", () => {
    expect(one([], {}, parseClock("10:00")).status).toBe("PENDING");
    expect(one([], {}, parseClock("16:00")).status).toBe("ABSENT");
  });
  it("داخل العمل ليس بصمة ناقصة", () => expect(one(["08:00"], {}, parseClock("11:00"))).toMatchObject({ status: "PRESENT", missing: [] }));
  it("خرج وقد يعود", () => expect(one(["08:00", "12:00"], {}, parseClock("13:00")).early).toBe(0));
});

describe("أيام بلا دوام", () => {
  it("عطلة وإجازة وراحة", () => {
    expect(one([], { holiday: "العيد" })).toMatchObject({ status: "HOLIDAY", reason: "العيد", absence: 0 });
    expect(one([], { leave: "سنوية" })).toMatchObject({ status: "LEAVE", absence: 0 });
    expect(one([], { date: "2026-12-25" })).toMatchObject({ status: "REST", absence: 0 });
    expect(one([], { outside: true }).status).toBe("NONE");
  });
  it("العمل في يوم الراحة كله إضافي", () =>
    expect(one(["09:00", "13:00"], { date: "2026-12-25" })).toMatchObject({ status: "REST", overtime: 240 }));
  it("بلا دوام محدد", () => {
    expect(one([], { shift: null }).status).toBe("NONE");
    expect(one(["09:00", "17:00"], { shift: null })).toMatchObject({ status: "PRESENT", worked: 480 });
  });
});

describe("وردية ليلية", () => {
  const at = (index: number, time: string) => index * 1440 + parseClock(time);
  const days: DayInput[] = ["2026-12-21", "2026-12-22", "2026-12-23"].map((date) => ({ date, shift: night }));
  it("الخروج صباحًا يتبع يوم البداية", () => {
    const result = computeDays(days, [at(0, "06:03"), at(0, "21:55"), at(1, "06:05"), at(1, "22:20"), at(2, "06:00")], LATER);
    expect(result[0]).toMatchObject({ status: "PRESENT", clockIn: 1315, clockOut: 1805, regular: 480 });
    expect(result[1]).toMatchObject({ status: "LATE", late: 20 });
    expect(result[2].status).toBe("ABSENT");
  });
  it("آخر ليلة قبل يوم الراحة", () => {
    const week: DayInput[] = ["2026-12-24", "2026-12-25"].map((date) => ({ date, shift: night }));
    const result = computeDays(week, [at(0, "22:00"), at(1, "06:00")], LATER);
    expect(result.map((r) => r.status)).toEqual(["PRESENT", "REST"]);
    expect(result[1].overtime).toBe(0);
  });
  it("تبديل من ليلي إلى صباحي", () => {
    const mixed: DayInput[] = [{ date: "2026-12-21", shift: night }, { date: "2026-12-22", shift: { ...day, startMinute: 840, endMinute: 1320 } }];
    const result = computeDays(mixed, [at(0, "22:00"), at(1, "06:00"), at(1, "14:00"), at(1, "22:00")], LATER);
    expect(result.map((r) => r.status)).toEqual(["PRESENT", "PRESENT"]);
  });
});

it("ساعة الشركة", () => {
  expect(wallNow("Asia/Riyadh", new Date("2026-12-25T22:30:00Z")).toISOString()).toBe("2026-12-26T01:30:00.000Z");
});

describe("دوام على فترتين", () => {
  const split: ShiftRule = { ...day, breakMinutes: 0, endMinute: 1200, breakStart: 720, breakEnd: 960 };
  const two = (times: string[], now = LATER) => one(times, { shift: split }, now);
  it("يوم كامل بأربع بصمات ومعها تكرار", () => {
    expect(computeDays([{ date: "2026-12-21", shift: split }], ["07:55", "07:55", "07:56", "12:00", "15:58", "20:00", "20:01"].map(parseClock), LATER)[0])
      .toMatchObject({ status: "PRESENT", periods: [{ in: 475, out: 720 }, { in: 958, out: 1200 }], duty: 480, worked: 487, regular: 480, late: 0, overtime: 0 });
  });
  it("تأخير في الفترتين يُجمع", () => expect(two(["08:20", "12:00", "16:30", "20:00"])).toMatchObject({ status: "LATE", late: 50, regular: 430 }));
  it("حضر الصباح وغاب المساء", () => expect(two(["08:00", "12:00"])).toMatchObject({ status: "PARTIAL", absentPeriods: [1], absence: 240, worked: 240, missing: [] }));
  it("نسي بصمة العودة", () => expect(two(["08:00", "12:00", "20:00"])).toMatchObject({ status: "MISSING", missing: ["دخول الفترة الثانية"], worked: 240 }));
  it("بصم أول اليوم وآخره فقط: تُخصم الاستراحة ولا تُعد مخالفة", () =>
    expect(two(["08:00", "20:00"])).toMatchObject({ status: "PRESENT", breakNotPunched: true, worked: 480, regular: 480, missing: [] }));
  it("بصمة واحدة وسط اليوم", () => expect(two(["12:02"])).toMatchObject({ status: "MISSING", missing: ["دخول الفترة الأولى"], absentPeriods: [1] }));
  it("بصمات زائدة", () => expect(two(["08:00", "10:00", "10:20", "12:00", "16:00", "20:00"])).toMatchObject({ periods: [{ in: 480, out: 720 }, { in: 960, out: 1200 }] }));
  it("أثناء الاستراحة لا نحكم على المساء", () => expect(two(["08:00", "12:00"], parseClock("14:00"))).toMatchObject({ status: "PRESENT", absentPeriods: [] }));
  it("غياب كامل", () => expect(two([])).toMatchObject({ status: "ABSENT", absence: 480 }));
  it("إضافي بعد الفترة الثانية", () => expect(two(["08:00", "12:00", "16:00", "21:00"]).overtime).toBe(60));
});

describe("مجموعة موظفين", () => {
  const at = (date: string, ...times: string[]) => times.map((time) => new Date(`${date}T${time}:00Z`));
  const person = (pin: string, punches: Date[], extra = {}) => ({ id: pin, pin, name: pin, shiftId: "d", leaves: [], punches, firstPunch: punches[0], lastPunch: punches.at(-1), ...extra });
  const run = (people: ReturnType<typeof person>[], extra: Partial<AttendanceInput> = {}) =>
    computeAttendance({ from: "2026-12-20", to: "2026-12-24", people, shifts: [day], overrides: [], holidays: [], now: new Date("2026-12-24T23:00:00Z"), ...extra });
  const usual = [...at("2026-12-20", "08:00", "16:00"), ...at("2026-12-22", "08:00", "16:00")];

  it("يوم لم يبصم فيه أحد عطلة، ومن غاب وحده غائب", () => {
    const data = run([person("1", usual), person("2", usual), person("3", at("2026-12-20", "08:00", "16:00"))]);
    expect(data.silentDays).toEqual(["2026-12-21", "2026-12-23"]);
    expect(data.people.map((item) => item.days[2].status)).toEqual(["PRESENT", "PRESENT", "ABSENT"]);
  });
  it("لا نحكم على ما بعد آخر سحب", () => {
    const data = run([person("1", usual)], { now: new Date("2026-12-22T17:00:00Z") });
    expect(data.people[0].days.slice(3).map((item) => item.status)).toEqual(["PENDING", "PENDING"]);
  });
  it("من ترك العمل يُذكر اسمه فقط، ومن غاب اليوم يبقى", () => {
    const old = person("7", [], { firstPunch: new Date("2026-01-01T08:00:00Z"), lastPunch: new Date("2026-06-01T08:00:00Z") });
    const recent = person("8", [], { firstPunch: new Date("2026-01-01T08:00:00Z"), lastPunch: new Date("2026-12-19T16:00:00Z") });
    const data = run([person("1", usual), old, recent]);
    expect(data.inactive).toEqual([{ pin: "7", name: "7" }]);
    expect(data.people.map((item) => item.pin)).toEqual(["1", "8"]);
  });
  it("يستنتج الدوام من البصمات", () => {
    const punches: Date[] = [];
    for (let i = 1; i <= 28; i++) {
      const date = `2026-11-${String(i).padStart(2, "0")}`;
      if (new Date(`${date}T00:00:00Z`).getUTCDay() !== 5) punches.push(...at(date, "07:56", "07:57", "12:03", "15:55", "20:04"));
    }
    expect(suggestShift([{ punches }])).toMatchObject({ startMinute: 480, breakStart: 720, breakEnd: 960, endMinute: 1200, restDays: [5] });
    expect(suggestShift([{ punches: punches.slice(0, 20) }])).toBeNull();
  });
});

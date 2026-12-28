"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCompany } from "@/lib/auth";
import { parseClock, toDate } from "@shared/attendance/dates";
import { db } from "@/lib/db";
import { ownedRefs } from "@/lib/owned";
import { type Result, UserError, day, idOnly, integer, optionalId, optionalText, optionalTime, run, text, time } from "./result";

const shiftFields = z.object({
  id: optionalId, name: text("اسم الدوام", 60), start: time("بداية الدوام"), end: time("نهاية الدوام"),
  graceLate: integer("سماح التأخير", 0, 240), graceEarly: integer("سماح الخروج", 0, 240), breakMinutes: integer("الاستراحة", 0, 480),
  split: z.literal("on").optional(), breakStart: optionalTime, breakEnd: optionalTime,
  countOvertime: z.literal("on").optional(), overtimeAfter: integer("بداية الإضافي", 0, 480),
  "restDays[]": z.array(z.coerce.number().int().min(0).max(6)).default([]), isDefault: z.literal("on").optional(),
});

export async function saveShift(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(shiftFields, form, async (input) => {
    if (input.start === input.end) throw new UserError("بداية الدوام ونهايته متساويتان");
    if (input.split && (!input.breakStart || !input.breakEnd)) throw new UserError("اكتب نهاية الفترة الأولى وبداية الثانية");
    const data = {
      name: input.name, startMinute: parseClock(input.start), endMinute: parseClock(input.end), graceLate: input.graceLate,
      graceEarly: input.graceEarly, breakMinutes: input.breakMinutes,
      breakStart: input.split ? parseClock(input.breakStart!) : null, breakEnd: input.split ? parseClock(input.breakEnd!) : null, restDays: input["restDays[]"],
      overtimeAfter: input.countOvertime ? input.overtimeAfter : null,
    };
    let id = input.id;
    if (id) {
      await ownedRefs(company.id, { shiftId: id });
      await db.shift.updateMany({ where: { id, companyId: company.id }, data });
    } else {
      id = (await db.shift.create({ data: { ...data, companyId: company.id } })).id;
    }
    if (input.isDefault) await db.company.update({ where: { id: company.id }, data: { defaultShiftId: id } });
    revalidatePath("/shifts");
  });
}

export async function deleteShift(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    if (company.defaultShiftId === id) throw new UserError("هذا هو الدوام الأساسي. اختر دوامًا أساسيًا آخر أولًا");
    await db.shift.deleteMany({ where: { id, companyId: company.id } });
    revalidatePath("/shifts");
    return "حُذف الدوام";
  });
}

const range = z.object({ from: day("تاريخ البداية"), to: day("تاريخ النهاية") });
const ordered = [(data: { from: string; to: string }) => data.from <= data.to, "تاريخ النهاية قبل البداية"] as const;

export async function addOverride(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  const schema = range.extend({ shiftId: text("الدوام"), departmentId: optionalId, employeeId: optionalId }).refine(...ordered);
  return run(schema, form, async ({ from, to, ...refs }) => {
    await ownedRefs(company.id, refs);
    // الأخص يكفي: إذا اختار موظفًا فلا معنى للقسم
    await db.scheduleOverride.create({
      data: { companyId: company.id, shiftId: refs.shiftId, employeeId: refs.employeeId, departmentId: refs.employeeId ? undefined : refs.departmentId, from: toDate(from), to: toDate(to) },
    });
    revalidatePath("/shifts");
    return "أُضيف الدوام المؤقت";
  });
}

export async function deleteOverride(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    await db.scheduleOverride.deleteMany({ where: { id, companyId: company.id } });
    revalidatePath("/shifts");
    return "حُذف";
  });
}

export async function addHoliday(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(range.extend({ name: text("اسم العطلة", 80) }).refine(...ordered), form, async ({ name, from, to }) => {
    await db.holiday.create({ data: { companyId: company.id, name, from: toDate(from), to: toDate(to) } });
    revalidatePath("/leaves");
    return "أُضيفت العطلة";
  });
}

export async function deleteHoliday(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    await db.holiday.deleteMany({ where: { id, companyId: company.id } });
    revalidatePath("/leaves");
    return "حُذفت";
  });
}

export async function addLeave(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  const schema = range.extend({
    employeeId: text("الموظف"), type: z.enum(["ANNUAL", "SICK", "UNPAID", "MISSION", "OTHER"]), note: optionalText(),
  }).refine(...ordered);
  return run(schema, form, async ({ from, to, ...data }) => {
    await ownedRefs(company.id, { employeeId: data.employeeId });
    const clash = await db.leave.count({
      where: { companyId: company.id, employeeId: data.employeeId, from: { lte: toDate(to) }, to: { gte: toDate(from) } },
    });
    if (clash) throw new UserError("للموظف إجازة مسجلة في هذه المدة");
    await db.leave.create({ data: { ...data, companyId: company.id, from: toDate(from), to: toDate(to) } });
    revalidatePath("/leaves");
    return "أُضيفت الإجازة";
  });
}

export async function deleteLeave(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    await db.leave.deleteMany({ where: { id, companyId: company.id } });
    revalidatePath("/leaves");
    return "حُذفت";
  });
}

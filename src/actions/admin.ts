"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { toDate } from "@shared/attendance/dates";
import { db } from "@/lib/db";
import { type Result, UserError, email, idOnly, integer, optionalDay, password, run, text } from "./result";

const TAKEN = "هذا البريد مستخدم من قبل";

export async function createCompany(_: Result, form: FormData): Promise<Result> {
  await requireOwner();
  const schema = z.object({ company: text("اسم الشركة"), name: text("اسم المستخدم"), email, password });
  return run(schema, form, async (data) => {
    const passwordHash = await bcrypt.hash(data.password, 12);
    await db.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: { name: data.company, users: { create: { name: data.name, email: data.email, passwordHash } } },
      });
      // دوام مبدئي حتى تعمل التقارير من أول سحب؛ يعدله العميل من صفحة الدوام
      const shift = await tx.shift.create({
        data: { companyId: company.id, name: "الدوام الرسمي", startMinute: 480, endMinute: 960, restDays: [5, 6] },
      });
      await tx.company.update({ where: { id: company.id }, data: { defaultShiftId: shift.id } });
    });
    revalidatePath("/admin");
    return "أُضيفت الشركة. سلّم المستخدم بريده وكلمة السر";
  }, TAKEN);
}

export async function updateCompany(_: Result, form: FormData): Promise<Result> {
  await requireOwner();
  const schema = idOnly.extend({
    name: text("اسم الشركة"), maxDevices: integer("عدد الأجهزة", 0, 1000), expiresAt: optionalDay, active: z.literal("on").optional(),
  });
  return run(schema, form, async (data) => {
    await db.company.update({
      where: { id: data.id },
      data: { name: data.name, maxDevices: data.maxDevices, expiresAt: data.expiresAt ? toDate(data.expiresAt) : null, active: data.active === "on" },
    });
    revalidatePath("/admin");
  });
}

export async function resetPassword(_: Result, form: FormData): Promise<Result> {
  await requireOwner();
  return run(idOnly.extend({ password }), form, async (data) => {
    const user = await db.user.findUnique({ where: { id: data.id } });
    if (!user || user.role === "OWNER") throw new UserError("المستخدم غير موجود");
    await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(data.password, 12) } });
    await db.session.deleteMany({ where: { userId: user.id } });
    return "تم تغيير كلمة السر";
  });
}

/** يدخل صاحب الخدمة إلى بيانات الشركة لمساعدتها. */
export async function openCompany(form: FormData): Promise<void> {
  const session = await requireOwner();
  const company = await db.company.findUnique({ where: { id: String(form.get("id")) } });
  if (!company) return;
  await db.session.update({ where: { tokenHash: session.tokenHash }, data: { companyId: company.id } });
  redirect("/");
}

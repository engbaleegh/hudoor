"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCompany } from "@/lib/auth";
import { db } from "@/lib/db";
import { type Result, UserError, email, idOnly, password, run, text } from "./result";

export async function saveCompany(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  const timezone = z.string().refine((zone) => Intl.supportedValuesOf("timeZone").includes(zone), "اختر المنطقة الزمنية");
  return run(z.object({ name: text("اسم الشركة"), timezone }), form, async (data) => {
    await db.company.update({ where: { id: company.id }, data });
    revalidatePath("/", "layout");
  });
}

export async function addUser(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(z.object({ name: text("الاسم"), email, password }), form, async (data) => {
    await db.user.create({ data: { name: data.name, email: data.email, passwordHash: await bcrypt.hash(data.password, 12), companyId: company.id } });
    revalidatePath("/settings");
    return "أُضيف المستخدم";
  }, "هذا البريد مستخدم من قبل");
}

export async function removeUser(_: Result, form: FormData): Promise<Result> {
  const { company, user } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    if (id === user.id) throw new UserError("لا يمكنك حذف حسابك");
    await db.user.deleteMany({ where: { id, companyId: company.id, role: "ADMIN" } });
    revalidatePath("/settings");
    return "حُذف المستخدم";
  });
}

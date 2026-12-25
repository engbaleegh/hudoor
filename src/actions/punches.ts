"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { WALL_TIME } from "@shared/protocol";
import { requireCompany } from "@/lib/auth";
import { db } from "@/lib/db";
import { ownedRefs } from "@/lib/owned";
import { savePunches, saveUsers } from "@/lib/punches";
import { type Result, UserError, day, idOnly, run, text, time } from "./result";

export async function addPunch(_: Result, form: FormData): Promise<Result> {
  const { company, user } = await requireCompany();
  const schema = z.object({ employeeId: text("الموظف"), date: day("التاريخ"), time: time("الوقت"), note: text("سبب الإضافة", 200) });
  return run(schema, form, async (data) => {
    await ownedRefs(company.id, { employeeId: data.employeeId });
    await db.punch.create({
      data: { companyId: company.id, employeeId: data.employeeId, at: new Date(`${data.date}T${data.time}:00Z`), source: "MANUAL", note: data.note, createdById: user.id },
    });
    revalidatePath("/punches");
    return "أُضيفت البصمة";
  }, "توجد بصمة لهذا الموظف في الوقت نفسه");
}

/** البصمات اليدوية فقط تُحذف؛ سجل الجهاز لا يُعدّل. */
export async function deletePunch(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    const { count } = await db.punch.deleteMany({ where: { id, companyId: company.id, source: "MANUAL" } });
    if (!count) throw new UserError("تُحذف البصمات المضافة يدويًا فقط");
    revalidatePath("/punches");
    return "حُذفت";
  });
}

const batch = z.array(z.object({ pin: z.string().trim().min(1).max(40), name: z.string().max(120).optional(), at: z.string().regex(WALL_TIME) })).min(1).max(2000);

/** يستقبل دفعة قرأها المتصفح من ملف USB. */
export async function importPunches(rows: unknown): Promise<{ added: number } | { error: string }> {
  const { company } = await requireCompany();
  const parsed = batch.safeParse(rows);
  if (!parsed.success || parsed.data.some((row) => Number.isNaN(Date.parse(`${row.at}Z`)))) return { error: "بيانات الملف غير صحيحة" };
  const names = new Map(parsed.data.filter((row) => row.name).map((row) => [row.pin, row.name!]));
  await saveUsers(company.id, [...names].map(([pin, name]) => ({ pin, name })));
  const added = await savePunches(company.id, parsed.data, { source: "FILE" });
  revalidatePath("/punches");
  return { added };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCompany } from "@/lib/auth";
import { toDate } from "@shared/attendance/dates";
import { db } from "@/lib/db";
import { ownedRefs } from "@/lib/owned";
import { type Result, idOnly, optionalDay, optionalId, optionalText, run, text } from "./result";

const employeeFields = z.object({
  pin: text("رقم الموظف", 40), name: text("اسم الموظف"), position: optionalText(80), departmentId: optionalId, shiftId: optionalId,
  startDate: optionalDay, endDate: optionalDay,
}).refine((data) => !data.startDate || !data.endDate || data.startDate <= data.endDate, "آخر يوم عمل قبل تاريخ التعيين");

export async function saveEmployee(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(employeeFields.and(z.object({ id: optionalId })), form, async ({ id, startDate, endDate, ...fields }) => {
    await ownedRefs(company.id, fields);
    const data = {
      pin: fields.pin, name: fields.name, position: fields.position ?? null, departmentId: fields.departmentId ?? null, shiftId: fields.shiftId ?? null,
      startDate: startDate ? toDate(startDate) : null, endDate: endDate ? toDate(endDate) : null,
    };
    if (id) await db.employee.updateMany({ where: { id, companyId: company.id }, data });
    else await db.employee.create({ data: { ...data, companyId: company.id } });
    revalidatePath("/employees");
  }, "رقم الموظف مستخدم من قبل");
}

export async function moveEmployees(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  const schema = z.object({ "ids[]": z.array(z.string(), "حدد الموظفين أولًا").min(1, "حدد الموظفين أولًا"), departmentId: optionalId });
  return run(schema, form, async (data) => {
    await ownedRefs(company.id, { departmentId: data.departmentId });
    const { count } = await db.employee.updateMany({
      where: { id: { in: data["ids[]"] }, companyId: company.id }, data: { departmentId: data.departmentId ?? null },
    });
    revalidatePath("/employees");
    return `نُقل ${count}`;
  });
}

export async function deleteEmployee(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    await db.employee.deleteMany({ where: { id, companyId: company.id } });
    revalidatePath("/employees");
    return "حُذف الموظف وبصماته";
  });
}

export async function saveDepartment(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(z.object({ id: optionalId, name: text("اسم القسم", 80), shiftId: optionalId }), form, async ({ id, name, shiftId }) => {
    await ownedRefs(company.id, { shiftId });
    const data = { name, shiftId: shiftId ?? null };
    if (id) await db.department.updateMany({ where: { id, companyId: company.id }, data });
    else await db.department.create({ data: { ...data, companyId: company.id } });
    revalidatePath("/shifts");
  }, "يوجد قسم بهذا الاسم");
}

export async function deleteDepartment(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    await db.department.deleteMany({ where: { id, companyId: company.id } });
    revalidatePath("/shifts");
    return "حُذف القسم";
  });
}

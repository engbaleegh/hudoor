import { UserError } from "@/actions/result";
import { db } from "./db";

/** المعرّفات تأتي من المتصفح، فنتأكد أنها لنفس الشركة قبل حفظها. */
export async function ownedRefs(companyId: string, refs: { departmentId?: string; shiftId?: string; employeeId?: string }) {
  const { departmentId, shiftId, employeeId } = refs;
  const [department, shift, employee] = await Promise.all([
    departmentId ? db.department.count({ where: { id: departmentId, companyId } }) : 1,
    shiftId ? db.shift.count({ where: { id: shiftId, companyId } }) : 1,
    employeeId ? db.employee.count({ where: { id: employeeId, companyId } }) : 1,
  ]);
  if (!department) throw new UserError("القسم غير موجود");
  if (!shift) throw new UserError("الدوام غير موجود");
  if (!employee) throw new UserError("الموظف غير موجود");
}

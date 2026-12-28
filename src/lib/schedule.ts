import type { Company } from "@/generated/prisma/client";
import { dayOf, toDate, wallNow } from "@shared/attendance/dates";
import { LEAVE_LABEL } from "@shared/attendance/labels";
import { type Attendance, computeAttendance, punchRange } from "@shared/attendance/people";
import { db } from "./db";

export interface Filter {
  from: string;
  to: string;
  departmentId?: string;
  employeeId?: string;
}

const days = <T extends { from: Date; to: Date }>(item: T) => ({ ...item, from: dayOf(item.from), to: dayOf(item.to) });

/** يحسب حضور الموظفين في المدة من البصمات مباشرة، فأي تعديل في الدوام أو الإجازات يظهر فورًا. */
export async function loadAttendance(company: Company, filter: Filter): Promise<Attendance> {
  const companyId = company.id;
  const range = { from: { lte: toDate(filter.to) }, to: { gte: toDate(filter.from) } };

  const employees = await db.employee.findMany({
    where: {
      companyId, id: filter.employeeId, departmentId: filter.departmentId,
      OR: [{ endDate: null }, { endDate: { gte: toDate(filter.from) } }],
    },
    include: { department: true },
  });
  const employeeId = { in: employees.map((employee) => employee.id) };
  const [shifts, overrides, holidays, leaves, punches, seenPunches, devices] = await Promise.all([
    db.shift.findMany({ where: { companyId } }),
    db.scheduleOverride.findMany({ where: { companyId, ...range }, orderBy: { createdAt: "desc" } }),
    db.holiday.findMany({ where: { companyId, ...range } }),
    db.leave.findMany({ where: { companyId, employeeId, ...range } }),
    db.punch.findMany({
      where: { companyId, employeeId, at: punchRange(filter) }, select: { employeeId: true, at: true }, orderBy: { at: "asc" },
    }),
    db.punch.groupBy({ by: ["employeeId"], where: { companyId, employeeId, at: { lt: punchRange(filter).lt } }, _min: { at: true }, _max: { at: true } }),
    db.device.findMany({ where: { companyId }, select: { lastPullAt: true } }),
  ]);
  const seen = new Map(seenPunches.map((row) => [row.employeeId, row]));
  const punchesOf = Map.groupBy(punches, (punch) => punch.employeeId);
  const leavesOf = Map.groupBy(leaves, (leave) => leave.employeeId);
  // إذا توقف السحب أيامًا فلا نحسب الجميع غائبين فيها
  const pulls = devices.flatMap((device) => (device.lastPullAt ? [device.lastPullAt.getTime()] : []));
  const known = pulls.length ? new Date(Math.max(...pulls)) : new Date();

  return computeAttendance({
    from: filter.from, to: filter.to, shifts, now: wallNow(company.timezone, known),
    overrides: overrides.map(days).map((item) => ({ ...item, employeeId: item.employeeId ?? undefined, departmentId: item.departmentId ?? undefined })),
    holidays: holidays.map(days),
    people: employees.map((employee) => ({
      id: employee.id, pin: employee.pin, name: employee.name, position: employee.position ?? undefined,
      department: employee.department?.name, departmentId: employee.departmentId ?? undefined,
      shiftId: employee.shiftId ?? employee.department?.shiftId ?? company.defaultShiftId ?? undefined,
      startDate: employee.startDate ? dayOf(employee.startDate) : undefined, endDate: employee.endDate ? dayOf(employee.endDate) : undefined,
      firstPunch: seen.get(employee.id)?._min.at ?? undefined, lastPunch: seen.get(employee.id)?._max.at ?? undefined,
      leaves: (leavesOf.get(employee.id) ?? []).map((leave) => ({ ...days(leave), label: LEAVE_LABEL[leave.type] })),
      punches: (punchesOf.get(employee.id) ?? []).map((punch) => punch.at),
    })),
  });
}

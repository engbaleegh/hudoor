import type { Company } from "@/generated/prisma/client";
import { type DayResult, type ShiftRule, computeDays } from "./attendance";
import { addDays, dayOf, daysBetween, toDate, wallNow } from "./dates";
import { db } from "./db";
import { LEAVE_LABEL } from "./labels";

export interface EmployeeDays {
  id: string;
  pin: string;
  name: string;
  position: string;
  department: string;
  days: DayResult[];
}

export interface Filter {
  from: string;
  to: string;
  departmentId?: string;
  employeeId?: string;
}

/** يحسب حضور الموظفين في المدة من البصمات مباشرة، فأي تعديل في الدوام أو الإجازات يظهر فورًا. */
export async function loadAttendance(company: Company, filter: Filter): Promise<EmployeeDays[]> {
  const companyId = company.id;
  const range = { from: { lte: toDate(filter.to) }, to: { gte: toDate(filter.from) } };
  // يومان قبل المدة وبعدها يكفيان للوردية الليلية
  const punchRange = { gte: toDate(addDays(filter.from, -1)), lt: toDate(addDays(filter.to, 3)) };

  const employees = await db.employee.findMany({
    where: {
      companyId, id: filter.employeeId, departmentId: filter.departmentId,
      OR: [{ endDate: null }, { endDate: { gte: toDate(filter.from) } }],
    },
    include: { department: true },
  });
  const employeeId = { in: employees.map((employee) => employee.id) };
  const [shifts, overrides, holidays, leaves, punches, firstPunches] = await Promise.all([
    db.shift.findMany({ where: { companyId } }),
    db.scheduleOverride.findMany({ where: { companyId, ...range }, orderBy: { createdAt: "desc" } }),
    db.holiday.findMany({ where: { companyId, ...range } }),
    db.leave.findMany({ where: { companyId, employeeId, ...range } }),
    db.punch.findMany({
      where: { companyId, employeeId, at: punchRange }, select: { employeeId: true, at: true }, orderBy: { at: "asc" },
    }),
    db.punch.groupBy({ by: ["employeeId"], where: { companyId, employeeId }, _min: { at: true } }),
  ]);

  const rules = new Map<string, ShiftRule>(shifts.map((shift) => [shift.id, shift]));
  const firstSeen = new Map(firstPunches.map((row) => [row.employeeId, row._min.at!]));
  const punchesOf = Map.groupBy(punches, (punch) => punch.employeeId);
  const leavesOf = Map.groupBy(leaves, (leave) => leave.employeeId);
  const covers = (item: { from: Date; to: Date }, day: Date) => item.from <= day && item.to >= day;

  const start = toDate(filter.from).getTime();
  const toMinutes = (date: Date) => Math.floor((date.getTime() - start) / 60_000);
  const now = toMinutes(wallNow(company.timezone));
  const dates = daysBetween(filter.from, filter.to);

  return employees
    .map((employee) => {
      // يبدأ الحساب من أول بصمة إذا لم يُكتب تاريخ التعيين، فلا يظهر غائبًا قبل أن يعمل
      const begins = dayOf(employee.startDate ?? firstSeen.get(employee.id) ?? employee.createdAt);
      const ends = employee.endDate && dayOf(employee.endDate);
      const usual = employee.shiftId ?? employee.department?.shiftId ?? company.defaultShiftId;
      const days = dates.map((date) => {
        const day = toDate(date);
        const active = overrides.filter((override) => covers(override, day));
        const special =
          active.find((override) => override.employeeId === employee.id) ??
          active.find((override) => override.departmentId !== null && override.departmentId === employee.departmentId) ??
          active.find((override) => override.employeeId === null && override.departmentId === null);
        const leave = leavesOf.get(employee.id)?.find((item) => covers(item, day));
        return {
          date,
          shift: rules.get(special?.shiftId ?? usual ?? "") ?? null,
          holiday: holidays.find((holiday) => covers(holiday, day))?.name,
          leave: leave && LEAVE_LABEL[leave.type],
          outside: date < begins || (ends !== null && date > ends),
        };
      });
      return {
        id: employee.id, pin: employee.pin, name: employee.name, position: employee.position ?? "",
        department: employee.department?.name ?? "",
        days: computeDays(days, (punchesOf.get(employee.id) ?? []).map((punch) => toMinutes(punch.at)), now),
      };
    })
    .sort((a, b) => a.pin.localeCompare(b.pin, "en", { numeric: true }));
}

import type { Company } from "@/generated/prisma/client";
import { addDays, dayOf, toDate } from "@shared/attendance/dates";
import { SOURCE_LABEL, verifyLabel } from "@shared/attendance/labels";
import {
  ATTENDANCE_REPORTS, type AttendanceReportKey, type ReportBody, type ReportEntry, attendanceReport, col, isAttendanceReport,
} from "@shared/reports/catalog";
import type { Report } from "@shared/reports/model";
import { db } from "../db";
import { type Filter, loadAttendance } from "../schedule";

const PERSON = [col("الرقم", "text", 6), col("الاسم", "text", 20), col("القسم", "text", 14), col("الوظيفة", "text", 14)];

/** تقارير تُقرأ من قاعدة البيانات مباشرة، دون حساب الحضور. */
const RECORDS = {
  transactions: {
    title: "البصمات الخام", about: "كل بصمة كما وصلت من الجهاز، مع مصدرها", group: "تفصيلية",
    build: async (company, filter) => {
      const punches = await db.punch.findMany({
        where: {
          companyId: company.id, employeeId: filter.employeeId, employee: filter.departmentId ? { departmentId: filter.departmentId } : undefined,
          at: { gte: toDate(filter.from), lt: toDate(addDays(filter.to, 1)) },
        },
        include: { employee: { include: { department: true } }, device: true }, orderBy: { at: "asc" },
      });
      return {
        columns: [...PERSON, col("التاريخ", "date", 11), col("الوقت", "text", 8), col("طريقة التحقق", "text", 11), col("المصدر", "text", 14)],
        sections: [{
          rows: punches.map(({ employee, at, verify, source, device }) => [
            employee.pin, employee.name, employee.department?.name ?? "", employee.position ?? "", dayOf(at), at.toISOString().slice(11, 19),
            verifyLabel(device?.vendor, verify), source === "DEVICE" && device ? device.name : SOURCE_LABEL[source],
          ]),
        }],
      };
    },
  },
  employees: {
    title: "بيانات الموظفين", about: "قائمة الموظفين وأقسامهم ودوامهم", group: "تفصيلية",
    build: async (company, filter) => {
      const people = await db.employee.findMany({
        where: { companyId: company.id, id: filter.employeeId, departmentId: filter.departmentId },
        include: { department: { include: { shift: true } }, shift: true },
      });
      const usual = await db.shift.findFirst({ where: { companyId: company.id, id: company.defaultShiftId ?? "" } });
      people.sort((a, b) => a.pin.localeCompare(b.pin, "en", { numeric: true }));
      return {
        columns: [...PERSON, col("الدوام", "text", 14), col("تاريخ التعيين", "date", 11), col("آخر يوم عمل", "date", 11)],
        sections: [{
          rows: people.map((employee) => [
            employee.pin, employee.name, employee.department?.name ?? "", employee.position ?? "",
            (employee.shift ?? employee.department?.shift ?? usual)?.name ?? "",
            employee.startDate && dayOf(employee.startDate), employee.endDate && dayOf(employee.endDate),
          ]),
        }],
      };
    },
  },
} satisfies Record<string, ReportEntry & { build: (company: Company, filter: Filter) => Promise<ReportBody> }>;

export type ReportKey = AttendanceReportKey | keyof typeof RECORDS;
export const REPORTS: Record<ReportKey, ReportEntry> = { ...ATTENDANCE_REPORTS, ...RECORDS };
export const isReportKey = (key: string | null | undefined): key is ReportKey => !!key && Object.hasOwn(REPORTS, key);

/** أطول مدة لتقرير واحد؛ الشهرية شهر واحد لأن كل يوم عمود أو سطر في صفحة. */
export const maxDays = (key: ReportKey) => (REPORTS[key].group === "تفصيلية" ? 366 : 31);

export async function buildReport(key: ReportKey, company: Company, filter: Filter): Promise<Report> {
  if (isAttendanceReport(key)) return attendanceReport(key, company.name, await loadAttendance(company, filter));
  const { title, build } = RECORDS[key];
  return { title, company: company.name, from: filter.from, to: filter.to, ...(await build(company, filter)) };
}

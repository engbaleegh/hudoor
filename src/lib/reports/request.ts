import type { Company } from "@/generated/prisma/client";
import { addDays, dayOf, isDay, wallNow } from "@shared/attendance/dates";
import type { Filter } from "../schedule";
import { type ReportKey, isReportKey, maxDays } from "./build";

export type Query = Record<"report" | "from" | "to" | "department" | "employee", string | null | undefined>;

/** يقرأ اختيارات التقرير من الرابط. الافتراضي: اليوم للكشف اليومي، والشهر الحالي لغيره. */
export function readQuery(query: Query, company: Company): { key: ReportKey; filter: Filter; shortened: boolean } {
  const key = isReportKey(query.report) ? query.report : "daily";
  const today = dayOf(wallNow(company.timezone));
  const from = isDay(query.from) ? query.from : key === "daily" ? today : `${today.slice(0, 7)}-01`;
  let to = isDay(query.to) ? query.to : today;
  if (to < from) to = from;
  const limit = addDays(from, maxDays(key) - 1);
  const shortened = to > limit;
  return {
    key, shortened,
    filter: { from, to: shortened ? limit : to, departmentId: query.department || undefined, employeeId: query.employee || undefined },
  };
}

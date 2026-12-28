import { addDays, isDay } from "../../shared/attendance/dates";
import { computeAttendance } from "../../shared/attendance/people";
import { ATTENDANCE_REPORTS, type AttendanceReportKey, MONTH_BOOK, attendanceReport, isAttendanceReport } from "../../shared/reports/catalog";
import { toDocx } from "../../shared/reports/docx";
import { toHtml } from "../../shared/reports/html";
import { rowCount } from "../../shared/reports/model";
import { toXlsx } from "../../shared/reports/xlsx";
import { attendanceInput } from "./store";

/** ما يحتاجه موظف الموارد البشرية، بترتيب استخدامه. */
export const MENU: readonly AttendanceReportKey[] = [
  "daily", "followup", "month-summary", "employee-card", "month-status", "month-inout", "punch-log",
];
export const menu = MENU.map((key) => ({ key, title: ATTENDANCE_REPORTS[key].title, about: ATTENDANCE_REPORTS[key].about }));

function open(params: URLSearchParams) {
  const key = params.get("report") ?? "daily";
  const from = params.get("from");
  const to = params.get("to");
  if (!isAttendanceReport(key) || !isDay(from) || !isDay(to) || from > to) throw new Error("اختر التقرير والمدة");
  if (to > addDays(from, 30)) throw new Error("أطول مدة للتقرير 31 يومًا");
  const { company, input } = attendanceInput({ from, to }, params.get("pin") || undefined);
  return { key, company, data: computeAttendance(input) };
}

export function reportHtml(params: URLSearchParams): { html: string; empty: boolean } {
  const { key, company, data } = open(params);
  const report = attendanceReport(key, company, data);
  return { html: toHtml(report), empty: rowCount(report) === 0 };
}

export async function reportFile(params: URLSearchParams): Promise<{ name: string; type: string; body: Buffer }> {
  const { key, company, data } = open(params);
  const format = params.get("format");
  const reports = (format === "book" ? MONTH_BOOK : [key]).map((item) => attendanceReport(item, company, data));
  const word = format === "docx";
  const title = format === "book" ? "ملف الحضور" : reports[0].title;
  const span = data.from === data.to ? data.from : `${data.from} ${data.to}`;
  return {
    name: `${title} ${span}.${word ? "docx" : "xlsx"}`,
    type: word ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    body: word ? await toDocx(reports[0]) : await toXlsx(reports),
  };
}

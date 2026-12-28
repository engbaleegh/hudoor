import type { NextRequest } from "next/server";
import { requireCompany } from "@/lib/auth";
import { buildReport } from "@/lib/reports/build";
import { loadAttendance } from "@/lib/schedule";
import { MONTH_BOOK, attendanceReport } from "@shared/reports/catalog";
import { toDocx } from "@shared/reports/docx";
import { readQuery } from "@/lib/reports/request";
import { toXlsx } from "@shared/reports/xlsx";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const { company } = await requireCompany();
  const params = request.nextUrl.searchParams;
  const { key, filter } = readQuery({
    report: params.get("report"), from: params.get("from"), to: params.get("to"), department: params.get("department"), employee: params.get("employee"),
  }, company);
  const word = params.get("format") === "docx";
  const book = params.get("format") === "book";
  const data = book && (await loadAttendance(company, filter));
  const reports = data ? MONTH_BOOK.map((item) => attendanceReport(item, company.name, data)) : [await buildReport(key, company, filter)];
  const file = word ? await toDocx(reports[0]) : await toXlsx(reports);
  const name = encodeURIComponent(`${book ? "ملف الحضور" : reports[0].title} ${filter.from} ${filter.to}.${word ? "docx" : "xlsx"}`);
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": word
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="report.${word ? "docx" : "xlsx"}"; filename*=UTF-8''${name}`,
      "Cache-Control": "no-store",
    },
  });
}

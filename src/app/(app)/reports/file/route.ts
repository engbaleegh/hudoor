import type { NextRequest } from "next/server";
import { requireCompany } from "@/lib/auth";
import { buildReport } from "@/lib/reports/build";
import { toDocx } from "@/lib/reports/docx";
import { readQuery } from "@/lib/reports/request";
import { toXlsx } from "@/lib/reports/xlsx";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const { company } = await requireCompany();
  const params = request.nextUrl.searchParams;
  const { key, filter } = readQuery({
    report: params.get("report"), from: params.get("from"), to: params.get("to"), department: params.get("department"), employee: params.get("employee"),
  }, company);
  const report = await buildReport(key, company, filter);
  const word = params.get("format") === "docx";
  const file = word ? await toDocx(report) : await toXlsx(report);
  const name = encodeURIComponent(`${report.title} ${filter.from} ${filter.to}.${word ? "docx" : "xlsx"}`);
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

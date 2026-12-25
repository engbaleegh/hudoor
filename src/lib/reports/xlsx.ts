import ExcelJS from "exceljs";
import { isDay, toDate } from "../dates";
import type { Tone } from "../labels";
import { type CellKind, type Report, type Value, toneOf, valueOf } from "./model";
import { period } from "./format";

const FORMAT: Partial<Record<CellKind, string>> = { date: "yyyy-mm-dd", clock: "hh:mm", duration: "[hh]:mm" };
const INK: Record<Tone, string> = { good: "FF166534", warn: "FF92400E", bad: "FFB42318", info: "FF1D4ED8", quiet: "FF6B7280" };
const FONT = "Arial";
const thin = { style: "thin" as const, color: { argb: "FFD0D5D3" } };
const BORDER = { top: thin, bottom: thin, left: thin, right: thin };

/** أوقات وتواريخ حقيقية، حتى يستطيع المستخدم الجمع والفرز داخل Excel. */
function native(value: Value, kind: CellKind) {
  if (value === null || value === "") return null;
  if (typeof value === "string") return kind === "date" && isDay(value) ? toDate(value) : value;
  if (kind === "clock") return (value % 1440) / 1440;
  if (kind === "duration") return value / 1440;
  return value;
}

export async function toXlsx(report: Report): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(report.title.slice(0, 31), {
    views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 } },
    headerFooter: { oddFooter: "&P / &N" },
  });
  const count = report.columns.length;
  sheet.columns = report.columns.map((column) => ({ width: Math.max(column.width * (report.dense ? 1.05 : 1.15), 3.6) }));

  const line = (text: string, size: number, bold: boolean) => {
    const row = sheet.addRow([text]);
    sheet.mergeCells(row.number, 1, row.number, count);
    row.getCell(1).font = { name: FONT, size, bold };
    row.getCell(1).alignment = { horizontal: "right", readingOrder: "rtl" };
  };
  line(report.company, 11, false);
  line(report.title, 15, true);
  line(period(report), 11, false);
  sheet.addRow([]);

  const header = () => {
    const row = sheet.addRow(report.columns.map((column) => column.label));
    row.height = report.dense ? 22 : 32;
    row.eachCell((cell) => {
      cell.font = { name: FONT, bold: true, size: report.dense ? 9 : 10 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDEFEE" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = BORDER;
    });
    return row.number;
  };
  const write = (values: Value[], tones: (Tone | undefined)[], bold = false) => {
    const row = sheet.addRow(values.map((value, i) => native(value, report.columns[i].kind)));
    report.columns.forEach((column, i) => {
      const cell = row.getCell(i + 1);
      const value = values[i];
      const tone = tones[i];
      if (typeof value === "number" && FORMAT[column.kind]) cell.numFmt = FORMAT[column.kind]!;
      if (column.kind === "date" && isDay(value)) cell.numFmt = FORMAT.date!;
      cell.font = { name: FONT, size: report.dense ? 9 : 10, bold, ...(tone && { color: { argb: INK[tone] } }) };
      cell.border = BORDER;
      const start = column.kind === "text" && column.width >= 9;
      cell.alignment = { horizontal: start ? "right" : "center", vertical: "middle", wrapText: typeof value === "string" && value.includes("\n"), ...(start && { readingOrder: "rtl" as const }) };
      if (bold) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6F7F7" } };
    });
    if (values.some((value) => typeof value === "string" && value.includes("\n"))) row.height = 26;
  };

  report.sections.forEach((section, index) => {
    if (section.heading) line(section.heading.map((item) => `${item.label}: ${item.value}`).join("     "), 11, true);
    const top = header();
    if (report.sections.length === 1) {
      sheet.views = [{ rightToLeft: true, showGridLines: false, state: "frozen", ySplit: top, xSplit: report.dense ? 2 : 0 }];
      sheet.pageSetup.printTitlesRow = `${top}:${top}`;
      if (!report.dense) sheet.autoFilter = { from: { row: top, column: 1 }, to: { row: top, column: count } };
    }
    for (const cells of section.rows) write(cells.map(valueOf), cells.map(toneOf));
    if (section.totals) write(section.totals, [], true);
    if (report.signature) {
      sheet.addRow([]);
      line("توقيع الموظف: ............................          توقيع المدير: ............................", 11, false);
      if (index < report.sections.length - 1) sheet.lastRow!.addPageBreak();
      sheet.addRow([]);
    }
  });
  if (report.legend) {
    sheet.addRow([]);
    line(report.legend, 10, false);
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

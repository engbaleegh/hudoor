import ExcelJS from "exceljs";
import { isDay, toDate } from "../attendance/dates";
import type { Tone } from "../attendance/labels";
import { subtitle } from "./format";
import { type CellKind, type Fact, type Report, type Value, columnGroups, isStart, toneOf, valueOf } from "./model";
import { BRAND, BRAND_SOFT, FILL, FILL_DENSE, HEAD, INK, LINE, QUIET, ROW, TOTAL } from "./theme";

const FORMAT: Partial<Record<CellKind, string>> = { date: "yyyy-mm-dd", clock: "hh:mm", duration: "[hh]:mm", percent: "0%" };
const FONT = "Arial";
const thin = { style: "thin" as const, color: { argb: `FF${LINE}` } };
const BORDER = { top: thin, bottom: thin, left: thin, right: thin };
const solid = (color: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: `FF${color}` } });

/** أوقات وتواريخ حقيقية، حتى يستطيع المستخدم الجمع والفرز داخل Excel. */
function native(value: Value, kind: CellKind) {
  if (value === null || value === "") return null;
  if (typeof value === "string") return kind === "date" && isDay(value) ? toDate(value) : value;
  if (kind === "clock") return (value % 1440) / 1440;
  if (kind === "duration") return value / 1440;
  return value;
}

export async function toXlsx(reports: Report | Report[]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  for (const report of [reports].flat()) addSheet(book, report);
  return Buffer.from(await book.xlsx.writeBuffer());
}

function addSheet(book: ExcelJS.Workbook, report: Report): void {
  const { columns, dense } = report;
  const count = columns.length;
  const size = dense ? 9 : 10;
  const sheet = book.addWorksheet(report.title.slice(0, 31), {
    views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: {
      paperSize: 9, orientation: report.portrait ? "portrait" : "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
      margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.55, header: 0.25, footer: 0.25 },
    },
    headerFooter: { oddFooter: "&P / &N" },
  });
  sheet.columns = columns.map((column) => ({ width: Math.max(column.width * 1.15, 4) }));

  const line = (value: ExcelJS.CellValue, style: { size?: number; bold?: boolean; color?: string; fill?: string; height?: number; wrap?: boolean } = {}) => {
    const row = sheet.addRow([value]);
    sheet.mergeCells(row.number, 1, row.number, count);
    const cell = row.getCell(1);
    cell.font = { name: FONT, size: style.size ?? 10, bold: style.bold, color: style.color ? { argb: `FF${style.color}` } : undefined };
    cell.alignment = { horizontal: "right", vertical: "middle", readingOrder: "rtl", wrapText: style.wrap, indent: 1 };
    if (style.fill) cell.fill = solid(style.fill);
    if (style.height) row.height = style.height;
  };
  const facts = (list: Fact[], bigger: boolean): ExcelJS.CellRichTextValue => ({
    richText: list.flatMap((item, i) => [
      { text: `${i ? "      " : ""}${item.label}: `, font: { name: FONT, size: bigger ? 11 : 10, color: { argb: `FF${QUIET}` } } },
      { text: item.value, font: { name: FONT, size: bigger ? 13 : 11, bold: true, ...(item.tone && { color: { argb: `FF${INK[item.tone]}` } }) } },
    ]),
  });

  line(report.title, { size: 16, bold: true, color: "FFFFFF", fill: BRAND, height: 30 });
  line(subtitle(report), { size: 12, bold: true, fill: BRAND_SOFT, height: 22 });
  if (report.info) line(report.info, { size: 10, color: QUIET, height: 18 });

  const groups = columnGroups(columns);
  const header = () => {
    const paint = (row: ExcelJS.Row) => row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { name: FONT, bold: true, size };
      cell.fill = solid(HEAD);
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = BORDER;
    });
    const top = groups && sheet.addRow(groups.flatMap((group) => [group.label ?? null, ...Array(group.size - 1).fill(null)]));
    const row = sheet.addRow(columns.map((column) => column.label));
    row.height = dense ? 18 : 30;
    if (top && groups) {
      paint(top);
      let at = 1;
      for (const group of groups) {
        // عمود بلا مجموعة يمتد على سطري العنوان
        if (!group.label) {
          top.getCell(at).value = columns[at - 1].label;
          sheet.mergeCells(top.number, at, row.number, at);
        } else if (group.size > 1) sheet.mergeCells(top.number, at, top.number, at + group.size - 1);
        at += group.size;
      }
    }
    paint(row);
    return { first: top?.number ?? row.number, last: row.number };
  };

  const write = (values: Value[], tones: (Tone | undefined)[], rowTone?: Tone, total = false) => {
    const row = sheet.addRow(values.map((value, i) => native(value, columns[i].kind)));
    let lines = 1;
    columns.forEach((column, i) => {
      const cell = row.getCell(i + 1);
      const value = values[i];
      const tone = tones[i];
      const start = isStart(column);
      if ((typeof value === "number" || isDay(value)) && FORMAT[column.kind]) cell.numFmt = FORMAT[column.kind]!;
      if (typeof value === "string") lines = Math.max(lines, value.split("\n").length, start ? Math.ceil(value.length / (column.width * 1.2)) : 1);
      cell.font = { name: FONT, size, bold: total || tone === "bad", ...(tone && { color: { argb: `FF${INK[tone]}` } }) };
      cell.border = BORDER;
      cell.alignment = { horizontal: start ? "right" : "center", vertical: "middle", wrapText: lines > 1, ...(start && { readingOrder: "rtl" as const }) };
      const fill = total ? TOTAL : (tone && (dense ? FILL_DENSE : FILL)[tone]) || (rowTone && ROW[rowTone]);
      if (fill) cell.fill = solid(fill);
    });
    row.height = Math.max(dense ? 16 : 18, lines * 12.5);
  };

  const single = report.sections.length === 1;
  report.sections.forEach((section, index) => {
    if (section.heading) line(facts(section.heading, true), { fill: single ? undefined : BRAND_SOFT, height: 24 });
    if (section.stats) line(facts(section.stats, false), { height: 22 });
    const head = header();
    if (single) {
      sheet.views = [{ rightToLeft: true, showGridLines: false, state: "frozen", ySplit: head.last, xSplit: dense ? 2 : 0 }];
      sheet.pageSetup.printTitlesRow = `${head.first}:${head.last}`;
      if (!dense && section.rows.length > 1) {
        sheet.autoFilter = { from: { row: head.last, column: 1 }, to: { row: head.last + section.rows.length, column: count } };
      }
    }
    section.rows.forEach((cells, i) => write(cells.map(valueOf), cells.map(toneOf), section.rowTones?.[i]));
    if (section.totals) write(section.totals, [], undefined, true);
    if (report.signature) {
      sheet.addRow([]);
      line("توقيع الموظف: ............................          توقيع المدير: ............................", { size: 11, height: 24 });
    }
    if (index < report.sections.length - 1) {
      if (report.paged) sheet.lastRow!.addPageBreak();
      sheet.addRow([]);
    }
  });
  if (report.notes?.length) {
    sheet.addRow([]);
    const wide = columns.reduce((total, column) => total + column.width, 0) * 1.1;
    for (const note of report.notes) line(`• ${note}`, { color: QUIET, wrap: true, height: Math.ceil(note.length / wide) * 15 });
  }
}

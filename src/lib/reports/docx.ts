import {
  AlignmentType, BorderStyle, Document, Footer, PageNumber, PageOrientation, Packer, Paragraph, ShadingType, Table,
  TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType,
} from "docx";
import type { Tone } from "../labels";
import { period, show } from "./format";
import { type Report, type Value, toneOf, valueOf } from "./model";

const INK: Record<Tone, string> = { good: "166534", warn: "92400E", bad: "B42318", info: "1D4ED8", quiet: "6B7280" };
const line = { style: BorderStyle.SINGLE, size: 4, color: "D0D5D3" };
const BORDERS = { top: line, bottom: line, left: line, right: line };
const FONT = "Arial";
// A4 بالعرض، بوحدة twip
const PAGE = { width: 11906, height: 16838, margin: 567 };
const USABLE = PAGE.height - PAGE.margin * 2;

const run = (text: string, options: { size: number; bold?: boolean; color?: string; rtl?: boolean }) =>
  text.split("\n").map((part, i) => new TextRun({
    text: part, break: i ? 1 : undefined, font: FONT, size: options.size, sizeComplexScript: options.size,
    bold: options.bold, boldComplexScript: options.bold, color: options.color,
    // الأرقام والأوقات تبقى من اليسار لليمين
    rightToLeft: options.rtl ?? /[\u0600-\u06ff]/.test(part),
  }));

const paragraph = (text: string, size: number, bold = false, after = 60) =>
  new Paragraph({ bidirectional: true, alignment: AlignmentType.START, spacing: { after }, children: run(text, { size, bold }) });

export async function toDocx(report: Report): Promise<Buffer> {
  const total = report.columns.reduce((sum, column) => sum + column.width, 0);
  const widths = report.columns.map((column) => Math.floor((column.width / total) * USABLE));
  const size = report.columns.length > 25 ? 13 : report.columns.length > 13 ? 15 : 17;
  const margin = report.dense ? 15 : 50;

  const cell = (text: string, i: number, options: { bold?: boolean; tone?: Tone; fill?: string; start?: boolean }) =>
    new TableCell({
      width: { size: widths[i], type: WidthType.DXA }, borders: BORDERS, verticalAlign: VerticalAlign.CENTER,
      margins: { left: margin, right: margin, top: 25, bottom: 25 },
      shading: options.fill ? { type: ShadingType.CLEAR, color: "auto", fill: options.fill } : undefined,
      children: [new Paragraph({
        bidirectional: true, alignment: options.start ? AlignmentType.START : AlignmentType.CENTER,
        children: run(text, { size, bold: options.bold, color: options.tone && INK[options.tone] }),
      })],
    });
  const isStart = (i: number) => report.columns[i].kind === "text" && report.columns[i].width >= 9;
  const row = (values: Value[], tones: (Tone | undefined)[], bold = false) =>
    new TableRow({
      cantSplit: true,
      children: report.columns.map((column, i) =>
        cell(show(values[i] ?? null, column.kind), i, { tone: tones[i], start: isStart(i), bold, fill: bold ? "F6F7F7" : undefined })),
    });

  const children = [paragraph(report.company, 20), paragraph(report.title, 30, true), paragraph(period(report), 20, false, 160)];
  const body: (Paragraph | Table)[] = [...children];
  report.sections.forEach((section, index) => {
    if (index > 0) body.push(new Paragraph({ pageBreakBefore: true, children: [] }));
    if (section.heading) body.push(paragraph(section.heading.map((item) => `${item.label}: ${item.value}`).join("     "), 20, true, 120));
    body.push(new Table({
      visuallyRightToLeft: true, layout: TableLayoutType.FIXED, columnWidths: widths,
      width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
      rows: [
        new TableRow({ tableHeader: true, cantSplit: true, children: report.columns.map((column, i) => cell(column.label, i, { bold: true, fill: "EDEFEE" })) }),
        ...section.rows.map((cells) => row(cells.map(valueOf), cells.map(toneOf))),
        ...(section.totals ? [row(section.totals, [], true)] : []),
      ],
    }));
    if (report.signature) {
      body.push(new Paragraph({ children: [] }), paragraph("توقيع الموظف: ............................          توقيع المدير: ............................", 20));
    }
  });
  if (report.legend) body.push(new Paragraph({ children: [] }), paragraph(report.legend, 18));

  const doc = new Document({
    title: report.title,
    sections: [{
      properties: { page: { size: { width: PAGE.width, height: PAGE.height, orientation: PageOrientation.LANDSCAPE }, margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ font: FONT, size: 16, children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES] })] })] }) },
      children: body,
    }],
  });
  return Packer.toBuffer(doc);
}

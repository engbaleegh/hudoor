import {
  AlignmentType, BorderStyle, Document, Footer, PageNumber, PageOrientation, Packer, Paragraph, ShadingType, Table,
  TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, VerticalMergeType, WidthType,
} from "docx";
import type { Tone } from "../attendance/labels";
import { show, subtitle } from "./format";
import { type Fact, type Report, type Value, columnGroups, isStart, toneOf, valueOf } from "./model";
import { BRAND, FILL, FILL_DENSE, HEAD, INK, LINE, QUIET, ROW, TOTAL } from "./theme";

const line = { style: BorderStyle.SINGLE, size: 4, color: LINE };
const BORDERS = { top: line, bottom: line, left: line, right: line };
const FONT = "Arial";
// A4 بوحدة twip
const PAGE = { width: 11906, height: 16838, margin: 567 };

const run = (text: string, options: { size: number; bold?: boolean; color?: string }) =>
  text.split("\n").map((part, i) => new TextRun({
    text: part, break: i ? 1 : undefined, font: FONT, size: options.size, sizeComplexScript: options.size,
    bold: options.bold, boldComplexScript: options.bold, color: options.color,
    // الأرقام والأوقات تبقى من اليسار لليمين
    rightToLeft: /[\u0600-\u06ff]/.test(part),
  }));

const paragraph = (text: string, size: number, options: { bold?: boolean; color?: string; after?: number; breakBefore?: boolean } = {}) =>
  new Paragraph({
    bidirectional: true, alignment: AlignmentType.START, spacing: { after: options.after ?? 60 }, pageBreakBefore: options.breakBefore,
    children: run(text, { size, bold: options.bold, color: options.color }),
  });

const facts = (list: Fact[], size: number, options: { breakBefore?: boolean } = {}) =>
  new Paragraph({
    bidirectional: true, alignment: AlignmentType.START, spacing: { after: 90 }, pageBreakBefore: options.breakBefore, keepNext: true,
    children: list.flatMap((item, i) => [
      ...run(`${i ? "     " : ""}${item.label}: `, { size, color: QUIET }),
      ...run(item.value, { size: size + 2, bold: true, color: item.tone && INK[item.tone] }),
    ]),
  });

export async function toDocx(report: Report): Promise<Buffer> {
  const { columns, dense, portrait } = report;
  const usable = (portrait ? PAGE.width : PAGE.height) - PAGE.margin * 2;
  const total = columns.reduce((sum, column) => sum + column.width, 0);
  const widths = columns.map((column) => Math.floor((column.width / total) * usable));
  const size = columns.length > 25 ? 13 : columns.length > 13 || portrait ? 15 : 17;
  const side = dense ? 15 : 50;

  const cell = (text: string, i: number, options: { bold?: boolean; tone?: Tone; fill?: string; start?: boolean; span?: number; merge?: "start" | "continue" }) =>
    new TableCell({
      width: { size: widths.slice(i, i + (options.span ?? 1)).reduce((a, b) => a + b, 0), type: WidthType.DXA }, borders: BORDERS,
      verticalAlign: VerticalAlign.CENTER, margins: { left: side, right: side, top: 25, bottom: 25 }, columnSpan: options.span,
      verticalMerge: options.merge && (options.merge === "start" ? VerticalMergeType.RESTART : VerticalMergeType.CONTINUE),
      shading: options.fill ? { type: ShadingType.CLEAR, color: "auto", fill: options.fill } : undefined,
      children: [new Paragraph({
        bidirectional: true, alignment: options.start ? AlignmentType.START : AlignmentType.CENTER,
        children: run(text, { size, bold: options.bold, color: options.tone && INK[options.tone] }),
      })],
    });

  const groups = columnGroups(columns);
  const header = () => {
    const head = { bold: true, fill: HEAD };
    if (!groups) return [new TableRow({ tableHeader: true, cantSplit: true, children: columns.map((column, i) => cell(column.label, i, head)) })];
    let at = 0;
    const top = groups.map((group) => {
      const i = at;
      at += group.size;
      return group.label ? cell(group.label, i, { ...head, span: group.size }) : cell(columns[i].label, i, { ...head, merge: "start" });
    });
    return [
      new TableRow({ tableHeader: true, cantSplit: true, children: top }),
      new TableRow({ tableHeader: true, cantSplit: true, children: columns.map((column, i) => (column.group ? cell(column.label, i, head) : cell("", i, { ...head, merge: "continue" }))) }),
    ];
  };
  const row = (values: Value[], tones: (Tone | undefined)[], rowTone?: Tone, isTotal = false) =>
    new TableRow({
      cantSplit: true,
      children: columns.map((column, i) => {
        const tone = tones[i];
        const fill = isTotal ? TOTAL : (tone && (dense ? FILL_DENSE : FILL)[tone]) || (rowTone && ROW[rowTone]);
        return cell(show(values[i] ?? null, column.kind), i, { tone, start: isStart(column), bold: isTotal || tone === "bad", fill });
      }),
    });

  const body: (Paragraph | Table)[] = [
    paragraph(report.title, 32, { bold: true, color: BRAND, after: 40 }),
    paragraph(subtitle(report), 21, { bold: true }),
    ...(report.info ? [paragraph(report.info, 18, { color: QUIET, after: 120 })] : []),
  ];
  report.sections.forEach((section, index) => {
    const breakBefore = index > 0 && report.paged;
    if (index > 0 && !breakBefore) body.push(new Paragraph({ children: [] }));
    if (section.heading) body.push(facts(section.heading, 21, { breakBefore }));
    if (section.stats) body.push(facts(section.stats, 18));
    body.push(new Table({
      visuallyRightToLeft: true, layout: TableLayoutType.FIXED, columnWidths: widths,
      width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
      rows: [
        ...header(),
        ...section.rows.map((cells, i) => row(cells.map(valueOf), cells.map(toneOf), section.rowTones?.[i])),
        ...(section.totals ? [row(section.totals, [], undefined, true)] : []),
      ],
    }));
    if (report.signature) {
      body.push(new Paragraph({ children: [] }), paragraph("توقيع الموظف: ............................          توقيع المدير: ............................", 20));
    }
  });
  if (report.notes?.length) {
    body.push(new Paragraph({ children: [] }));
    for (const note of report.notes) body.push(paragraph(`• ${note}`, 17, { color: QUIET }));
  }

  const doc = new Document({
    title: report.title,
    sections: [{
      properties: { page: { size: { width: PAGE.width, height: PAGE.height, orientation: portrait ? PageOrientation.PORTRAIT : PageOrientation.LANDSCAPE }, margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ font: FONT, size: 16, children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES] })] })] }) },
      children: body,
    }],
  });
  return Packer.toBuffer(doc);
}

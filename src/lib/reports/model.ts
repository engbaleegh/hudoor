import type { Tone } from "../labels";

/**
 * شكل واحد لكل التقارير. الصفحة وExcel وWord كلها ترسم هذا الشكل،
 * فلا يختلف رقم بين الشاشة والملف.
 */
export type CellKind = "text" | "date" | "clock" | "duration" | "count";

export interface Column {
  label: string;
  kind: CellKind;
  /** عرض نسبي */
  width: number;
}

export type Value = string | number | null;
/** clock وduration بالدقائق، وdate نص YYYY-MM-DD */
export type Cell = Value | { value: Value; tone?: Tone };

export interface Section {
  /** سطور تعريفية فوق الجدول، مثل بيانات الموظف في بطاقته */
  heading?: { label: string; value: string }[];
  rows: Cell[][];
  totals?: Value[];
}

export interface Report {
  title: string;
  company: string;
  from: string;
  to: string;
  columns: Column[];
  sections: Section[];
  /** شرح الرموز تحت الجدول */
  legend?: string;
  /** مكان لتوقيع الموظف والمدير بعد كل قسم */
  signature?: boolean;
  /** جدول عريض: خط أصغر */
  dense?: boolean;
}

export const valueOf = (cell: Cell): Value => (cell !== null && typeof cell === "object" ? cell.value : cell);
export const toneOf = (cell: Cell): Tone | undefined => (cell !== null && typeof cell === "object" ? cell.tone : undefined);
export const rowCount = (report: Report) => report.sections.reduce((sum, section) => sum + section.rows.length, 0);

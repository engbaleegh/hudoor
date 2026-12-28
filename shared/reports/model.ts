import type { Tone } from "../attendance/labels";

/**
 * شكل واحد لكل التقارير. الصفحة وExcel وWord كلها ترسم هذا الشكل،
 * فلا يختلف رقم بين الشاشة والملف.
 */
export type CellKind = "text" | "date" | "clock" | "duration" | "count" | "percent";

export interface Column {
  label: string;
  kind: CellKind;
  /** عرض نسبي */
  width: number;
  /** عنوان يجمع أعمدة متجاورة، مثل «الفترة الأولى» */
  group?: string;
}

export type Value = string | number | null;
/** clock وduration بالدقائق، وpercent من 0 إلى 1، وdate نص YYYY-MM-DD */
export type Cell = Value | { value: Value; tone?: Tone };

export interface Fact {
  label: string;
  value: string;
  tone?: Tone;
}

export interface Section {
  /** سطر تعريفي فوق الجدول، مثل اسم الموظف */
  heading?: Fact[];
  /** أرقام مختصرة تُقرأ قبل الجدول */
  stats?: Fact[];
  rows: Cell[][];
  /** لون خلفية الصف: يوم راحة أو غياب */
  rowTones?: (Tone | undefined)[];
  totals?: Value[];
}

export interface Report {
  title: string;
  company: string;
  from: string;
  to: string;
  /** سطر تحت العنوان، مثل أوقات الدوام */
  info?: string;
  columns: Column[];
  sections: Section[];
  /** ملاحظات تحت الجدول: شرح الرموز وما افترضه الحساب */
  notes?: string[];
  /** مكان لتوقيع الموظف والمدير بعد كل قسم */
  signature?: boolean;
  /** جدول عريض: خط أصغر */
  dense?: boolean;
  /** الصفحة بالطول، والأصل بالعرض */
  portrait?: boolean;
  /** كل قسم في صفحة */
  paged?: boolean;
}

export const valueOf = (cell: Cell): Value => (cell !== null && typeof cell === "object" ? cell.value : cell);
export const toneOf = (cell: Cell): Tone | undefined => (cell !== null && typeof cell === "object" ? cell.tone : undefined);
export const rowCount = (report: Report) => report.sections.reduce((sum, section) => sum + section.rows.length, 0);

/** نص طويل يُحاذى لليمين، والأرقام والأوقات في الوسط. */
export const isStart = (column: Column) => column.kind === "text" && column.width >= 9;

/** يجمع الأعمدة المتجاورة التي لها العنوان نفسه؛ يعيد null إذا لا توجد مجموعات. */
export function columnGroups(columns: Column[]): { label?: string; size: number }[] | null {
  if (!columns.some((column) => column.group)) return null;
  const groups: { label?: string; size: number }[] = [];
  for (const column of columns) {
    const last = groups.at(-1);
    if (last && column.group && last.label === column.group) last.size++;
    else groups.push({ label: column.group, size: 1 });
  }
  return groups;
}

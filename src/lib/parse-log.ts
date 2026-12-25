/** يقرأ ملفات السجلات التي تصدّرها الأجهزة: attlog.dat أو txt أو CSV. يعمل في المتصفح. */
export interface ParsedRow {
  pin: string;
  name?: string;
  at: string;
}

export interface ParsedFile {
  rows: ParsedRow[];
  skipped: number;
  /** التاريخ مثل 03/04/2026 يحتمل قراءتين */
  ambiguous: boolean;
}

export type DateOrder = "dmy" | "mdy";

const DATE = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/;
const TIME = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm|ص|م)?/i;

export function decodeText(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  if (view[0] === 0xff && view[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1256").decode(bytes);
  }
}

function splitLine(line: string, separator: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') cell += line[i++];
      else quoted = !quoted;
    } else if (char === separator && !quoted) {
      cells.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  return [...cells, cell.trim()];
}

const pad = (value: number) => String(value).padStart(2, "0");

function readTime(text: string, order: DateOrder): string | null {
  const date = text.match(DATE);
  const time = text.replace(DATE, " ").match(TIME);
  if (!date || !time) return null;
  const [year, month, day] = date[1]
    ? [Number(date[1]), Number(date[2]), Number(date[3])]
    : order === "dmy" ? [Number(date[6]), Number(date[5]), Number(date[4])] : [Number(date[6]), Number(date[4]), Number(date[5])];
  let hour = Number(time[1]);
  if (/pm|م/i.test(time[4] ?? "") && hour < 12) hour += 12;
  if (/am|ص/i.test(time[4] ?? "") && hour === 12) hour = 0;
  const at = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${time[2]}:${time[3] ?? "00"}`;
  const parsed = new Date(`${at}Z`);
  // يرفض 31 فبراير وما شابه
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(at) ? at : null;
}

const PIN_HEADER = /^(رقم الموظف|الرقم|user ?id|employee ?id|emp(loyee)? ?(no|code)\.?|enroll.*|pin|ac-?no\.?|id|no\.?)$/i;
const NAME_HEADER = /^(الاسم|اسم الموظف|name|employee ?name|full ?name)$/i;

export function parseLog(text: string, order: DateOrder = "dmy"): ParsedFile {
  const lines = text.replace(/^\ufeff/, "").split(/\r?\n/).filter((line) => line.trim());
  const sample = lines.slice(0, 20).join("\n");
  const separator = ["\t", ";", ","].find((mark) => sample.includes(mark)) ?? "\t";
  const table = lines.map((line) => splitLine(line, separator));

  const headerIndex = table.slice(0, 10).findIndex((cells) => cells.some((cell) => PIN_HEADER.test(cell)));
  const header = headerIndex >= 0 ? table[headerIndex] : [];
  // دون عناوين: رقم الموظف هو أول عمود، كما في attlog.dat
  const pinColumn = Math.max(0, header.findIndex((cell) => PIN_HEADER.test(cell)));
  const nameColumn = header.findIndex((cell) => NAME_HEADER.test(cell));

  const body = table.slice(headerIndex + 1);
  const rows: ParsedRow[] = [];
  let low = false;
  let high = false;
  for (const cells of body) {
    // التاريخ والوقت قد يكونان في عمود واحد أو عمودين
    const rest = cells.filter((_, i) => i !== pinColumn && i !== nameColumn).join(" ");
    const pin = cells[pinColumn].replace(/^'/, "");
    const at = readTime(rest, order);
    if (!at || !pin || pin.length > 40) continue;
    const date = rest.match(DATE)!;
    if (date[4]) {
      low = true;
      if (Number(date[4]) > 12 || Number(date[5]) > 12) high = true;
    }
    rows.push({ pin, at, name: nameColumn >= 0 ? cells[nameColumn] || undefined : undefined });
  }
  return { rows, skipped: body.length - rows.length, ambiguous: low && !high };
}

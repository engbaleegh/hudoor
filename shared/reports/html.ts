import type { Tone } from "../attendance/labels";
import { subtitle, show } from "./format";
import { type Cell, type Fact, type Report, columnGroups, isStart, toneOf, valueOf } from "./model";
import { BRAND, BRAND_SOFT, FILL, FILL_DENSE, HEAD, INK, LINE, QUIET, ROW, TOTAL } from "./theme";

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

const tones = Object.keys(INK) as Tone[];
/** تنسيق الجدول، يُضاف مرة واحدة إلى الصفحة. */
export const REPORT_CSS = `
.rp h1{font-size:22px;margin:0;color:#${BRAND}}.rp .sub{margin:2px 0 0;font-weight:600}.rp .info,.rp .notes{color:#${QUIET};font-size:13px;margin:4px 0 0}
.rp section{margin-top:18px}.rp .who{background:#${BRAND_SOFT};border-radius:8px;padding:8px 12px;margin:0 0 10px;display:flex;flex-wrap:wrap;gap:4px 26px}
.rp .who b{font-size:16px}.rp .stats{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px;padding:0}
.rp .stats div{border:1px solid #${LINE};border-radius:8px;padding:5px 14px;min-width:84px;background:#fff}.rp .stats b{display:block;font-size:19px;line-height:1.4;font-variant-numeric:tabular-nums}
.rp .stats span,.rp .who span{color:#${QUIET};font-size:13px}
.rp .wrap{overflow-x:auto}.rp table{border-collapse:collapse;width:100%;font-size:13px;background:#fff}
.rp th,.rp td{border:1px solid #${LINE};padding:5px 7px;text-align:center;white-space:nowrap}.rp th{background:#${HEAD};font-weight:600;color:inherit}
.rp td.s{text-align:start;white-space:normal}.rp .n{direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums;white-space:pre}
.rp.dense table{font-size:11.5px}.rp.dense th,.rp.dense td{padding:4px 2px;line-height:1.35}.rp.dense td.s{padding-inline:6px;white-space:nowrap}
.rp tr.total td{background:#${TOTAL};font-weight:600}.rp .sign{display:flex;gap:80px;margin:24px 0 0}
${tones.map((tone) => `.rp .t-${tone}{color:#${INK[tone]}${FILL[tone] ? `;background:#${FILL[tone]}` : ""}}.rp .i-${tone}{color:#${INK[tone]}}${FILL_DENSE[tone] ? `.rp.dense .t-${tone}{background:#${FILL_DENSE[tone]}}` : ""}${ROW[tone] ? `.rp tr.r-${tone} td:not([class*="t-"]){background:#${ROW[tone]}}` : ""}`).join("")}
.rp .t-bad{font-weight:600}
@media print{.rp section.page{break-before:page}.rp .wrap{overflow:visible}.rp thead{display:table-header-group}.rp tr{break-inside:avoid}.rp *{print-color-adjust:exact;-webkit-print-color-adjust:exact}@page{size:A4 landscape;margin:9mm}@page tall{size:A4 portrait;margin:9mm}.rp.tall{page:tall;zoom:.72}}
`;

const LIMIT = 1500;
/** النص اللاتيني والأرقام يُعزل حتى لا ينقلب داخل السطر العربي. */
const text = (value: string) => (/^[\x20-\x7e\n\u200e]+$/.test(value) ? `<span class="n">${escapeHtml(value)}</span>` : escapeHtml(value));

export function toHtml(report: Report): string {
  const { columns } = report;
  const groups = columnGroups(columns);
  const head = (() => {
    const plain = columns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join("");
    if (!groups) return `<tr>${plain}</tr>`;
    let at = 0;
    const top = groups.map((group) => {
      const column = columns[at];
      at += group.size;
      return group.label ? `<th colspan="${group.size}">${escapeHtml(group.label)}</th>` : `<th rowspan="2">${escapeHtml(column.label)}</th>`;
    }).join("");
    return `<tr>${top}</tr><tr>${columns.filter((column) => column.group).map((column) => `<th>${escapeHtml(column.label)}</th>`).join("")}</tr>`;
  })();
  const cells = (row: Cell[]) => row.map((cell, i) => {
    const tone = toneOf(cell);
    const names = [isStart(columns[i]) && "s", tone && `t-${tone}`].filter(Boolean).join(" ");
    return `<td${names ? ` class="${names}"` : ""}>${text(show(valueOf(cell), columns[i].kind))}</td>`;
  }).join("");
  const facts = (list: Fact[], className: string) =>
    `<div class="${className}">${list.map((item) => {
      const value = `<b${item.tone ? ` class="i-${item.tone}"` : ""}>${text(item.value)}</b>`;
      const label = `<span>${escapeHtml(item.label)}</span>`;
      return className === "stats" ? `<div>${value}${label}</div>` : `<div>${label} ${value}</div>`;
    }).join("")}</div>`;

  let left = LIMIT;
  const sections = report.sections.map((section, index) => {
    if (left <= 0) return "";
    const rows = section.rows.slice(0, left);
    left -= section.rows.length;
    const totals = section.totals && rows.length === section.rows.length ? `<tr class="total">${cells(section.totals)}</tr>` : "";
    return `<section${report.paged && index > 0 ? ' class="page"' : ""}>${section.heading ? facts(section.heading, "who") : ""}${section.stats ? facts(section.stats, "stats") : ""}<div class="wrap"><table><thead>${head}</thead><tbody>${
      rows.map((row, i) => `<tr${section.rowTones?.[i] ? ` class="r-${section.rowTones[i]}"` : ""}>${cells(row)}</tr>`).join("")}${totals}</tbody></table></div>${
      report.signature ? '<p class="sign"><span>توقيع الموظف: ..............................</span><span>توقيع المدير: ..............................</span></p>' : ""}</section>`;
  }).join("");
  const notes = [...(left < 0 ? [`يظهر هنا أول ${LIMIT} سطر. ملف Excel فيه كل السطور.`] : []), ...(report.notes ?? [])];
  return `<div class="rp${report.dense ? " dense" : ""}${report.portrait ? " tall" : ""}"><h1>${escapeHtml(report.title)}</h1><p class="sub">${escapeHtml(subtitle(report))}</p>${
    report.info ? `<p class="info">${escapeHtml(report.info)}</p>` : ""}${sections}${notes.map((note) => `<p class="notes">• ${escapeHtml(note)}</p>`).join("")}</div>`;
}

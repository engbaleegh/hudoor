import type { Tone } from "@/lib/labels";
import { show } from "@/lib/reports/format";
import { type Report, toneOf, valueOf } from "@/lib/reports/model";

const TONE: Record<Tone, string> = { good: "text-good", warn: "text-warn", bad: "text-bad font-semibold", info: "text-info", quiet: "text-quiet" };
const PREVIEW = 1000;

export function ReportTable({ report }: { report: Report }) {
  const cell = "border border-line " + (report.dense ? "px-1 py-1 text-[11px] leading-tight" : "px-1.5 py-1.5 text-[13px]");
  const align = (i: number) => (report.columns[i].kind === "text" && report.columns[i].width >= 9 ? "text-start" : "text-center");
  let left = PREVIEW;
  return (
    <div className="space-y-6">
      {report.sections.map((section, index) => {
        const rows = section.rows.slice(0, Math.max(0, left));
        left -= section.rows.length;
        if (rows.length === 0 && index > 0) return null;
        return (
          <section key={index} className={index > 0 ? "break-before-page" : ""}>
            {section.heading && (
              <dl className="mb-3 flex flex-wrap gap-x-7 gap-y-1">
                {section.heading.map((item) => <div key={item.label} className="flex gap-1.5"><dt className="text-quiet">{item.label}:</dt><dd className="font-semibold">{item.value}</dd></div>)}
              </dl>
            )}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse bg-white">
                <thead><tr>{report.columns.map((column, i) => <th key={i} className={`${cell} bg-[#edefee] text-center font-semibold`}>{column.label}</th>)}</tr></thead>
                <tbody>
                  {rows.map((cells, r) => (
                    <tr key={r}>{cells.map((item, i) => {
                      const tone = toneOf(item);
                      const text = show(valueOf(item), report.columns[i].kind);
                      const plain = /^[\x20-\x7e\n]*$/.test(text);
                      return <td key={i} className={`${cell} ${align(i)} ${tone ? TONE[tone] : ""}`}>{plain ? <span className="num whitespace-pre">{text}</span> : text}</td>;
                    })}</tr>
                  ))}
                  {section.totals && rows.length === section.rows.length && (
                    <tr className="bg-[#f6f7f7] font-semibold">{section.totals.map((value, i) => <td key={i} className={`${cell} ${align(i)}`}><span className="num">{show(value, report.columns[i].kind)}</span></td>)}</tr>
                  )}
                </tbody>
              </table>
            </div>
            {report.signature && <p className="mt-6 flex gap-16"><span>توقيع الموظف: ..............................</span><span>توقيع المدير: ..............................</span></p>}
          </section>
        );
      })}
      {report.legend && <p className="text-sm text-quiet">{report.legend}</p>}
      {left < 0 && <p className="no-print text-warn">يظهر هنا أول {PREVIEW} صف. ملف Excel وWord فيهما كل الصفوف.</p>}
    </div>
  );
}

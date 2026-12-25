import Link from "next/link";
import { Empty, Field, PageTitle, Select } from "@/components/fields";
import { PrintButton } from "@/components/print";
import { ReportTable } from "@/components/report-table";
import { requireCompany } from "@/lib/auth";
import { db } from "@/lib/db";
import { REPORTS, type ReportKey, buildReport, maxDays } from "@/lib/reports/build";
import { rowCount } from "@/lib/reports/model";
import { readQuery } from "@/lib/reports/request";

export const metadata = { title: "التقارير" };
const KEYS = Object.keys(REPORTS) as ReportKey[];

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { company } = await requireCompany();
  const query = await searchParams;
  const [departments, employees] = await Promise.all([
    db.department.findMany({ where: { companyId: company.id }, orderBy: { name: "asc" } }),
    db.employee.findMany({ where: { companyId: company.id }, orderBy: { name: "asc" } }),
  ]);
  if (!query.report) {
    return (
      <>
        <PageTitle title="التقارير" about="اختر تقريرًا، ثم المدة. كل تقرير يُحفظ بصيغة Excel أو Word." />
        {(["يومية", "شهرية", "ملخصات"] as const).map((group) => (
          <section key={group} className="card">
            <h2 className="mb-1">{group}</h2>
            <ul className="grid gap-x-8 sm:grid-cols-2">
              {KEYS.filter((key) => REPORTS[key].group === group).map((key) => (
                <li key={key}><Link href={`/reports?report=${key}`} className="-mx-2 block rounded-lg px-2 py-2.5 hover:bg-soft"><span className="font-semibold text-brand">{REPORTS[key].title}</span><br /><span className="text-sm text-quiet">{REPORTS[key].about}</span></Link></li>
              ))}
            </ul>
          </section>
        ))}
      </>
    );
  }
  const { key, filter, shortened } = readQuery({ report: query.report, from: query.from, to: query.to, department: query.department, employee: query.employee }, company);
  const report = await buildReport(key, company, filter);
  const link = (format: string) =>
    `/reports/file?${new URLSearchParams({ report: key, from: filter.from, to: filter.to, department: filter.departmentId ?? "", employee: filter.employeeId ?? "", format })}`;
  const empty = rowCount(report) === 0;
  return (
    <>
      <div className="no-print"><Link href="/reports" className="text-brand">كل التقارير</Link></div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="hidden print:block">{report.company}</p><h1>{report.title}</h1><p className="text-quiet">من <span className="num">{report.from}</span> إلى <span className="num">{report.to}</span></p></div>
        {!empty && (
          <div className="no-print flex gap-2">
            <a href={link("xlsx")} className="btn">Excel</a><a href={link("docx")} className="btn">Word</a><PrintButton />
          </div>
        )}
      </div>
      <form className="no-print card grid items-end gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Select label="التقرير" name="report" defaultValue={key} options={KEYS.map((item) => ({ value: item, label: REPORTS[item].title }))} />
        <Field label="من" name="from" type="date" defaultValue={filter.from} /><Field label="إلى" name="to" type="date" defaultValue={filter.to} />
        <Select label="القسم" name="department" empty="كل الأقسام" defaultValue={filter.departmentId ?? ""} options={departments.map((item) => ({ value: item.id, label: item.name }))} />
        <Select label="الموظف" name="employee" empty="كل الموظفين" defaultValue={filter.employeeId ?? ""} options={employees.map((item) => ({ value: item.id, label: `${item.name} (${item.pin})` }))} />
        <button className="btn">عرض</button>
      </form>
      {shortened && <p className="no-print text-warn">هذا التقرير أقصى مدة له {maxDays(key)} يومًا، فقُصّرت المدة.</p>}
      <div className="card">{empty ? <Empty>لا توجد بيانات في هذه المدة.</Empty> : <ReportTable report={report} />}</div>
    </>
  );
}

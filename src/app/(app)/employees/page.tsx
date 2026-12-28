import Link from "next/link";
import { deleteEmployee, moveEmployees, saveEmployee } from "@/actions/people";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { Empty, Field, Num, PageTitle, Panel, Select } from "@/components/fields";
import { requireCompany } from "@/lib/auth";
import { dayOf } from "@shared/attendance/dates";
import { db } from "@/lib/db";

export const metadata = { title: "الموظفون" };

export default async function Employees({ searchParams }: { searchParams: Promise<{ q?: string; edit?: string }> }) {
  const { company } = await requireCompany();
  const { q = "", edit } = await searchParams;
  const [employees, departments, shifts] = await Promise.all([
    db.employee.findMany({
      where: { companyId: company.id, ...(q && { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { pin: q }] }) },
      include: { department: true, shift: true },
    }),
    db.department.findMany({ where: { companyId: company.id }, orderBy: { name: "asc" } }),
    db.shift.findMany({ where: { companyId: company.id }, orderBy: { name: "asc" } }),
  ]);
  employees.sort((a, b) => a.pin.localeCompare(b.pin, "en", { numeric: true }));
  const options = (list: { id: string; name: string }[]) => list.map((item) => ({ value: item.id, label: item.name }));
  const editing = edit ? await db.employee.findFirst({ where: { id: edit, companyId: company.id } }) : null;

  return (
    <>
      <PageTitle title="الموظفون" about="يُضافون من جهاز البصمة عند السحب. عدّل الاسم والقسم من هنا.">
        <form className="flex gap-2"><Field label="" name="q" aria-label="بحث" defaultValue={q} placeholder="الاسم أو الرقم" /><button className="btn-plain self-end py-2">بحث</button></form>
      </PageTitle>
      <Panel key={editing?.id ?? "new"} title={editing ? `تعديل ${editing.name}` : "إضافة موظف"} open={!!editing}>
        <ActionForm action={saveEmployee} submit="حفظ" reset={!editing} className="space-y-4">
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="رقم الموظف في الجهاز" name="pin" dir="ltr" defaultValue={editing?.pin} required />
            <Field label="الاسم" name="name" defaultValue={editing?.name} required />
            <Field label="الوظيفة" name="position" defaultValue={editing?.position ?? ""} />
            <Select label="القسم" name="departmentId" empty="بدون قسم" defaultValue={editing?.departmentId ?? ""} options={options(departments)} />
            <Select label="الدوام" name="shiftId" empty="حسب القسم أو الشركة" defaultValue={editing?.shiftId ?? ""} options={options(shifts)} />
            <Field label="تاريخ التعيين" name="startDate" type="date" defaultValue={editing?.startDate ? dayOf(editing.startDate) : ""} hint="فارغ: من أول بصمة له." />
            <Field label="آخر يوم عمل" name="endDate" type="date" defaultValue={editing?.endDate ? dayOf(editing.endDate) : ""} hint="لمن ترك العمل." />
          </div>
        </ActionForm>
        {editing && <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-line pt-3"><Link href="/employees" className="text-brand">إغلاق</Link><ConfirmButton action={deleteEmployee} id={editing.id} label="حذف الموظف" question="ستُحذف بصماته وإجازاته نهائيًا. لمن ترك العمل اكتب آخر يوم عمل بدل الحذف." /></div>}
      </Panel>
      {employees.length === 0 ? <div className="card"><Empty>{q ? "لا توجد نتائج." : "لا يوجد موظفون بعد. اسحب من جهاز البصمة أو أضفهم يدويًا."}</Empty></div> : (
        <ActionForm action={moveEmployees} submit="نقل المحددين" button="btn-plain" className="card space-y-4">
          <div className="-mx-5 -mt-5 overflow-x-auto">
            <table className="table">
              <thead><tr><th><span className="sr-only">تحديد</span></th><th>الرقم</th><th>الاسم</th><th>الوظيفة</th><th>القسم</th><th>الدوام</th><th></th></tr></thead>
              <tbody>
                {employees.map((employee) => (
                  <tr key={employee.id} className={employee.endDate ? "text-quiet" : ""}>
                    <td><input type="checkbox" name="ids[]" value={employee.id} aria-label={`تحديد ${employee.name}`} className="size-4 accent-brand" /></td>
                    <td><Num>{employee.pin}</Num></td><td className="font-medium">{employee.name}{employee.endDate && " (ترك العمل)"}</td><td>{employee.position ?? "—"}</td>
                    <td>{employee.department?.name ?? "—"}</td><td>{employee.shift?.name ?? "—"}</td>
                    <td><Link href={`/employees?edit=${employee.id}`} className="text-brand">تعديل</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Select label="انقل المحددين إلى قسم" name="departmentId" empty="بدون قسم" options={options(departments)} className="max-w-xs" />
        </ActionForm>
      )}
    </>
  );
}

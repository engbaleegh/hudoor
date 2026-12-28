import { addHoliday, addLeave, deleteHoliday, deleteLeave } from "@/actions/schedule";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { Empty, Field, Num, PageTitle, Panel, Select } from "@/components/fields";
import { requireCompany } from "@/lib/auth";
import { dayOf } from "@shared/attendance/dates";
import { db } from "@/lib/db";
import { LEAVE_LABEL } from "@shared/attendance/labels";

export const metadata = { title: "الإجازات والعطل" };

export default async function Leaves() {
  const { company } = await requireCompany();
  const where = { companyId: company.id };
  const [leaves, holidays, employees] = await Promise.all([
    db.leave.findMany({ where, orderBy: { from: "desc" }, include: { employee: true }, take: 300 }),
    db.holiday.findMany({ where, orderBy: { from: "desc" } }),
    db.employee.findMany({ where: { ...where, endDate: null }, orderBy: { name: "asc" } }),
  ]);
  return (
    <>
      <PageTitle title="الإجازات والعطل" about="أيامها لا تُحسب غيابًا." />
      <section className="space-y-3">
        <h2>إجازات الموظفين</h2>
        <Panel title="إضافة إجازة">
          <ActionForm action={addLeave} submit="إضافة" reset className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Select label="الموظف" name="employeeId" empty="اختر" required options={employees.map((item) => ({ value: item.id, label: `${item.name} (${item.pin})` }))} />
              <Select label="النوع" name="type" options={Object.entries(LEAVE_LABEL).map(([value, label]) => ({ value, label }))} />
              <Field label="ملاحظة" name="note" />
              <Field label="من" name="from" type="date" required /><Field label="إلى" name="to" type="date" required />
            </div>
          </ActionForm>
        </Panel>
        <div className="card overflow-x-auto p-0">
          {leaves.length === 0 ? <Empty>لا توجد إجازات.</Empty> : (
            <table className="table">
              <thead><tr><th>الموظف</th><th>النوع</th><th>من</th><th>إلى</th><th>ملاحظة</th><th></th></tr></thead>
              <tbody>{leaves.map((leave) => (
                <tr key={leave.id}>
                  <td className="font-medium">{leave.employee.name}</td><td>{LEAVE_LABEL[leave.type]}</td>
                  <td><Num>{dayOf(leave.from)}</Num></td><td><Num>{dayOf(leave.to)}</Num></td><td>{leave.note ?? "—"}</td>
                  <td><ConfirmButton action={deleteLeave} id={leave.id} question="حذف الإجازة؟" /></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </section>
      <section className="space-y-3">
        <h2>العطل الرسمية</h2>
        <Panel title="إضافة عطلة">
          <ActionForm action={addHoliday} submit="إضافة" reset className="grid items-end gap-4 sm:grid-cols-4">
            <Field label="الاسم" name="name" placeholder="مثل: عيد الفطر" required />
            <Field label="من" name="from" type="date" required /><Field label="إلى" name="to" type="date" required />
          </ActionForm>
        </Panel>
        <div className="card overflow-x-auto p-0">
          {holidays.length === 0 ? <Empty>لا توجد عطل.</Empty> : (
            <table className="table">
              <thead><tr><th>العطلة</th><th>من</th><th>إلى</th><th></th></tr></thead>
              <tbody>{holidays.map((holiday) => (
                <tr key={holiday.id}><td className="font-medium">{holiday.name}</td><td><Num>{dayOf(holiday.from)}</Num></td><td><Num>{dayOf(holiday.to)}</Num></td><td><ConfirmButton action={deleteHoliday} id={holiday.id} question="حذف العطلة؟" /></td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </section>
    </>
  );
}

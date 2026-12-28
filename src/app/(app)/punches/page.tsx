import { addPunch, deletePunch } from "@/actions/punches";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { Empty, Field, Num, PageTitle, Panel, Select } from "@/components/fields";
import { ImportFile } from "@/components/import";
import { requireCompany } from "@/lib/auth";
import { addDays, dayOf, isDay, toDate, wallNow } from "@shared/attendance/dates";
import { db } from "@/lib/db";
import { SOURCE_LABEL } from "@shared/attendance/labels";

export const metadata = { title: "البصمات" };
const LIMIT = 500;

export default async function Punches({ searchParams }: { searchParams: Promise<{ day?: string; employee?: string }> }) {
  const { company } = await requireCompany();
  const query = await searchParams;
  const today = dayOf(wallNow(company.timezone));
  const day = isDay(query.day) ? query.day : today;
  const [employees, punches] = await Promise.all([
    db.employee.findMany({ where: { companyId: company.id }, orderBy: { name: "asc" } }),
    db.punch.findMany({
      where: { companyId: company.id, employeeId: query.employee || undefined, at: { gte: toDate(day), lt: toDate(addDays(day, 1)) } },
      include: { employee: true, device: true, createdBy: true }, orderBy: { at: "desc" }, take: LIMIT,
    }),
  ]);
  const options = employees.map((item) => ({ value: item.id, label: `${item.name} (${item.pin})` }));
  return (
    <>
      <PageTitle title="البصمات" about="كما وصلت من الجهاز. للمدد الأطول افتح تقرير «سجل البصمات»." />
      <Panel title="رفع ملف من USB"><ImportFile /></Panel>
      <Panel title="إضافة بصمة نسيها موظف">
        <ActionForm action={addPunch} submit="إضافة" reset className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <Select label="الموظف" name="employeeId" empty="اختر" options={options} required />
            <Field label="التاريخ" name="date" type="date" defaultValue={day} required /><Field label="الوقت" name="time" type="time" required />
            <Field label="السبب" name="note" placeholder="مثل: نسي البصمة" required />
          </div>
        </ActionForm>
      </Panel>
      <form className="flex flex-wrap items-end gap-3">
        <Field label="اليوم" name="day" type="date" defaultValue={day} />
        <Select label="الموظف" name="employee" empty="كل الموظفين" defaultValue={query.employee ?? ""} options={options} />
        <button className="btn-plain py-2">عرض</button>
      </form>
      <div className="card overflow-x-auto p-0">
        {punches.length === 0 ? <Empty>لا توجد بصمات في هذا اليوم.</Empty> : (
          <table className="table">
            <thead><tr><th>الوقت</th><th>الرقم</th><th>الموظف</th><th>المصدر</th><th>ملاحظة</th><th></th></tr></thead>
            <tbody>{punches.map((punch) => (
              <tr key={punch.id}>
                <td><Num>{punch.at.toISOString().slice(11, 19)}</Num></td><td><Num>{punch.employee.pin}</Num></td><td className="font-medium">{punch.employee.name}</td>
                <td>{punch.source === "DEVICE" && punch.device ? punch.device.name : SOURCE_LABEL[punch.source]}</td>
                <td>{[punch.note, punch.createdBy?.name].filter(Boolean).join("، ") || "—"}</td>
                <td>{punch.source === "MANUAL" && <ConfirmButton action={deletePunch} id={punch.id} question="حذف البصمة؟" />}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {punches.length === LIMIT && <p className="text-quiet">يظهر أحدث {LIMIT} بصمة فقط.</p>}
    </>
  );
}

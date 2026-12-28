import { deleteDepartment, saveDepartment } from "@/actions/people";
import { addOverride, deleteOverride, deleteShift, saveShift } from "@/actions/schedule";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { Check, Empty, Field, Num, PageTitle, Panel, Select } from "@/components/fields";
import type { Shift } from "@/generated/prisma/client";
import { requireCompany } from "@/lib/auth";
import { WEEKDAYS, clock, dayOf } from "@shared/attendance/dates";
import { db } from "@/lib/db";

export const metadata = { title: "الدوام والأقسام" };

export default async function Shifts() {
  const { company } = await requireCompany();
  const where = { companyId: company.id };
  const [shifts, departments, employees, overrides] = await Promise.all([
    db.shift.findMany({ where, orderBy: { name: "asc" } }),
    db.department.findMany({ where, orderBy: { name: "asc" }, include: { shift: true, _count: { select: { employees: true } } } }),
    db.employee.findMany({ where: { ...where, endDate: null }, orderBy: { name: "asc" } }),
    db.scheduleOverride.findMany({ where, orderBy: { from: "desc" }, include: { shift: true, department: true, employee: true } }),
  ]);
  const shiftOptions = shifts.map((shift) => ({ value: shift.id, label: shift.name }));

  return (
    <>
      <PageTitle title="الدوام والأقسام" about="دوام الموظف يغلب دوام قسمه، ودوام القسم يغلب الدوام الأساسي للشركة." />
      <section className="space-y-3">
        <h2>أوقات الدوام</h2>
        {shifts.map((shift) => (
          <details key={shift.id} className="card">
            <summary>
              <span className="font-semibold">{shift.name}</span>{" "}
              <Num>{clock(shift.startMinute)}</Num> إلى{shift.breakStart !== null && shift.breakEnd !== null && <> <Num>{clock(shift.breakStart)}</Num>، ثم <Num>{clock(shift.breakEnd)}</Num> إلى</>} <Num>{clock(shift.endMinute)}</Num>
              {shift.endMinute < shift.startMinute && " من اليوم التالي"}
              <span className="text-quiet">، الراحة: {shift.restDays.map((day) => WEEKDAYS[day]).join(" و") || "لا يوجد"}</span>
              {company.defaultShiftId === shift.id && <span className="ms-2 rounded bg-soft px-2 py-0.5 text-sm text-brand">الأساسي</span>}
            </summary>
            <ShiftForm shift={shift} isDefault={company.defaultShiftId === shift.id} />
            <div className="mt-3 border-t border-line pt-3"><ConfirmButton action={deleteShift} id={shift.id} label="حذف الدوام" question="من يعمل به سيتبع دوام قسمه أو الدوام الأساسي." /></div>
          </details>
        ))}
        <Panel title="إضافة دوام" open={shifts.length === 0}><ShiftForm isDefault={shifts.length === 0} /></Panel>
      </section>

      <section className="space-y-3">
        <h2>الأقسام</h2>
        {departments.map((department) => (
          <details key={department.id} className="card">
            <summary><span className="font-semibold">{department.name}</span> <span className="text-quiet"><Num>{department._count.employees}</Num> موظف، {department.shift?.name ?? "الدوام الأساسي"}</span></summary>
            <ActionForm action={saveDepartment} submit="حفظ" className="mt-4 grid items-end gap-4 sm:grid-cols-3">
              <input type="hidden" name="id" value={department.id} />
              <Field label="الاسم" name="name" defaultValue={department.name} required />
              <Select label="الدوام" name="shiftId" empty="الدوام الأساسي" defaultValue={department.shiftId ?? ""} options={shiftOptions} />
            </ActionForm>
            <div className="mt-3 border-t border-line pt-3"><ConfirmButton action={deleteDepartment} id={department.id} label="حذف القسم" question="يبقى موظفوه دون قسم." /></div>
          </details>
        ))}
        <Panel title="إضافة قسم">
          <ActionForm action={saveDepartment} submit="إضافة" reset className="grid items-end gap-4 sm:grid-cols-3">
            <Field label="الاسم" name="name" required />
            <Select label="الدوام" name="shiftId" empty="الدوام الأساسي" options={shiftOptions} />
          </ActionForm>
        </Panel>
      </section>

      <section className="space-y-3">
        <h2>دوام مؤقت</h2>
        <p className="text-quiet">لمدة محددة مثل رمضان، أو لتبديل وردية موظف. أضف وقت الدوام أولًا ثم اختره هنا.</p>
        <div className="card overflow-x-auto p-0">
          {overrides.length === 0 ? <Empty>لا يوجد دوام مؤقت.</Empty> : (
            <table className="table">
              <thead><tr><th>الدوام</th><th>لمن</th><th>من</th><th>إلى</th><th></th></tr></thead>
              <tbody>
                {overrides.map((item) => (
                  <tr key={item.id}>
                    <td>{item.shift.name}</td><td>{item.employee?.name ?? (item.department ? `قسم ${item.department.name}` : "كل الموظفين")}</td>
                    <td><Num>{dayOf(item.from)}</Num></td><td><Num>{dayOf(item.to)}</Num></td>
                    <td><ConfirmButton action={deleteOverride} id={item.id} question="حذف؟" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <Panel title="إضافة دوام مؤقت">
          <ActionForm action={addOverride} submit="إضافة" reset className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Select label="الدوام" name="shiftId" options={shiftOptions} required />
              <Field label="من" name="from" type="date" required /><Field label="إلى" name="to" type="date" required />
              <Select label="القسم" name="departmentId" empty="كل الأقسام" options={departments.map((item) => ({ value: item.id, label: item.name }))} />
              <Select label="أو موظف واحد" name="employeeId" empty="كل الموظفين" options={employees.map((item) => ({ value: item.id, label: `${item.name} (${item.pin})` }))} />
            </div>
          </ActionForm>
        </Panel>
      </section>
    </>
  );
}

function ShiftForm({ shift, isDefault }: { shift?: Shift; isDefault: boolean }) {
  return (
    <ActionForm action={saveShift} submit="حفظ" reset={!shift} className="mt-4 space-y-4">
      {shift && <input type="hidden" name="id" value={shift.id} />}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="الاسم" name="name" defaultValue={shift?.name} placeholder="مثل: الوردية الصباحية" required />
        <Field label="بداية الدوام" name="start" type="time" defaultValue={clock(shift?.startMinute ?? 480)} required />
        <Field label="نهاية الدوام" name="end" type="time" defaultValue={clock(shift?.endMinute ?? 960)} required hint="إذا كانت قبل البداية فالدوام ينتهي في اليوم التالي." />
        <Field label="سماح التأخير (دقيقة)" name="graceLate" type="number" min={0} defaultValue={shift?.graceLate ?? 10} required />
        <Field label="سماح الخروج المبكر (دقيقة)" name="graceEarly" type="number" min={0} defaultValue={shift?.graceEarly ?? 10} required />
        <Field label="الاستراحة (دقيقة)" name="breakMinutes" type="number" min={0} defaultValue={shift?.breakMinutes ?? 0} required hint="للدوام المتصل فقط. تُخصم ممن حضر أكثر من نصفه." />
        <Field label="يبدأ الإضافي بعد (دقيقة)" name="overtimeAfter" type="number" min={0} defaultValue={shift?.overtimeAfter ?? 30} required />
      </div>
      <div className="grid items-end gap-4 rounded-lg bg-soft p-4 sm:grid-cols-3">
        <Check label="الدوام على فترتين (صباح ومساء)" name="split" defaultChecked={!!shift && shift.breakStart !== null} />
        <Field label="نهاية الفترة الأولى" name="breakStart" type="time" defaultValue={clock(shift?.breakStart ?? 720)} />
        <Field label="بداية الفترة الثانية" name="breakEnd" type="time" defaultValue={clock(shift?.breakEnd ?? 960)} />
      </div>
      <fieldset><legend className="label">أيام الراحة</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">{WEEKDAYS.map((name, day) => <Check key={name} label={name} name="restDays[]" value={day} defaultChecked={(shift?.restDays ?? [5, 6]).includes(day)} />)}</div>
      </fieldset>
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        <Check label="حساب العمل الإضافي" name="countOvertime" defaultChecked={!shift || shift.overtimeAfter !== null} />
        <Check label="الدوام الأساسي للشركة" name="isDefault" defaultChecked={isDefault} />
      </div>
    </ActionForm>
  );
}

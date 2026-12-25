import { changePassword } from "@/actions/auth";
import { addUser, removeUser, saveCompany } from "@/actions/settings";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { Field, PageTitle, Panel, Select } from "@/components/fields";
import { requireCompany } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "الإعدادات" };

export default async function SettingsPage() {
  const { company, user } = await requireCompany();
  const users = await db.user.findMany({ where: { companyId: company.id }, orderBy: { createdAt: "asc" } });
  return (
    <>
      <PageTitle title="الإعدادات" />
      <ActionForm action={saveCompany} submit="حفظ" className="card grid items-end gap-4 sm:grid-cols-3">
        <Field label="اسم الشركة (يظهر في التقارير)" name="name" defaultValue={company.name} required />
        <Select label="المنطقة الزمنية" name="timezone" dir="ltr" defaultValue={company.timezone} options={Intl.supportedValuesOf("timeZone").map((zone) => ({ value: zone, label: zone }))} />
      </ActionForm>
      <section className="card">
        <h2 className="mb-2">المستخدمون</h2>
        <ul className="divide-y divide-line">
          {users.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>{item.name}<br /><span className="num text-sm text-quiet">{item.email}</span></div>
              {item.id !== user.id && <ConfirmButton action={removeUser} id={item.id} question="لن يستطيع الدخول بعدها." />}
            </li>
          ))}
        </ul>
      </section>
      <Panel title="إضافة مستخدم">
        <ActionForm action={addUser} submit="إضافة" reset className="grid items-end gap-4 sm:grid-cols-4">
          <Field label="الاسم" name="name" required />
          <Field label="البريد" name="email" type="email" dir="ltr" autoComplete="off" required />
          <Field label="كلمة السر (10 أحرف على الأقل)" name="password" type="password" dir="ltr" autoComplete="new-password" minLength={10} required />
        </ActionForm>
      </Panel>
      <Panel title="تغيير كلمة سري">
        <ActionForm action={changePassword} submit="تغيير" reset className="grid items-end gap-4 sm:grid-cols-3">
          <Field label="الحالية" name="current" type="password" dir="ltr" autoComplete="current-password" required />
          <Field label="الجديدة" name="next" type="password" dir="ltr" autoComplete="new-password" minLength={10} required />
        </ActionForm>
      </Panel>
    </>
  );
}

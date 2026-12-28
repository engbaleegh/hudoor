import { createCompany, openCompany, resetPassword, updateCompany } from "@/actions/admin";
import { changePassword, logout } from "@/actions/auth";
import { ActionForm } from "@/components/forms";
import { Check, Empty, Field, Num, PageTitle, Panel } from "@/components/fields";
import { isExpired, requireOwner } from "@/lib/auth";
import { dayOf } from "@shared/attendance/dates";
import { db } from "@/lib/db";

export const metadata = { title: "الشركات" };

export default async function Admin() {
  await requireOwner();
  const companies = await db.company.findMany({
    include: { users: { orderBy: { createdAt: "asc" } }, _count: { select: { devices: true, employees: true } } }, orderBy: { createdAt: "asc" },
  });
  return (
    <main className="mx-auto max-w-5xl space-y-5 px-5 py-8">
      <PageTitle title="الشركات" about="كل شركة ترى بياناتها وحدها.">
        <form action={logout}><button className="btn-plain">خروج</button></form>
      </PageTitle>
      <Panel title="إضافة شركة" open={companies.length === 0}>
        <ActionForm action={createCompany} submit="إضافة الشركة" reset className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="اسم الشركة" name="company" required />
            <Field label="اسم المستخدم" name="name" required />
            <Field label="بريد المستخدم" name="email" type="email" dir="ltr" autoComplete="off" required />
            <Field label="كلمة سر المستخدم" name="password" type="password" dir="ltr" autoComplete="new-password" minLength={10} required hint="10 أحرف على الأقل." />
          </div>
        </ActionForm>
      </Panel>
      {companies.length === 0 && <div className="card"><Empty>لا توجد شركات بعد.</Empty></div>}
      {companies.map((company) => (
        <section key={company.id} className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2>{company.name}</h2>
              <p className="text-sm text-quiet">
                <Num>{company._count.devices}</Num> من <Num>{company.maxDevices}</Num> أجهزة، و<Num>{company._count.employees}</Num> موظف
                {isExpired(company) && <span className="text-bad">، الاشتراك متوقف</span>}
              </p>
            </div>
            <form action={openCompany}><input type="hidden" name="id" value={company.id} /><button className="btn">فتح</button></form>
          </div>
          <details>
            <summary className="text-brand">الاشتراك والمستخدمون</summary>
            <ActionForm action={updateCompany} submit="حفظ" className="mt-4 grid items-end gap-4 sm:grid-cols-4">
              <input type="hidden" name="id" value={company.id} />
              <Field label="الاسم" name="name" defaultValue={company.name} required />
              <Field label="أقصى عدد أجهزة" name="maxDevices" type="number" min={0} defaultValue={company.maxDevices} required />
              <Field label="ينتهي في (فارغ: مفتوح)" name="expiresAt" type="date" defaultValue={company.expiresAt ? dayOf(company.expiresAt) : ""} />
              <Check label="مفعّلة" name="active" defaultChecked={company.active} />
            </ActionForm>
            {company.users.map((user) => (
              <ActionForm key={user.id} action={resetPassword} submit="تغيير كلمة السر" button="btn-plain" reset className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
                <input type="hidden" name="id" value={user.id} />
                <div className="min-w-48 flex-1">{user.name}<br /><span className="num text-sm text-quiet">{user.email}</span></div>
                <Field label="كلمة سر جديدة" name="password" type="password" dir="ltr" autoComplete="new-password" minLength={10} required />
              </ActionForm>
            ))}
          </details>
        </section>
      ))}
      <Panel title="تغيير كلمة سري">
        <ActionForm action={changePassword} submit="تغيير" reset className="grid items-end gap-4 sm:grid-cols-3">
          <Field label="الحالية" name="current" type="password" dir="ltr" autoComplete="current-password" required />
          <Field label="الجديدة" name="next" type="password" dir="ltr" autoComplete="new-password" minLength={10} required />
        </ActionForm>
      </Panel>
    </main>
  );
}

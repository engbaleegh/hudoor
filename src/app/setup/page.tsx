import { redirect } from "next/navigation";
import { setup } from "@/actions/auth";
import { ActionForm } from "@/components/forms";
import { Field } from "@/components/fields";
import { db } from "@/lib/db";

export const metadata = { title: "الإعداد الأول" };
export const dynamic = "force-dynamic";

export default async function Setup() {
  if ((await db.user.count()) > 0) redirect("/login");
  return (
    <main className="mx-auto max-w-md px-5 py-[8vh]">
      <h1>الإعداد الأول</h1>
      <p className="mb-6 text-quiet">أنشئ حسابك كصاحب الخدمة. تُغلق هذه الصفحة بعد إنشائه.</p>
      <ActionForm action={setup} submit="إنشاء الحساب" className="card space-y-4">
        <Field label="رمز الإعداد" name="code" dir="ltr" autoComplete="off" required hint="قيمة SETUP_CODE التي وضعتها في إعدادات Vercel." />
        <Field label="اسمك" name="name" autoComplete="name" required />
        <Field label="البريد" name="email" type="email" dir="ltr" autoComplete="username" required />
        <Field label="كلمة السر" name="password" type="password" dir="ltr" autoComplete="new-password" minLength={10} required hint="10 أحرف على الأقل." />
      </ActionForm>
    </main>
  );
}

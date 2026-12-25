import { redirect } from "next/navigation";
import { login } from "@/actions/auth";
import { ActionForm } from "@/components/forms";
import { Field } from "@/components/fields";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "دخول" };

export default async function Login() {
  if (await getSession()) redirect("/");
  if ((await db.user.count()) === 0) redirect("/setup");
  return (
    <main className="mx-auto max-w-sm px-5 pt-[14vh]">
      <h1>حضور</h1>
      <p className="mb-6 text-quiet">ادخل لمتابعة حضور موظفيك.</p>
      <ActionForm action={login} submit="دخول" className="card space-y-4">
        <Field label="البريد" name="email" type="email" dir="ltr" autoComplete="username" required />
        <Field label="كلمة السر" name="password" type="password" dir="ltr" autoComplete="current-password" required />
      </ActionForm>
    </main>
  );
}

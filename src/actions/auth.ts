"use server";

import bcrypt from "bcryptjs";
import { timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { endSession, requireUser, startSession } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { clientIp, isBlocked, recordFailure } from "@/lib/throttle";
import { type Result, UserError, email, password, run, text } from "./result";

// تُقارن عند عدم وجود الحساب، حتى لا يكشف زمن الرد أي البريد مسجل
const DECOY = "$2b$12$/60eKCpnM06FwulGQG3V3uxFrbb5J3tzCXO2iSzTEcARZCGjy8ZHO";
const TOO_MANY = "محاولات كثيرة. انتظر ربع ساعة ثم أعد المحاولة";

export async function login(_: Result, form: FormData): Promise<Result> {
  return run(z.object({ email, password: z.string().min(1, "اكتب كلمة السر").max(200) }), form, async (data) => {
    const keys = [`login:${data.email}`, `login-ip:${clientIp(await headers())}`];
    if (await isBlocked(...keys)) throw new UserError(TOO_MANY);
    const user = await db.user.findUnique({ where: { email: data.email } });
    const valid = await bcrypt.compare(data.password, user?.passwordHash ?? DECOY);
    if (!user || !valid) {
      await recordFailure(...keys);
      throw new UserError("البريد أو كلمة السر غير صحيحة");
    }
    await startSession(user.id, user.companyId);
    redirect(user.role === "OWNER" && !user.companyId ? "/admin" : "/");
  });
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}

/** أول حساب: صاحب الخدمة. تُغلق هذه الصفحة نهائيًا بعد إنشائه. */
export async function setup(_: Result, form: FormData): Promise<Result> {
  return run(z.object({ code: z.string(), name: text("اسمك"), email, password }), form, async (data) => {
    const key = `setup:${clientIp(await headers())}`;
    if (await isBlocked(key)) throw new UserError(TOO_MANY);
    if ((await db.user.count()) > 0) throw new UserError("تم إنشاء الحساب الأول من قبل. ادخل من صفحة الدخول");
    const expected = process.env.SETUP_CODE;
    if (!expected || !timingSafeEqual(Buffer.from(sha256(expected)), Buffer.from(sha256(data.code.trim())))) {
      await recordFailure(key);
      throw new UserError("رمز الإعداد غير صحيح. تجده في إعدادات Vercel باسم SETUP_CODE");
    }
    const user = await db.user.create({
      data: { name: data.name, email: data.email, passwordHash: await bcrypt.hash(data.password, 12), role: "OWNER" },
    });
    await startSession(user.id, null);
    redirect("/admin");
  });
}

export async function changePassword(_: Result, form: FormData): Promise<Result> {
  const { user, companyId } = await requireUser();
  return run(z.object({ current: z.string(), next: password }), form, async (data) => {
    const key = `password:${user.id}`;
    if (await isBlocked(key)) throw new UserError(TOO_MANY);
    if (!(await bcrypt.compare(data.current, user.passwordHash))) {
      await recordFailure(key);
      throw new UserError("كلمة السر الحالية غير صحيحة");
    }
    await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(data.next, 12) } });
    // نخرج كل الأجهزة الأخرى
    await db.session.deleteMany({ where: { userId: user.id } });
    await startSession(user.id, companyId);
    return "تم تغيير كلمة السر";
  });
}

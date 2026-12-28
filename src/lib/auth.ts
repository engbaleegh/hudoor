import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { newToken, sha256 } from "./crypto";
import { dayOf } from "@shared/attendance/dates";
import { db } from "./db";

const COOKIE = "hudoor_session";
const DAYS = 14;

export async function startSession(userId: string, companyId: string | null): Promise<void> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + DAYS * 86_400_000);
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.session.create({ data: { tokenHash: sha256(token), userId, companyId, expiresAt } });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    path: "/", expires: expiresAt,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  jar.delete(COOKIE);
}

export const getSession = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) }, include: { user: true, company: true },
  });
  return session && session.expiresAt > new Date() ? session : null;
});

export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export async function requireOwner() {
  const session = await requireUser();
  if (session.user.role !== "OWNER") redirect("/");
  return session;
}

export const isExpired = (company: { active: boolean; expiresAt: Date | null }) =>
  !company.active || (company.expiresAt !== null && dayOf(company.expiresAt) < dayOf(new Date()));

/**
 * الشركة التي يعمل عليها المستخدم الآن. كل صفحة وكل إجراء يبدأ من هنا،
 * وكل استعلام بعده يجب أن يحمل companyId.
 */
export async function requireCompany() {
  const { user, company } = await requireUser();
  if (user.role === "OWNER") {
    if (!company) redirect("/admin");
    return { user, company };
  }
  // ننظر إلى شركة المستخدم نفسه، لا إلى الجلسة وحدها
  if (!company || company.id !== user.companyId) redirect("/login");
  if (isExpired(company)) redirect("/expired");
  return { user, company };
}

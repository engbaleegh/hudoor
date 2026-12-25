import { db } from "./db";

const WINDOW_MS = 15 * 60_000;
const LIMIT = 8;

/** true إذا تجاوز المفتاح عدد المحاولات الفاشلة في آخر ربع ساعة. */
export async function isBlocked(...keys: string[]): Promise<boolean> {
  const since = new Date(Date.now() - WINDOW_MS);
  const counts = await Promise.all(keys.map((key) => db.failedAttempt.count({ where: { key, at: { gte: since } } })));
  return counts.some((count) => count >= LIMIT);
}

export async function recordFailure(...keys: string[]): Promise<void> {
  await db.failedAttempt.createMany({ data: keys.map((key) => ({ key })) });
  await db.failedAttempt.deleteMany({ where: { at: { lt: new Date(Date.now() - WINDOW_MS) } } });
}

export const clientIp = (headers: Headers) => headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";

import { NextResponse } from "next/server";
import { pairRequestSchema } from "@shared/protocol";
import { failure } from "@/lib/agent-api";
import { isExpired } from "@/lib/auth";
import { newToken, sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { clientIp, isBlocked, recordFailure } from "@/lib/throttle";

export async function POST(request: Request) {
  const body = pairRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return failure(400, "رمز الربط غير صحيح");
  const key = `pair:${clientIp(request.headers)}`;
  if (await isBlocked(key)) return failure(429, "محاولات كثيرة. انتظر ربع ساعة ثم أعد المحاولة");

  const codeHash = sha256(body.data.code);
  const code = await db.pairingCode.findUnique({ where: { codeHash }, include: { company: true } });
  // الحذف هو ما يضمن استخدام الرمز مرة واحدة
  const used = code && (await db.pairingCode.deleteMany({ where: { codeHash } })).count === 1;
  if (!used || code.expiresAt < new Date() || isExpired(code.company)) {
    await recordFailure(key);
    return failure(400, "رمز الربط غير صحيح أو انتهت مدته. أنشئ رمزًا جديدًا من صفحة الأجهزة");
  }

  const token = newToken();
  await db.agent.create({
    data: {
      companyId: code.companyId, tokenHash: sha256(token), hostname: body.data.hostname,
      version: body.data.version, lastSeen: new Date(),
    },
  });
  return NextResponse.json({ token, companyName: code.company.name });
}

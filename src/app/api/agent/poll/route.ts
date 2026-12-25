import { NextResponse } from "next/server";
import { type Job, type Target, pollRequestSchema } from "@shared/protocol";
import { agentBlocked, agentFrom, failure } from "@/lib/agent-api";
import { decrypt } from "@/lib/crypto";
import { db } from "@/lib/db";

const POLL_MINUTES = 15;
const STALE_MS = 10 * 60_000;
/** نعيد قراءة الأيام الأخيرة احتياطًا؛ البصمات المكررة لا تُحفظ مرتين. */
const OVERLAP_MS = 3 * 86_400_000;

export async function POST(request: Request) {
  const agent = await agentFrom(request);
  if (!agent) return failure(401, "هذا الكمبيوتر غير مربوط بالموقع");
  if (agentBlocked(agent)) return failure(403, "اشتراك الشركة متوقف");
  const body = pollRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return failure(400, "طلب غير صحيح");

  const now = new Date();
  await db.agent.update({ where: { id: agent.id }, data: { lastSeen: now, version: body.data.version } });
  await db.job.updateMany({
    where: { agentId: agent.id, status: "RUNNING", startedAt: { lt: new Date(now.getTime() - STALE_MS) } },
    data: { status: "FAILED", error: "انقطع العمل قبل أن يكتمل", finishedAt: now },
  });

  const devices = await db.device.findMany({
    where: { agentId: agent.id, autoPullMinutes: { gt: 0 }, jobs: { none: { status: { in: ["PENDING", "RUNNING"] } } } },
  });
  // هامش دقيقتين حتى لا يفوّت الجهاز موعده بسبب ثوانٍ
  const due = devices.filter((device) =>
    !device.lastPullAt || now.getTime() - device.lastPullAt.getTime() >= (device.autoPullMinutes - 2) * 60_000);
  const recentlyFailed = new Set(
    (await db.job.findMany({
      where: { deviceId: { in: due.map((device) => device.id) }, status: "FAILED", finishedAt: { gt: new Date(now.getTime() - (POLL_MINUTES - 1) * 60_000) } },
      select: { deviceId: true },
    })).map((job) => job.deviceId),
  );
  await db.job.createMany({
    data: due.filter((device) => !recentlyFailed.has(device.id))
      .map((device) => ({ companyId: agent.companyId, agentId: agent.id, deviceId: device.id, type: "PULL" as const })),
  });

  const pending = await db.job.findMany({
    where: { agentId: agent.id, status: "PENDING" }, include: { device: true }, orderBy: { createdAt: "asc" }, take: 20,
  });
  const jobs: Job[] = [];
  for (const job of pending) {
    const claimed = await db.job.updateMany({ where: { id: job.id, status: "PENDING" }, data: { status: "RUNNING", startedAt: now } });
    if (claimed.count === 0) continue;
    if (job.type === "SCAN") {
      jobs.push({ id: job.id, type: "SCAN" });
    } else if (job.device) {
      const { vendor, ip, port, username, passwordEnc, lastLogAt } = job.device;
      const target: Target = {
        vendor, ip, port, username: username ?? undefined, password: passwordEnc ? decrypt(passwordEnc) : undefined,
      };
      const since = lastLogAt && !job.full ? new Date(lastLogAt.getTime() - OVERLAP_MS).toISOString().slice(0, 19) : undefined;
      jobs.push({ id: job.id, type: "PULL", target, since });
    }
  }
  return NextResponse.json({ jobs, pollMinutes: POLL_MINUTES, companyName: agent.company.name });
}

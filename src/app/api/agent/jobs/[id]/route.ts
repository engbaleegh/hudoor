import { NextResponse } from "next/server";
import { jobReportSchema } from "@shared/protocol";
import { agentBlocked, agentFrom, failure } from "@/lib/agent-api";
import { db } from "@/lib/db";
import { savePunches, saveUsers } from "@/lib/punches";

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const agent = await agentFrom(request);
  if (!agent) return failure(401, "هذا الكمبيوتر غير مربوط بالموقع");
  if (agentBlocked(agent)) return failure(403, "اشتراك الشركة متوقف");
  const parsed = jobReportSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure(400, "بيانات غير صحيحة من الأداة");
  const report = parsed.data;

  const job = await db.job.findFirst({ where: { id: (await params).id, agentId: agent.id, status: "RUNNING" } });
  if (!job) return failure(409, "الطلب منتهٍ أو أُلغي");
  const finishedAt = new Date();

  switch (report.kind) {
    case "scan":
      await db.job.update({ where: { id: job.id }, data: { status: "DONE", found: report.devices, finishedAt } });
      break;
    case "failed":
      await db.job.update({ where: { id: job.id }, data: { status: "FAILED", error: report.error, finishedAt } });
      break;
    case "users":
      await saveUsers(agent.companyId, report.users);
      break;
    case "logs": {
      if (!job.deviceId || report.logs.length === 0) break;
      const added = await savePunches(agent.companyId, report.logs, { source: "DEVICE", deviceId: job.deviceId });
      // startedAt يتجدد مع كل دفعة، حتى لا يُعد السحب الطويل متوقفًا
      await db.job.update({ where: { id: job.id }, data: { newPunches: { increment: added }, startedAt: finishedAt } });
      const last = report.logs.reduce((max, log) => (log.at > max ? log.at : max), "");
      // جهاز ساعته في المستقبل لا يجوز أن يخفي بصمات الأيام القادمة
      const lastLogAt = new Date(Math.min(Date.parse(`${last}Z`), Date.now() + 86_400_000));
      await db.device.updateMany({
        where: { id: job.deviceId, OR: [{ lastLogAt: null }, { lastLogAt: { lt: lastLogAt } }] }, data: { lastLogAt },
      });
      break;
    }
    case "done":
      await db.job.update({ where: { id: job.id }, data: { status: "DONE", finishedAt } });
      if (job.deviceId) {
        await db.device.update({
          where: { id: job.deviceId },
          data: { lastPullAt: finishedAt, serial: report.info.serial, model: report.info.model, clockDriftSeconds: report.info.clockDriftSeconds },
        });
      }
  }
  return NextResponse.json({});
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { VENDORS, foundDeviceSchema } from "@shared/protocol";
import { requireCompany } from "@/lib/auth";
import { encrypt, newPairingCode, sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { type Result, UserError, idOnly, integer, optionalText, run, text } from "./result";

export async function createPairingCode(): Promise<{ code: string }> {
  const { company } = await requireCompany();
  const code = newPairingCode();
  await db.pairingCode.deleteMany({ where: { OR: [{ companyId: company.id }, { expiresAt: { lt: new Date() } }] } });
  await db.pairingCode.create({ data: { codeHash: sha256(code), companyId: company.id, expiresAt: new Date(Date.now() + 15 * 60_000) } });
  return { code };
}

export async function removeAgent(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    await db.agent.deleteMany({ where: { id, companyId: company.id } });
    revalidatePath("/devices");
    return "أُلغي ربط الكمبيوتر";
  });
}

async function agentOf(companyId: string, id: string) {
  const agent = await db.agent.findFirst({ where: { id, companyId } });
  if (!agent) throw new UserError("اختر الكمبيوتر المربوط");
  return agent;
}

export async function requestScan(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(z.object({ agentId: z.string() }), form, async ({ agentId }) => {
    const agent = await agentOf(company.id, agentId);
    const waiting = await db.job.count({ where: { agentId, type: "SCAN", status: { in: ["PENDING", "RUNNING"] } } });
    if (!waiting) await db.job.create({ data: { companyId: company.id, agentId: agent.id, type: "SCAN" } });
    revalidatePath("/devices");
    return "أُرسل طلب البحث";
  });
}

const deviceFields = z.object({
  name: text("اسم الجهاز", 60),
  vendor: z.enum(VENDORS, "اختر الشركة"),
  ip: z.ipv4("عنوان الجهاز غير صحيح"),
  port: integer("المنفذ", 1, 65535),
  username: optionalText(64),
  password: optionalText(128),
  agentId: z.string({ error: "اختر الكمبيوتر المربوط" }).min(1, "اختر الكمبيوتر المربوط"),
  autoPullMinutes: integer("السحب التلقائي", 0, 1440),
});

export async function addDevice(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(deviceFields.extend({ found: optionalText(1000) }), form, async ({ password, found, ...data }) => {
    await agentOf(company.id, data.agentId);
    if ((await db.device.count({ where: { companyId: company.id } })) >= company.maxDevices) {
      throw new UserError(`اشتراكك يسمح بعدد ${company.maxDevices} من الأجهزة`);
    }
    const known = found ? foundDeviceSchema.partial().safeParse(JSON.parse(found)).data : undefined;
    const device = await db.device.create({
      data: { ...data, companyId: company.id, passwordEnc: password && encrypt(password), serial: known?.serial, model: known?.model },
    });
    await db.job.create({ data: { companyId: company.id, agentId: data.agentId, deviceId: device.id, type: "PULL", full: true } });
    revalidatePath("/devices");
    return "أُضيف الجهاز وبدأ أول سحب";
  }, "هذا الجهاز مضاف من قبل");
}

export async function updateDevice(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(deviceFields.extend({ id: z.string(), clearPassword: z.literal("on").optional() }), form, async ({ id, password, clearPassword, ...data }) => {
    await agentOf(company.id, data.agentId);
    const passwordEnc = password ? encrypt(password) : clearPassword ? null : undefined;
    await db.device.updateMany({ where: { id, companyId: company.id }, data: { ...data, username: data.username ?? null, passwordEnc } });
    revalidatePath("/devices");
  }, "يوجد جهاز آخر بهذا العنوان");
}

export async function removeDevice(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly, form, async ({ id }) => {
    await db.device.deleteMany({ where: { id, companyId: company.id } });
    revalidatePath("/devices");
    return "حُذف الجهاز، وبقيت بصماته محفوظة";
  });
}

export async function requestPull(_: Result, form: FormData): Promise<Result> {
  const { company } = await requireCompany();
  return run(idOnly.extend({ full: z.string().optional() }), form, async ({ id, full }) => {
    const device = await db.device.findFirst({ where: { id, companyId: company.id } });
    if (!device) throw new UserError("الجهاز غير موجود");
    if (!device.agentId) throw new UserError("اختر من إعدادات الجهاز الكمبيوتر الذي يسحب منه");
    const waiting = await db.job.count({ where: { deviceId: id, status: { in: ["PENDING", "RUNNING"] } } });
    if (!waiting) {
      await db.job.create({ data: { companyId: company.id, agentId: device.agentId, deviceId: id, type: "PULL", full: full === "1" } });
    }
    revalidatePath("/devices");
    return "أُرسل طلب السحب";
  });
}

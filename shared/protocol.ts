import { z } from "zod";

/**
 * العقد بين أداة السحب (على كمبيوتر العميل) والموقع.
 *
 * كل الأوقات هنا «وقت ساعة الجهاز» بصيغة YYYY-MM-DDTHH:mm:ss دون منطقة زمنية،
 * لأن أجهزة البصمة لا تحفظ المنطقة الزمنية.
 */
export const WALL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

export const VENDORS = ["ZKTECO", "HIKVISION", "ANVIZ", "SUPREMA", "DAHUA"] as const;
export type Vendor = (typeof VENDORS)[number];

/** الشركات التي نستطيع السحب منها الآن. البقية تُكتشف فقط. */
export const PULLABLE: readonly Vendor[] = ["ZKTECO", "HIKVISION", "ANVIZ"];

export const VENDOR_LABEL: Record<Vendor, string> = {
  ZKTECO: "ZKTeco",
  HIKVISION: "Hikvision",
  ANVIZ: "Anviz",
  SUPREMA: "Suprema",
  DAHUA: "Dahua",
};

export const DEFAULT_PORT: Record<Vendor, number> = {
  ZKTECO: 4370,
  HIKVISION: 80,
  ANVIZ: 5010,
  SUPREMA: 51211,
  DAHUA: 37777,
};

export const foundDeviceSchema = z.object({
  vendor: z.enum(VENDORS),
  ip: z.ipv4(),
  port: z.number().int().min(1).max(65535),
  /** false: وجدنا المنفذ مفتوحًا دون أن نتأكد من نوع الجهاز */
  confirmed: z.boolean(),
  needsPassword: z.boolean(),
  serial: z.string().max(100).optional(),
  model: z.string().max(100).optional(),
});
export type FoundDevice = z.infer<typeof foundDeviceSchema>;

export const deviceUserSchema = z.object({
  pin: z.string().min(1).max(40),
  name: z.string().max(120),
});
export type DeviceUser = z.infer<typeof deviceUserSchema>;

export const deviceLogSchema = z.object({
  pin: z.string().min(1).max(40),
  at: z.string().regex(WALL_TIME),
  state: z.number().int().min(0).max(255).nullable(),
  verify: z.number().int().min(0).max(255).nullable(),
});
export type DeviceLog = z.infer<typeof deviceLogSchema>;

export const targetSchema = z.object({
  vendor: z.enum(VENDORS),
  ip: z.ipv4(),
  port: z.number().int().min(1).max(65535),
  username: z.string().max(64).optional(),
  password: z.string().max(128).optional(),
});
export type Target = z.infer<typeof targetSchema>;

export const jobSchema = z.discriminatedUnion("type", [
  z.object({ id: z.string(), type: z.literal("SCAN") }),
  z.object({
    id: z.string(),
    type: z.literal("PULL"),
    target: targetSchema,
    /** اسحب السجلات من هذا الوقت فقط. غائب: اسحب كل شيء */
    since: z.string().regex(WALL_TIME).optional(),
  }),
]);
export type Job = z.infer<typeof jobSchema>;

export const pairRequestSchema = z.object({
  code: z.string().min(6).max(20),
  hostname: z.string().max(100),
  version: z.string().max(20),
});
export const pairResponseSchema = z.object({ token: z.string(), companyName: z.string() });

export const pollRequestSchema = z.object({ version: z.string().max(20) });
export const pollResponseSchema = z.object({
  jobs: z.array(jobSchema),
  /** بعد كم دقيقة يسأل مرة أخرى */
  pollMinutes: z.number(),
  companyName: z.string(),
});

export const BATCH_SIZE = 2000;

export const deviceInfoSchema = z.object({
  serial: z.string().max(100).optional(),
  model: z.string().max(100).optional(),
  /** ساعة الجهاز ناقص ساعة الكمبيوتر بالثواني */
  clockDriftSeconds: z.number().int().optional(),
});
export type DeviceInfo = z.infer<typeof deviceInfoSchema>;

export const jobReportSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("scan"), devices: z.array(foundDeviceSchema).max(500) }),
  z.object({ kind: z.literal("users"), users: z.array(deviceUserSchema).max(BATCH_SIZE) }),
  z.object({ kind: z.literal("logs"), logs: z.array(deviceLogSchema).max(BATCH_SIZE) }),
  z.object({
    kind: z.literal("done"),
    info: deviceInfoSchema,
    userCount: z.number().int(),
    logCount: z.number().int(),
  }),
  z.object({ kind: z.literal("failed"), error: z.string().max(500) }),
]);
export type JobReport = z.infer<typeof jobReportSchema>;

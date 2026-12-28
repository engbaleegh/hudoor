import { z } from "zod";

export type Result = { ok?: string; error?: string } | null;
export type Action = (previous: Result, form: FormData) => Promise<Result>;

/** خطأ نصه مكتوب للمستخدم. */
export class UserError extends Error {}

const isDuplicate = (error: unknown) => (error as { code?: string })?.code === "P2002";

/**
 * يتحقق من الحقول ثم ينفذ الإجراء، ويحوّل الأخطاء المتوقعة إلى رسالة في النموذج.
 * redirect ترمي خطأ خاصًا بـ Next فنعيد رميه كما هو.
 */
export async function run<S extends z.ZodType>(
  schema: S, form: FormData, work: (data: z.infer<S>) => Promise<string | void>, duplicate = "هذه القيمة موجودة من قبل",
): Promise<Result> {
  const fields: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    if (!key.startsWith("$")) fields[key] = key.endsWith("[]") ? form.getAll(key) : form.get(key);
  }
  const parsed = schema.safeParse(fields);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    return { ok: (await work(parsed.data)) ?? "تم الحفظ" };
  } catch (error) {
    if (error instanceof UserError) return { error: error.message };
    if (isDuplicate(error)) return { error: duplicate };
    throw error;
  }
}

const blank = (value: unknown) => (value === "" || value === null ? undefined : value);
export const text = (label: string, max = 120) => z.string({ error: `اكتب ${label}` }).trim().min(1, `اكتب ${label}`).max(max, `${label} طويل`);
export const optionalText = (max = 200) => z.preprocess(blank, z.string().trim().max(max, "النص طويل").optional());
export const optionalId = z.preprocess(blank, z.string().max(40).optional());
export const day = (label: string) => z.iso.date(`اختر ${label}`);
export const optionalDay = z.preprocess(blank, z.iso.date("تاريخ غير صحيح").optional());
export const time = (label: string) => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, `اكتب ${label}`);
export const optionalTime = z.preprocess(blank, z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "وقت غير صحيح").optional());
export const integer = (label: string, min: number, max: number) =>
  z.coerce.number({ error: `${label}: اكتب رقمًا` }).int(`${label}: اكتب رقمًا صحيحًا`).min(min, `${label}: أقل قيمة ${min}`).max(max, `${label}: أكبر قيمة ${max}`);
export const password = z.string().min(10, "كلمة السر 10 أحرف على الأقل").max(72, "كلمة السر طويلة");
export const email = z.string().trim().toLowerCase().pipe(z.email("بريد غير صحيح"));
export const idOnly = z.object({ id: z.string().min(1).max(40) });

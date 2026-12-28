/**
 * التاريخ نص YYYY-MM-DD، ووقت البصمة هو ساعة الجهاز محفوظة كأنها UTC.
 * بهذا لا تؤثر المنطقة الزمنية للخادم على أي حساب.
 */
export const DAY_MS = 86_400_000;

export const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
export const dayOf = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (day: string, count: number) => dayOf(new Date(toDate(day).getTime() + count * DAY_MS));
export const weekday = (day: string) => toDate(day).getUTCDay();
export const isDay = (text: unknown): text is string =>
  typeof text === "string" && /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) && dayOf(toDate(text)) === text;

export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** الوقت الآن على ساعة الشركة، بنفس طريقة حفظ البصمات. */
export function wallNow(timezone: string, now = new Date()): Date {
  const text = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone, dateStyle: "short", timeStyle: "medium",
  }).format(now);
  return new Date(`${text.replace(" ", "T")}Z`);
}

export const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

const pad = (value: number) => String(value).padStart(2, "0");
/** دقائق من منتصف الليل إلى HH:mm؛ ما بعد 24:00 يظهر كوقت اليوم التالي. */
export const clock = (minutes: number) => {
  const inDay = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(inDay / 60))}:${pad(inDay % 60)}`;
};
export const duration = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(Math.floor(minutes % 60))}`;
export const parseClock = (text: string) => {
  const [hours, minutes] = text.split(":").map(Number);
  return hours * 60 + minutes;
};

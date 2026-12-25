import type { DeviceInfo, DeviceLog, DeviceUser, Target } from "../../../shared/protocol";

export interface PullResult {
  info: DeviceInfo;
  users: DeviceUser[];
  logs: DeviceLog[];
}

/** كل وحدة ربط تقرأ من الجهاز فقط، ولا ترسل أي أمر يغيّر فيه شيئًا. */
export type Driver = (target: Target, onProgress: (message: string) => void) => Promise<PullResult>;

/** خطأ نعرضه للمستخدم كما هو. */
export class DeviceError extends Error {}

export function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

export function wallTime(y: number, mo: number, d: number, h: number, mi: number, s: number): string {
  return `${pad(y, 4)}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}`;
}

export function nowWallTime(now = new Date()): string {
  return wallTime(
    now.getFullYear(), now.getMonth() + 1, now.getDate(),
    now.getHours(), now.getMinutes(), now.getSeconds(),
  );
}

export function secondsBetween(later: string, earlier: string): number {
  return Math.round((Date.parse(`${later}Z`) - Date.parse(`${earlier}Z`)) / 1000);
}

/** يتأكد أن الوقت تاريخ حقيقي؛ السجلات التالفة في بعض الأجهزة تعطي 2023-02-31 مثلًا. */
export function isRealTime(value: string): boolean {
  const parsed = Date.parse(`${value}Z`);
  return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 19) === value;
}

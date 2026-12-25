import type { DeviceLog, Target, Vendor } from "../../../shared/protocol";
import { VENDOR_LABEL } from "../../../shared/protocol";
import { pullAnviz } from "./anviz";
import { pullHikvision } from "./hikvision";
import { DeviceError, type Driver, type PullResult } from "./types";
import { pullZk } from "./zk";

const DRIVERS: Partial<Record<Vendor, Driver>> = {
  ZKTECO: pullZk,
  ANVIZ: pullAnviz,
  HIKVISION: pullHikvision,
};

export async function pull(target: Target, onProgress: (message: string) => void = () => {}): Promise<PullResult> {
  const driver = DRIVERS[target.vendor];
  if (!driver) {
    throw new DeviceError(
      `السحب المباشر من أجهزة ${VENDOR_LABEL[target.vendor]} غير متوفر بعد. نزّل ملف السجلات من الجهاز وارفعه في الموقع.`,
    );
  }
  const result = await driver(target, onProgress);
  return { ...result, logs: result.logs.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)) };
}

export function logsSince(logs: DeviceLog[], since?: string): DeviceLog[] {
  return since ? logs.filter((log) => log.at >= since) : logs;
}

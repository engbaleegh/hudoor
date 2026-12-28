import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const log = (pin: string, at: string) => ({ pin, at, verify: 1, state: 0 });
const pull = (logs: ReturnType<typeof log>[], users = [{ pin: "101", name: "موظف أول" }, { pin: "103", name: "" }]) =>
  ({ info: {}, users, logs }) as never;

async function fresh() {
  vi.resetModules();
  return { store: await import("../src/store"), reports: await import("../src/reports") };
}

describe("بيانات الأداة المحلية", () => {
  beforeEach(() => {
    process.env.HUDOOR_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "hudoor-"));
  });

  it("السحب الجديد يُضاف إلى القديم بلا تكرار ويبقى بعد إعادة التشغيل", async () => {
    const { store } = await fresh();
    store.addPull(pull([log("101", "2026-03-01T08:00:00"), log("103", "2026-03-01T08:01:00")]));
    store.addPull(pull([log("101", "2026-03-01T08:00:00"), log("101", "2026-03-02T08:00:00")]));
    const again = (await fresh()).store.overview();
    expect(again.people.map(({ pin, count }) => [pin, count])).toEqual([["101", 2], ["103", 1]]);
    expect(again.lastDay).toBe("2026-03-02");
    expect(again.months).toEqual(["2026-03"]);
  });

  it("الدوام الذي أكده المستخدم لا يغيّره سحب جديد", async () => {
    const { store } = await fresh();
    store.addPull(pull([log("101", "2026-03-01T08:00:00")]));
    const settings = structuredClone(store.overview().settings!);
    expect(settings.guessed).toBe(true);
    settings.guessed = false;
    settings.shifts[0].startMinute = 540;
    store.saveSettings(settings);
    store.addPull(pull([log("101", "2026-03-02T08:00:00")]));
    expect(store.overview().settings!.shifts[0].startMinute).toBe(540);
  });

  it("الاسم المكتوب والبصمة المضافة يظهران في التقرير، والاسم لا يُنفَّذ كصفحة", async () => {
    const { store, reports } = await fresh();
    store.addPull(pull([log("103", "2026-03-01T08:00:00"), log("101", "2026-03-02T08:00:00")]));
    const settings = structuredClone(store.overview().settings!);
    settings.people["103"] = { name: "<img src=x>" };
    settings.corrections.push({ pin: "103", at: "2026-03-01T16:05:00", note: "نسي البصمة" });
    store.saveSettings(settings);
    const { html } = reports.reportHtml(new URLSearchParams({ report: "daily", from: "2026-03-01", to: "2026-03-01" }));
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).not.toContain("<img");
    expect(html).toContain("16:05");
  });

  it("يرفض إعدادات ناقصة ومدة أطول من شهر", async () => {
    const { store, reports } = await fresh();
    store.addPull(pull([log("101", "2026-03-01T08:00:00")]));
    const settings = structuredClone(store.overview().settings!);
    settings.holidays.push({ name: "عطلة", from: "2026-03-05", to: "2026-03-01" });
    expect(() => store.saveSettings(settings)).toThrow("تاريخ النهاية قبل البداية");
    expect(() => reports.reportHtml(new URLSearchParams({ report: "daily", from: "2026-01-01", to: "2026-03-01" }))).toThrow("31");
  });
});

/**
 * لا يصل مستخدم شركة إلى بيانات شركة أخرى، حتى لو عرف معرّفاتها.
 * يحتاج قاعدة اختبار: TEST_DATABASE_URL
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Company } from "@/generated/prisma/client";

const url = process.env.TEST_DATABASE_URL;
const current = vi.hoisted(() => ({ company: null as unknown, user: { id: "u" } }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireCompany: async () => current, isExpired: (c: Company) => !c.active }));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  return data;
};

describe.skipIf(!url)("فصل الشركات", () => {
  let mine: Company;
  let theirs: Record<"company" | "employee" | "shift" | "department" | "device" | "agent" | "punch" | "leave" | "holiday" | "override" | "user", { id: string }>;
  let db: typeof import("@/lib/db").db;
  const token = "their-agent-token";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.AUTH_SECRET = "test-secret-test-secret-test-secret-";
    db = (await import("@/lib/db")).db;
  });

  beforeEach(async () => {
    const { sha256 } = await import("@/lib/crypto");
    await db.user.deleteMany();
    await db.company.deleteMany();
    mine = await db.company.create({ data: { name: "شركتي" } });
    current.company = mine;
    const company = await db.company.create({ data: { name: "شركة أخرى" } });
    const companyId = company.id;
    const dates = { from: new Date("2026-12-01"), to: new Date("2026-12-02") };
    const shift = await db.shift.create({ data: { companyId, name: "s", startMinute: 480, endMinute: 960 } });
    const department = await db.department.create({ data: { companyId, name: "d" } });
    const employee = await db.employee.create({ data: { companyId, pin: "1", name: "e" } });
    const agent = await db.agent.create({ data: { companyId, hostname: "pc", version: "1", tokenHash: sha256(token) } });
    const device = await db.device.create({ data: { companyId, agentId: agent.id, name: "dev", vendor: "ZKTECO", ip: "10.0.0.5", port: 4370, autoPullMinutes: 0 } });
    theirs = {
      company, shift, department, employee, agent, device,
      punch: await db.punch.create({ data: { companyId, employeeId: employee.id, at: new Date("2026-12-01T08:00:00Z"), source: "MANUAL" } }),
      leave: await db.leave.create({ data: { companyId, employeeId: employee.id, type: "SICK", ...dates } }),
      holiday: await db.holiday.create({ data: { companyId, name: "h", ...dates } }),
      override: await db.scheduleOverride.create({ data: { companyId, shiftId: shift.id, ...dates } }),
      user: await db.user.create({ data: { companyId, name: "x", email: "x@example.com", passwordHash: "x" } }),
    };
  });

  const snapshot = async () => JSON.stringify(await db.company.findUnique({
    where: { id: theirs.company.id },
    include: { users: true, shifts: true, departments: true, employees: true, agents: true, devices: true, punches: true, leaves: true, holidays: true, overrides: true, jobs: true },
  }));

  it("كل إجراءات الحذف والتعديل لا تمس الشركة الأخرى", async () => {
    const [devices, people, schedule, punches, settings] = await Promise.all([
      import("@/actions/devices"), import("@/actions/people"), import("@/actions/schedule"), import("@/actions/punches"), import("@/actions/settings"),
    ]);
    const before = await snapshot();
    const id = (key: keyof typeof theirs) => form({ id: theirs[key].id });
    const myAgent = await db.agent.create({ data: { companyId: mine.id, hostname: "me", version: "1", tokenHash: "me" } });
    const dates = { from: "2026-12-05", to: "2026-12-06" };

    await devices.removeAgent(null, id("agent"));
    await devices.removeDevice(null, id("device"));
    await devices.requestPull(null, id("device"));
    await devices.requestScan(null, form({ agentId: theirs.agent.id }));
    await devices.updateDevice(null, form({ id: theirs.device.id, name: "hack", vendor: "ZKTECO", ip: "10.0.0.9", port: "1", agentId: myAgent.id, autoPullMinutes: "0" }));
    await people.saveEmployee(null, form({ id: theirs.employee.id, pin: "9", name: "hack" }));
    await people.moveEmployees(null, form({ "ids[]": theirs.employee.id }));
    await people.deleteEmployee(null, id("employee"));
    await people.saveDepartment(null, form({ id: theirs.department.id, name: "hack" }));
    await people.deleteDepartment(null, id("department"));
    await schedule.saveShift(null, form({ id: theirs.shift.id, name: "hack", start: "09:00", end: "10:00", graceLate: "0", graceEarly: "0", breakMinutes: "0", overtimeAfter: "0", isDefault: "on" }));
    await schedule.deleteShift(null, id("shift"));
    await schedule.deleteOverride(null, id("override"));
    await schedule.deleteHoliday(null, id("holiday"));
    await schedule.deleteLeave(null, id("leave"));
    await punches.deletePunch(null, id("punch"));
    await settings.removeUser(null, id("user"));
    expect(await snapshot()).toBe(before);

    // ولا نقبل ربط بياناتنا بسجلات شركة أخرى
    const refused = await Promise.all([
      devices.addDevice(null, form({ name: "n", vendor: "ZKTECO", ip: "10.0.0.7", port: "4370", agentId: theirs.agent.id, autoPullMinutes: "0" })),
      people.saveEmployee(null, form({ pin: "5", name: "n", departmentId: theirs.department.id })),
      people.saveDepartment(null, form({ name: "n", shiftId: theirs.shift.id })),
      schedule.addOverride(null, form({ shiftId: theirs.shift.id, ...dates })),
      schedule.addLeave(null, form({ employeeId: theirs.employee.id, type: "SICK", ...dates })),
      punches.addPunch(null, form({ employeeId: theirs.employee.id, date: "2026-12-05", time: "08:00", note: "n" })),
    ]);
    expect(refused.every((result) => result?.error)).toBe(true);
    expect((await db.company.findUnique({ where: { id: mine.id } }))!.defaultShiftId).toBeNull();
    expect(await snapshot()).toBe(before);
  });

  it("كل التقارير لا تعرض موظفي شركة أخرى", async () => {
    const { REPORTS, buildReport } = await import("@/lib/reports/build");
    const range = { from: "2026-12-01", to: "2026-12-03" };
    for (const key of Object.keys(REPORTS) as (keyof typeof REPORTS)[]) {
      for (const filter of [range, { ...range, employeeId: theirs.employee.id }, { ...range, departmentId: theirs.department.id }]) {
        const report = await buildReport(key, mine, filter);
        expect(report.sections.flatMap((section) => section.rows), key).toEqual([]);
      }
    }
  });

  it("الأداة لا ترسل إلا لطلبات شركتها، والدفعة المكررة لا تتكرر", async () => {
    const { POST } = await import("@/app/api/agent/jobs/[id]/route");
    const { sha256 } = await import("@/lib/crypto");
    await db.agent.create({ data: { companyId: mine.id, hostname: "me", version: "1", tokenHash: sha256("mine") } });
    const job = await db.job.create({ data: { companyId: theirs.company.id, agentId: theirs.agent.id, deviceId: theirs.device.id, type: "PULL", status: "RUNNING", startedAt: new Date() } });
    const send = (bearer: string, body: unknown) =>
      POST(new Request("http://x", { method: "POST", headers: { authorization: `Bearer ${bearer}` }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: job.id }) });
    const logs = { kind: "logs", logs: [{ pin: "77", at: "2026-12-03T08:00:00", state: 0, verify: 1 }] };

    expect((await send("nobody", logs)).status).toBe(401);
    expect((await send("mine", logs)).status).toBe(409);
    expect((await send(token, { kind: "logs", logs: [{ pin: "77", at: "bad" }] })).status).toBe(400);
    expect((await send(token, logs)).status).toBe(200);
    expect((await send(token, logs)).status).toBe(200);
    expect(await db.punch.count({ where: { employee: { pin: "77" } } })).toBe(1);
    expect(await db.punch.count({ where: { companyId: mine.id } })).toBe(0);
    await db.company.update({ where: { id: theirs.company.id }, data: { active: false } });
    expect((await send(token, logs)).status).toBe(403);
  });
});

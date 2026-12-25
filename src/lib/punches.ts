import type { DeviceUser } from "@shared/protocol";
import { db } from "./db";

export interface NewPunch {
  pin: string;
  /** YYYY-MM-DDTHH:mm:ss */
  at: string;
  verify?: number | null;
  state?: number | null;
}

/** يضيف موظفي الجهاز. الاسم الذي عدّله المستخدم في الموقع لا يتغير. */
export async function saveUsers(companyId: string, users: DeviceUser[]): Promise<void> {
  const pins = users.map((user) => user.pin);
  const known = new Map(
    (await db.employee.findMany({ where: { companyId, pin: { in: pins } }, select: { id: true, pin: true, name: true } }))
      .map((employee) => [employee.pin, employee]),
  );
  await db.employee.createMany({
    data: users.filter((user) => !known.has(user.pin)).map((user) => ({ companyId, pin: user.pin, name: user.name || user.pin })),
    skipDuplicates: true,
  });
  for (const user of users) {
    const employee = known.get(user.pin);
    if (employee && employee.name === employee.pin && user.name && user.name !== employee.name) {
      await db.employee.update({ where: { id: employee.id }, data: { name: user.name } });
    }
  }
}

/** يحفظ البصمات ويعيد عدد الجديد منها. إعادة إرسال الدفعة نفسها لا تكرر شيئًا. */
export async function savePunches(
  companyId: string,
  punches: NewPunch[],
  origin: { source: "DEVICE"; deviceId: string } | { source: "FILE" },
): Promise<number> {
  if (punches.length === 0) return 0;
  const pins = [...new Set(punches.map((punch) => punch.pin))];
  // بصمة لموظف حُذف من الجهاز: نضيفه برقمه بدل أن تضيع
  await db.employee.createMany({ data: pins.map((pin) => ({ companyId, pin, name: pin })), skipDuplicates: true });
  const ids = new Map(
    (await db.employee.findMany({ where: { companyId, pin: { in: pins } }, select: { id: true, pin: true } }))
      .map((employee) => [employee.pin, employee.id]),
  );
  const { count } = await db.punch.createMany({
    data: punches.map((punch) => ({
      companyId, employeeId: ids.get(punch.pin)!, at: new Date(`${punch.at}Z`),
      verify: punch.verify, state: punch.state, ...origin,
    })),
    skipDuplicates: true,
  });
  return count;
}

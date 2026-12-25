/**
 * يشغّل جهاز ZKTeco وهميًا للتجربة اليدوية:
 *   npm run agent:simulate -- [المنفذ] [العنوان] [كلمة السر]
 */
import { startFakeZk } from "./fake-zk";

const [port = "4370", host = "127.0.0.1", key = "0"] = process.argv.slice(2);
const names = ["أحمد علي", "سارة محمد", "خالد حسن", "منى عبدالله", "يوسف صالح", "Omar Nasser"];
const users = names.map((name, i) => ({ uid: i + 1, pin: String(101 + i), name }));

const logs: { pin: string; at: string; verify: number; state: number }[] = [];
const today = new Date();
for (let back = 60; back >= 0; back--) {
  const day = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - back));
  if (day.getUTCDay() === 5) continue;
  users.forEach(({ pin }, i) => {
    // أرقام ثابتة لكل يوم وموظف، حتى تتكرر النتيجة نفسها عند كل تشغيل
    const seed = (day.getUTCDate() * 7 + i * 13) % 20;
    if (seed === 3) return;
    const stamp = (minutes: number) => new Date(day.getTime() + minutes * 60_000).toISOString().slice(0, 19);
    logs.push({ pin, at: stamp(470 + seed * 2), verify: 1, state: 0 });
    if (seed !== 7) logs.push({ pin, at: stamp(seed === 11 ? 920 : 960 + seed), verify: 1, state: 1 });
  });
}

const now = () => {
  const local = new Date();
  return new Date(local.getTime() - local.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
};
startFakeZk({ users, logs, commKey: Number(key), clock: now }, "tcp", Number(port), host).then(() =>
  console.log(`جهاز وهمي يعمل على ${host}:${port} وفيه ${users.length} موظفين و${logs.length} سجلًا`),
);

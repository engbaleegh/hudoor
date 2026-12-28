/**
 * يشغّل جهاز ZKTeco وهميًا للتجربة اليدوية:
 *   npm run agent:simulate -- [المنفذ] [العنوان] [كلمة السر]
 *
 * بياناته تشبه الواقع: دوام على فترتين، وبصمات مكررة بفارق ثوانٍ، وموظفون بلا أسماء،
 * وبصمات منسية، ويوم لم يبصم فيه أحد، وموظف ترك العمل.
 */
import { startFakeZk } from "./fake-zk";

const [port = "4370", host = "127.0.0.1", key = "0"] = process.argv.slice(2);
const names = ["أحمد علي", "سارة محمد", "", "منى عبدالله", "يوسف صالح", "", "Omar Nasser", "سالم قاسم"];
const users = names.map((name, i) => ({ uid: i + 1, pin: String(101 + i), name }));

// أرقام عشوائية ثابتة، حتى تتكرر النتيجة نفسها عند كل تشغيل
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const logs: { pin: string; at: string; verify: number; state: number }[] = [];
const today = new Date();
for (let back = 75; back >= 0; back--) {
  const day = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - back));
  if (day.getUTCDay() === 5 || back === 17) continue;
  users.forEach(({ pin }, i) => {
    if (i === 7 && back < 50) return;
    if (random() < 0.05) return;
    const half = random() < 0.04;
    for (const [slot, minute] of [480, 720, 960, 1200].entries()) {
      if (half && slot > 1) continue;
      if (random() < 0.03) continue;
      const drift = slot % 2 === 0 ? (random() < 0.15 ? 12 + random() * 40 : -8 + random() * 14) : random() < 0.05 ? -40 : random() * (slot === 3 && random() < 0.2 ? 90 : 8);
      const at = day.getTime() + (minute + drift) * 60_000;
      const repeats = random() < 0.3 ? 2 + Math.floor(random() * 2) : 1;
      for (let n = 0; n < repeats; n++) {
        const stamp = new Date(at + n * 3000);
        if (stamp.getTime() > Date.now()) continue;
        logs.push({ pin, at: stamp.toISOString().slice(0, 19), verify: 1, state: 0 });
      }
    }
  });
}
logs.sort((a, b) => a.at.localeCompare(b.at));

const now = () => {
  const local = new Date();
  return new Date(local.getTime() - local.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
};
startFakeZk({ users, logs, commKey: Number(key), clock: now }, "tcp", Number(port), host).then(() =>
  console.log(`جهاز وهمي يعمل على ${host}:${port} وفيه ${users.length} موظفين و${logs.length} سجلًا`),
);

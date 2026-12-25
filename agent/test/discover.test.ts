import { afterAll, beforeAll, expect, it } from "vitest";
import { hostsAround, isPrivate, scan } from "../src/discover";
import { startFakeZk } from "./fake-zk";

let device: Awaited<ReturnType<typeof startFakeZk>>;
beforeAll(async () => {
  device = await startFakeZk({ users: [], logs: [], commKey: 5 }, "tcp", 4370, "127.0.0.77");
});
afterAll(() => device.close());

it("يجد الجهاز في الشبكة ويعرف شركته ومنفذه وأن له كلمة سر", async () => {
  const seen: number[] = [];
  const devices = await scan((done) => seen.push(done), [{ name: "lan", address: "127.0.0.65", hosts: hostsAround("127.0.0.65", 27) }]);
  expect(devices).toMatchObject([{ vendor: "ZKTECO", ip: "127.0.0.77", port: 4370, confirmed: true, needsPassword: true }]);
  expect(seen.at(-1)).toBe(29);
}, 20_000);
it("لا يفحص عناوين الإنترنت", () => {
  expect(isPrivate("8.8.8.8")).toBe(false);
  expect(isPrivate("192.168.1.5")).toBe(true);
  expect(hostsAround("10.1.2.3", 8)).toHaveLength(253);
});

import { afterEach, describe, expect, it } from "vitest";
import { pull } from "../src/drivers";
import { decodeRecord } from "../src/drivers/anviz";
import { CMD, checksum, decodeLogs, decodeText, recordSize, scrambleCommKey } from "../src/drivers/zk-protocol";
import { hostsAround, isPrivate, localNetworks } from "../src/discover";
import { startFakeAnviz, startFakeHikvision } from "./fake-others";
import { type FakeZkOptions, startFakeZk } from "./fake-zk";

const users = [
  { uid: 1, pin: "1", name: "أحمد" },
  { uid: 2, pin: "102", name: "Sara" },
];
const logs = Array.from({ length: 5000 }, (_, i) => ({
  pin: i % 2 ? "102" : "1",
  at: new Date(Date.UTC(2026, 0, 1, 8) + i * 3_600_000).toISOString().slice(0, 19),
  verify: 1,
  state: i % 2,
}));

const running: { close: () => void }[] = [];
afterEach(() => running.splice(0).forEach((device) => device.close()));

async function fake(options: Partial<FakeZkOptions> = {}, via: "tcp" | "udp" = "tcp") {
  const device = await startFakeZk({ users, logs, ...options }, via);
  running.push(device);
  return device;
}

const target = (port: number, extra = {}) => ({ vendor: "ZKTECO" as const, ip: "127.0.0.1", port, ...extra });

describe("بروتوكول ZKTeco مقابل الأمثلة المنشورة", () => {
  it("يحسب checksum كما في الحزم الملتقطة", () => {
    expect(checksum(Buffer.from("0b000000f38d03005a4b4661636556657273696f6e00", "hex"))).toBe(0x175a);
    expect(checksum(Buffer.from("d0070000f38d0a0009", "hex"))).toBe(0x6a29);
  });

  it("يفك سجل حضور ملتقطًا من جهاز حقيقي", () => {
    const row = Buffer.from(
      "0d00393939313131333333000000000000000000000000000000016bb3682300000000ff000000", "hex",
    );
    const body = Buffer.concat([row, Buffer.alloc(40 - row.length)]);
    const size = Buffer.from([40, 0, 0, 0]);
    expect(decodeLogs(Buffer.concat([size, body]), 1, [])).toEqual([
      { pin: "999111333", at: "2018-06-25T17:50:35", verify: 1, state: 0 },
    ]);
  });

  it("يستنتج طول السجل حتى لو زادت بصمة أثناء القراءة", () => {
    expect(recordSize(400, 10, [8, 16, 40])).toBe(40);
    expect(recordSize(440, 10, [8, 16, 40])).toBe(40);
    expect(recordSize(160, 10, [8, 16, 40])).toBe(16);
  });

  it("يقرأ الأسماء العربية بالترميزين، وحتى المقطوعة", () => {
    expect(decodeText(Buffer.from("محمد\0xx"))).toBe("محمد");
    expect(decodeText(Buffer.from([0xe3, 0xcd, 0xe3, 0xcf, 0]))).toBe("محمد");
    expect(decodeText(Buffer.from("محمد").subarray(0, 7))).toBe("محم");
  });
});

describe("السحب من ZKTeco", () => {
  for (const via of ["tcp", "udp"] as const) {
    it(`يسحب كل السجلات والموظفين عبر ${via}`, async () => {
      const device = await fake({}, via);
      const result = await pull(target(device.port));
      expect(result.info).toMatchObject({ serial: "FAKE0001", model: "K40-FAKE" });
      expect(result.users).toEqual([{ pin: "1", name: "أحمد" }, { pin: "102", name: "Sara" }]);
      expect(result.logs).toEqual(logs);
    });
  }

  it.each([8, 16] as const)("يقرأ السجلات القصيرة (%i بايت)", async (size) => {
    const device = await fake({ recordSize: size });
    expect((await pull(target(device.port))).logs).toEqual(logs);
  });

  it("يسحب من جهاز قديم لا يعرف الدفعات", async () => {
    const device = await fake({ legacy: true });
    expect((await pull(target(device.port))).logs).toHaveLength(5000);
  });

  it("يقبل كلمة السر الصحيحة ويرفض الناقصة برسالة واضحة", async () => {
    const device = await fake({ commKey: 12345 });
    expect((await pull(target(device.port, { password: "12345" }))).logs).toHaveLength(5000);
    await expect(pull(target(device.port))).rejects.toThrow("Comm Key");
  });

  it("جهاز فارغ", async () => {
    const device = await fake({ users: [], logs: [] });
    expect(await pull(target(device.port))).toMatchObject({ users: [], logs: [] });
  });

  it("لا يرسل إلا أوامر القراءة", async () => {
    const device = await fake({ commKey: 5 });
    await pull(target(device.port, { password: "5" }));
    const readOnly: number[] = [
      CMD.CONNECT, CMD.AUTH, CMD.OPTIONS_RRQ, CMD.GET_TIME, CMD.GET_FREE_SIZES,
      CMD.DATA_WRRQ, CMD.DATA_RDY, CMD.FREE_DATA, CMD.EXIT,
    ];
    expect(device.seen.filter((command) => !readOnly.includes(command))).toEqual([]);
  });

  it("كلمة السر المخلوطة تعتمد على رقم الجلسة", () => {
    expect(scrambleCommKey(1, 100)).not.toEqual(scrambleCommKey(1, 0x1100));
  });
});

describe("السحب من Anviz وHikvision", () => {
  const people = Array.from({ length: 35 }, (_, i) => ({ pin: String(i + 1), name: `موظف ${i + 1}` }));
  const some = logs.slice(0, 80);

  it("Anviz", async () => {
    const device = await startFakeAnviz({ users: people, logs: some });
    running.push(device);
    const result = await pull({ vendor: "ANVIZ", ip: "127.0.0.1", port: device.port });
    expect(result.users).toEqual(people);
    expect(result.logs.map(({ pin, at, state }) => ({ pin, at, state }))).toEqual(some.map(({ pin, at, state }) => ({ pin, at, state })));
    expect(result.info).toMatchObject({ model: "W1 Pro", serial: "ANV123" });
  });

  it("Anviz: سجل ملتقط من جهاز حقيقي", () => {
    const row = Buffer.from([0, 0, 0, 0x23, 0x29, 0x32, 0x74, 0xdc, 0x61, 8, 0x01, 0, 0, 0]);
    expect(decodeRecord(row)).toEqual({ pin: "9001", at: "2026-10-29T16:16:33", verify: 8, state: 1 });
  });

  it("Hikvision: يأخذ البصمات الناجحة فقط", async () => {
    const device = await startFakeHikvision({ users: people, logs: some }, "secret");
    running.push(device);
    const result = await pull({ vendor: "HIKVISION", ip: "127.0.0.1", port: device.port, password: "secret" });
    expect(result.users).toEqual(people);
    expect(result.logs.map(({ pin, at }) => ({ pin, at }))).toEqual(some.map(({ pin, at }) => ({ pin, at })));
  });

  it("Hikvision: كلمة سر خاطئة تُجرَّب مرة واحدة حتى لا يُقفل الجهاز", async () => {
    const device = await startFakeHikvision({ users: people, logs: some }, "secret");
    running.push(device);
    await expect(pull({ vendor: "HIKVISION", ip: "127.0.0.1", port: device.port, password: "x" })).rejects.toThrow("كلمة السر");
    expect(device.failures()).toBe(1);
  });
});

describe("نطاق البحث في الشبكة", () => {
  it("يفحص شبكة الكمبيوتر فقط", () => {
    const hosts = hostsAround("192.168.1.20", 24);
    expect(hosts).toHaveLength(253);
    expect(hosts).not.toContain("192.168.1.20");
    expect(hostsAround("10.5.6.7", 8)[0]).toBe("10.5.6.1");
  });

  it("لا يلمس العناوين العامة", () => {
    expect(isPrivate("8.8.8.8")).toBe(false);
    const entry = { family: "IPv4" as const, internal: false, mac: "", netmask: "255.255.255.0" };
    expect(localNetworks({
      a: [{ ...entry, address: "41.1.1.1", cidr: "41.1.1.1/24" }],
      b: [{ ...entry, address: "192.168.0.5", cidr: "192.168.0.5/24" }],
    }).map((network) => network.address)).toEqual(["192.168.0.5"]);
  });
});

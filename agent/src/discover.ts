import dgram from "node:dgram";
import net from "node:net";
import os from "node:os";
import type { FoundDevice, Vendor } from "../../shared/protocol";
import { AnvizClient, ascii, decodeFrame, encodeFrame } from "./drivers/anviz";
import { isapiRequest, parseChallenge } from "./drivers/hikvision";
import { ZkClient } from "./drivers/zk";

export interface Network {
  name: string;
  address: string;
  hosts: string[];
}

const toNumber = (ip: string) => ip.split(".").reduce((sum, part) => sum * 256 + Number(part), 0);
const toIp = (value: number) => [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join(".");

/** الشبكات الكبيرة نفحص منها جزء الكمبيوتر نفسه فقط (254 عنوانًا). */
export function hostsAround(address: string, prefix: number): string[] {
  const size = 2 ** (32 - Math.max(prefix, 24));
  const own = toNumber(address);
  const base = Math.floor(own / size) * size;
  const hosts: string[] = [];
  for (let host = base + 1; host < base + size - 1; host++) {
    if (host !== own) hosts.push(toIp(host));
  }
  return hosts;
}

/** شبكات الكمبيوتر الخاصة فقط، فلا نفحص أي عنوان على الإنترنت. */
export function localNetworks(interfaces = os.networkInterfaces()): Network[] {
  const networks: Network[] = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal || !isPrivate(entry.address)) continue;
      const prefix = Number(entry.cidr?.split("/")[1] ?? 24);
      networks.push({ name, address: entry.address, hosts: hostsAround(entry.address, prefix) });
    }
  }
  return networks;
}

export function isPrivate(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a === 127;
}

function portOpen(ip: string, port: number, timeout: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: ip, port });
    const finish = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeout, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

async function identifyZk(ip: string, port: number, via: "tcp" | "udp", timeout: number): Promise<FoundDevice | null> {
  let client: ZkClient | undefined;
  try {
    client = await ZkClient.open(ip, port, via, timeout);
    const accepted = await client.connect(0);
    const base = { vendor: "ZKTECO" as const, ip, port, confirmed: true, needsPassword: !accepted };
    if (!accepted) return base;
    return { ...base, serial: await client.option("~SerialNumber"), model: await client.option("~DeviceName") };
  } catch {
    return null;
  } finally {
    await client?.close();
  }
}

async function identifyAnviz(ip: string, port: number): Promise<FoundDevice | null> {
  let client: AnvizClient | undefined;
  try {
    client = await AnvizClient.open(ip, port, 3000);
    const model = await client.model();
    const serial = await client.serial().catch(() => undefined);
    return { vendor: "ANVIZ", ip, port, confirmed: true, needsPassword: false, model, serial };
  } catch {
    return null;
  } finally {
    client?.close();
  }
}

/** الكاميرات تستخدم الواجهة نفسها، فلا نجزم أنه جهاز بصمة قبل السحب منه. */
async function identifyHikvision(ip: string, port: number): Promise<FoundDevice | null> {
  try {
    const reply = await isapiRequest({ ip, port, timeout: 3000 }, "GET", "/ISAPI/System/deviceInfo");
    const header = reply.headers["www-authenticate"] ?? "";
    if (reply.status !== 401 || !/digest/i.test(header)) return null;
    const realm = parseChallenge(header).realm;
    return { vendor: "HIKVISION", ip, port, confirmed: false, needsPassword: true, model: realm?.slice(0, 100) };
  } catch {
    return null;
  }
}

const portOnly = (vendor: Vendor) => async (ip: string, port: number): Promise<FoundDevice> => ({
  vendor, ip, port, confirmed: false, needsPassword: true,
});

const PROBES: { port: number; identify: (ip: string, port: number) => Promise<FoundDevice | null> }[] = [
  {
    port: 4370,
    identify: async (ip, port) =>
      (await identifyZk(ip, port, "tcp", 4000)) ?? (await portOnly("ZKTECO")(ip, port)),
  },
  { port: 5010, identify: identifyAnviz },
  { port: 80, identify: identifyHikvision },
  { port: 51211, identify: portOnly("SUPREMA") },
  { port: 37777, identify: portOnly("DAHUA") },
];

async function probeHost(ip: string): Promise<FoundDevice[]> {
  const found = await Promise.all(
    PROBES.map(async ({ port, identify }) => ((await portOpen(ip, port, 1200)) ? identify(ip, port) : null)),
  );
  const devices = found.filter((device) => device !== null);
  // أجهزة ZKTeco القديمة لا ترد إلا عبر UDP
  if (!devices.some((device) => device.vendor === "ZKTECO")) {
    const old = await identifyZk(ip, 4370, "udp", 1200);
    if (old) devices.push(old);
  }
  return devices;
}

/** أجهزة Anviz ترد على نداء عام في الشبكة حتى لو كان عنوانها من شبكة أخرى. */
export function broadcastAnviz(waitMs = 2500): Promise<FoundDevice[]> {
  return new Promise((resolve) => {
    const found = new Map<string, FoundDevice>();
    const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      socket.close();
      resolve([...found.values()]);
    };
    socket.on("error", finish);
    socket.on("message", (message) => {
      try {
        const frame = decodeFrame(message)?.frame;
        if (!frame || frame.command !== 0x82 || frame.status !== 0 || frame.data.length < 59) return;
        const ip = [...frame.data.subarray(26, 30)].join(".");
        found.set(ip, {
          vendor: "ANVIZ", ip, port: frame.data.readUInt16BE(48) || 5010, confirmed: true, needsPassword: false,
          model: ascii(frame.data.subarray(0, 10)), serial: ascii(frame.data.subarray(10, 26)),
        });
      } catch {
        // حزمة من برنامج آخر
      }
    });
    socket.bind(5060, () => {
      socket.setBroadcast(true);
      socket.send(encodeFrame(0, 0x02, Buffer.alloc(0)), 5050, "255.255.255.255", () => {});
      setTimeout(finish, waitMs);
    });
  });
}

export async function scan(
  onProgress: (done: number, total: number) => void = () => {},
  networks = localNetworks(),
): Promise<FoundDevice[]> {
  const hosts = [...new Set(networks.flatMap((network) => network.hosts))];
  const found = new Map<string, FoundDevice>();
  const add = (device: FoundDevice) => found.set(`${device.ip}:${device.port}`, device);

  const broadcast = broadcastAnviz();
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < hosts.length) {
      (await probeHost(hosts[next++])).forEach(add);
      onProgress(++done, hosts.length);
    }
  };
  await Promise.all(Array.from({ length: 48 }, worker));
  (await broadcast).forEach(add);

  return [...found.values()].sort((a, b) => toNumber(a.ip) - toNumber(b.ip) || a.port - b.port);
}

/** فحص عنوان كتبه المستخدم بنفسه. */
export function probeAddress(ip: string): Promise<FoundDevice[]> {
  return probeHost(ip);
}

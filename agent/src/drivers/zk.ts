import dgram from "node:dgram";
import net from "node:net";
import type { Target } from "../../../shared/protocol";
import { DeviceError, type Driver, isRealTime, nowWallTime, secondsBetween } from "./types";
import {
  CMD, TCP_MAGIC, type Packet, decodeLogs, decodePacket, decodeTime, decodeUsers,
  encodePacket, scrambleCommKey, wrapTcp,
} from "./zk-protocol";

interface Transport {
  readonly maxChunk: number;
  send(packet: Buffer): void;
  onPacket: (packet: Buffer) => void;
  onClose: (error: Error) => void;
  close(): void;
}

function openTcp(ip: string, port: number, timeout: number): Promise<Transport> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: ip, port });
    const transport: Transport = {
      maxChunk: 0xffc0,
      send: (packet) => void socket.write(wrapTcp(packet)),
      onPacket: () => {},
      onClose: () => {},
      close: () => socket.destroy(),
    };
    const timer = setTimeout(() => socket.destroy(new Error("انتهت مهلة الاتصال")), timeout);
    let pending = Buffer.alloc(0);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(transport);
    });
    socket.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 8) {
        if (!pending.subarray(0, 4).equals(TCP_MAGIC)) {
          socket.destroy(new Error("رد غير مفهوم من الجهاز"));
          return;
        }
        const end = 8 + pending.readUInt32LE(4);
        if (pending.length < end) return;
        const packet = pending.subarray(8, end);
        pending = pending.subarray(end);
        if (packet.length >= 8) transport.onPacket(packet);
      }
    });
    socket.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
      transport.onClose(error);
    });
    socket.on("close", () => transport.onClose(new Error("أغلق الجهاز الاتصال")));
  });
}

function openUdp(ip: string, port: number): Promise<Transport> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    let closed = false;
    const transport: Transport = {
      maxChunk: 16 * 1024,
      send: (packet) => {
        if (!closed) socket.send(packet);
      },
      onPacket: () => {},
      onClose: () => {},
      close: () => {
        if (!closed) socket.close();
        closed = true;
      },
    };
    socket.on("message", (packet) => {
      if (packet.length >= 8) transport.onPacket(packet);
    });
    socket.on("error", (error) => {
      reject(error);
      transport.onClose(error);
    });
    socket.connect(port, ip, () => resolve(transport));
  });
}

export class ZkClient {
  private session = 0;
  private reply = 0;
  private queue: Packet[] = [];
  private failure: Error | null = null;
  private wake: (() => void) | null = null;

  private constructor(private transport: Transport, private timeout: number) {
    transport.onPacket = (raw) => {
      const packet = decodePacket(raw);
      if (packet.command === CMD.REG_EVENT) return;
      this.queue.push(packet);
      this.wake?.();
    };
    transport.onClose = (error) => {
      this.failure ??= error;
      this.wake?.();
    };
  }

  static async open(ip: string, port: number, via: "tcp" | "udp", timeout = 8000): Promise<ZkClient> {
    const transport = via === "tcp" ? await openTcp(ip, port, timeout) : await openUdp(ip, port);
    return new ZkClient(transport, timeout);
  }

  private async receive(): Promise<Packet> {
    const deadline = Date.now() + this.timeout;
    for (;;) {
      const packet = this.queue.shift();
      if (packet) return packet;
      if (this.failure) throw this.failure;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error("لم يرد الجهاز في الوقت المتوقع");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.wake = null;
    }
  }

  async request(command: number, data: Buffer = Buffer.alloc(0)): Promise<Packet> {
    if (command !== CMD.CONNECT) this.reply = (this.reply + 1) & 0xffff;
    this.queue = [];
    this.transport.send(encodePacket({ command, session: this.session, reply: this.reply, data }));
    return this.receive();
  }

  /** يعيد false إذا كان الجهاز محميًا بكلمة سر لم تُقبل. */
  async connect(commKey: number): Promise<boolean> {
    const hello = await this.request(CMD.CONNECT);
    this.session = hello.session;
    if (hello.command === CMD.ACK_OK) return true;
    if (hello.command !== CMD.ACK_UNAUTH) throw new Error("ليس جهازًا من عائلة ZKTeco");
    const auth = await this.request(CMD.AUTH, scrambleCommKey(commKey, this.session));
    return auth.command === CMD.ACK_OK;
  }

  async option(name: string): Promise<string | undefined> {
    const answer = await this.request(CMD.OPTIONS_RRQ, Buffer.from(`${name}\0`, "ascii"));
    if (answer.command !== CMD.ACK_OK) return undefined;
    const text = answer.data.toString("utf8").replace(/\0.*$/s, "");
    return text.slice(text.indexOf("=") + 1).trim() || undefined;
  }

  async time(): Promise<string | undefined> {
    const answer = await this.request(CMD.GET_TIME);
    if (answer.command !== CMD.ACK_OK || answer.data.length < 4) return undefined;
    const value = decodeTime(answer.data.readUInt32LE(0));
    return isRealTime(value) ? value : undefined;
  }

  async counts(): Promise<{ users: number; logs: number }> {
    const answer = await this.request(CMD.GET_FREE_SIZES);
    if (answer.command !== CMD.ACK_OK || answer.data.length < 36) return { users: 0, logs: 0 };
    return { users: answer.data.readUInt32LE(16), logs: answer.data.readUInt32LE(32) };
  }

  /** الرد على طلب بيانات: إما حزمة واحدة، أو إعلان بالحجم ثم حزم ثم تأكيد. */
  private async collect(first: Packet): Promise<Buffer> {
    if (first.command === CMD.DATA) return first.data;
    if (first.command !== CMD.PREPARE_DATA) throw new Error(`رد غير متوقع من الجهاز (${first.command})`);
    const size = first.data.readUInt32LE(0);
    const parts: Buffer[] = [];
    let received = 0;
    for (;;) {
      const packet = await this.receive();
      if (packet.command === CMD.ACK_OK) break;
      if (packet.command !== CMD.DATA) throw new Error(`رد غير متوقع من الجهاز (${packet.command})`);
      parts.push(packet.data);
      received += packet.data.length;
    }
    if (received !== size) throw new Error(`بيانات ناقصة: وصل ${received} من ${size} بايت`);
    return Buffer.concat(parts);
  }

  async readTable(table: number, argument: number, onProgress: (done: number, total: number) => void): Promise<Buffer> {
    const query = Buffer.alloc(11);
    query[0] = 1;
    query.writeUInt16LE(table, 1);
    query.writeUInt32LE(argument, 3);
    const answer = await this.request(CMD.DATA_WRRQ, query);

    if (answer.command === CMD.DATA) return answer.data;
    if (answer.command !== CMD.ACK_OK) {
      // أجهزة أقدم لا تعرف القراءة على دفعات
      const plain = await this.request(table, argument ? Buffer.from([argument]) : undefined);
      if (plain.command === CMD.ACK_OK || plain.command === CMD.ACK_ERROR) return Buffer.alloc(4);
      return this.collect(plain);
    }

    const total = answer.data.readUInt32LE(1);
    const parts: Buffer[] = [];
    for (let start = 0; start < total; ) {
      const size = Math.min(this.transport.maxChunk, total - start);
      const range = Buffer.alloc(8);
      range.writeUInt32LE(start, 0);
      range.writeUInt32LE(size, 4);
      const part = await this.collect(await this.request(CMD.DATA_RDY, range));
      if (part.length !== size) throw new Error(`بيانات ناقصة: وصل ${part.length} من ${size} بايت`);
      parts.push(part);
      start += size;
      onProgress(start, total);
    }
    await this.request(CMD.FREE_DATA);
    return total === 0 ? Buffer.alloc(4) : Buffer.concat(parts);
  }

  async close(): Promise<void> {
    try {
      if (!this.failure) await this.request(CMD.EXIT);
    } catch {
      // الجهاز أغلق الاتصال من جهته
    }
    this.transport.close();
  }
}

export function parseCommKey(password: string | undefined): number {
  const text = (password ?? "").trim();
  if (text === "") return 0;
  if (!/^\d{1,9}$/.test(text)) throw new DeviceError("كلمة سر الاتصال في أجهزة ZKTeco أرقام فقط (Comm Key)");
  return Number(text);
}

/** يجرب TCP أولًا، ثم UDP للأجهزة القديمة. */
export async function openZk(target: Pick<Target, "ip" | "port">, timeout?: number): Promise<ZkClient> {
  try {
    return await ZkClient.open(target.ip, target.port, "tcp", timeout);
  } catch {
    return ZkClient.open(target.ip, target.port, "udp", timeout);
  }
}

export const pullZk: Driver = async (target, onProgress) => {
  const client = await openZk(target);
  try {
    const key = parseCommKey(target.password);
    let accepted: boolean;
    try {
      accepted = await client.connect(key);
    } catch (error) {
      throw new DeviceError(`لا يوجد رد من ${target.ip}:${target.port}. تأكد أن الجهاز يعمل وعلى نفس الشبكة.`, { cause: error });
    }
    if (!accepted) {
      throw new DeviceError("الجهاز محمي بكلمة سر اتصال (Comm Key). اكتبها في إعدادات الجهاز ثم أعد المحاولة.");
    }
    const info = {
      serial: await client.option("~SerialNumber"),
      model: await client.option("~DeviceName"),
      clockDriftSeconds: undefined as number | undefined,
    };
    const clock = await client.time();
    if (clock) info.clockDriftSeconds = secondsBetween(clock, nowWallTime());

    const counts = await client.counts();
    onProgress(`في الجهاز ${counts.users} موظف و${counts.logs} سجل`);
    const users = decodeUsers(await client.readTable(CMD.USERTEMP_RRQ, 5, () => {}), counts.users);
    const raw = await client.readTable(CMD.ATTLOG_RRQ, 0, (done, total) =>
      onProgress(`قراءة السجلات ${Math.round((done / total) * 100)}%`),
    );
    const logs = decodeLogs(raw, counts.logs, users);
    if (counts.logs > 0 && logs.length === 0) throw new DeviceError("في الجهاز سجلات لكن تعذرت قراءتها.");
    return {
      info,
      users: users.map(({ pin, name }) => ({ pin, name })),
      logs: logs.filter((log) => isRealTime(log.at)),
    };
  } finally {
    await client.close();
  }
};

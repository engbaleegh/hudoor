/**
 * بروتوكول أجهزة Anviz (المنفذ 5010).
 * المرجع: https://github.com/MxLabs/Anviz (رخصة MIT)
 */
import net from "node:net";
import type { DeviceLog, DeviceUser } from "../../../shared/protocol";
import { DeviceError, type Driver, nowWallTime, secondsBetween, wallTime } from "./types";

const HEAD = 0xa5;
const CMD = {
  CONNECTION_PASSWORD: 0x04,
  SERIAL: 0x24,
  CLOCK: 0x38,
  RECORD_INFO: 0x3c,
  RECORDS: 0x40,
  DEVICE_TYPE: 0x48,
  STAFF: 0x72,
  PING: 0x7f,
} as const;

export const RECORD_LENGTH = 14;
export const STAFF_LENGTH = 40;
/** بداية حساب الوقت في الجهاز هي 2 يناير 2000 */
const EPOCH = Date.UTC(2000, 0, 2);

/** CRC-16/MCRF4XX */
export function crc16(data: Buffer): number {
  let crc = 0xffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
  }
  return crc;
}

export function encodeFrame(deviceId: number, command: number, data: Buffer, status?: number): Buffer {
  const hasStatus = status !== undefined;
  const head = Buffer.alloc(hasStatus ? 9 : 8);
  head[0] = HEAD;
  head.writeUInt32BE(deviceId, 1);
  head[5] = command;
  if (hasStatus) head[6] = status;
  head.writeUInt16BE(data.length, head.length - 2);
  const body = Buffer.concat([head, data]);
  const crc = Buffer.alloc(2);
  crc.writeUInt16LE(crc16(body));
  return Buffer.concat([body, crc]);
}

export interface Frame {
  deviceId: number;
  command: number;
  status: number;
  data: Buffer;
}

/** يقرأ أول حزمة كاملة، أو يعيد null إذا لم تكتمل بعد. */
export function decodeFrame(buffer: Buffer): { frame: Frame; length: number } | null {
  if (buffer.length < 9) return null;
  if (buffer[0] !== HEAD) throw new Error("رد غير مفهوم من الجهاز");
  const command = buffer[5];
  const hasStatus = command >= 0x80;
  const start = hasStatus ? 9 : 8;
  const size = buffer.readUInt16BE(start - 2);
  const length = start + size + 2;
  if (buffer.length < length) return null;
  if (buffer.readUInt16LE(start + size) !== crc16(buffer.subarray(0, start + size))) {
    throw new Error("وصلت بيانات تالفة من الجهاز");
  }
  return {
    length,
    frame: {
      deviceId: buffer.readUInt32BE(1),
      command,
      status: hasStatus ? buffer[6] : 0,
      data: buffer.subarray(start, start + size),
    },
  };
}

export function ascii(raw: Buffer): string {
  return raw.toString("latin1").replace(/\0.*$/s, "").trim();
}

export function decodeRecord(row: Buffer): DeviceLog {
  return {
    pin: String(row.readUIntBE(0, 5)),
    at: new Date(EPOCH + row.readUInt32BE(5) * 1000).toISOString().slice(0, 19),
    verify: row[9],
    state: row[10] & 0x0f,
  };
}

export function decodeStaff(row: Buffer): DeviceUser {
  const name = new TextDecoder("utf-16be").decode(row.subarray(12, 32)).replace(/\0.*$/s, "").trim();
  return { pin: String(row.readUIntBE(0, 5)), name };
}

export class AnvizClient {
  private deviceId = 0;
  private buffer = Buffer.alloc(0);
  private pending: { command: number; resolve: (frame: Frame) => void; reject: (error: Error) => void } | null = null;

  private constructor(private socket: net.Socket, private timeout: number) {
    socket.on("data", (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      try {
        for (let next = decodeFrame(this.buffer); next; next = decodeFrame(this.buffer)) {
          this.buffer = this.buffer.subarray(next.length);
          this.dispatch(next.frame);
        }
      } catch (error) {
        socket.destroy(error as Error);
      }
    });
    socket.on("error", (error) => this.pending?.reject(error));
    socket.on("close", () => this.pending?.reject(new Error("أغلق الجهاز الاتصال")));
  }

  static open(ip: string, port: number, timeout = 8000): Promise<AnvizClient> {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host: ip, port });
      const timer = setTimeout(() => socket.destroy(new Error("انتهت مهلة الاتصال")), timeout);
      socket.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      socket.once("connect", () => {
        clearTimeout(timer);
        resolve(new AnvizClient(socket, timeout));
      });
    });
  }

  private dispatch(frame: Frame) {
    if (frame.command === CMD.PING) {
      this.socket.write(encodeFrame(frame.deviceId, CMD.PING + 0x80, Buffer.alloc(0), 0));
    } else if (this.pending && frame.command === this.pending.command + 0x80) {
      this.pending.resolve(frame);
    }
  }

  async request(command: number, data: Buffer = Buffer.alloc(0)): Promise<Buffer> {
    const frame = await new Promise<Frame>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("لم يرد الجهاز في الوقت المتوقع")), this.timeout);
      const settle = <T,>(done: (value: T) => void) => (value: T) => {
        clearTimeout(timer);
        this.pending = null;
        done(value);
      };
      this.pending = { command, resolve: settle(resolve), reject: settle(reject) };
      this.socket.write(encodeFrame(this.deviceId, command, data));
    });
    if (frame.status !== 0) throw new Error(`رفض الجهاز الطلب (${frame.status})`);
    this.deviceId = frame.deviceId;
    return frame.data;
  }

  async login(username: string, password: string): Promise<void> {
    const credentials = Buffer.alloc(24);
    credentials.write(username, 0, 12, "ascii");
    credentials.write(password, 12, 12, "ascii");
    await this.request(CMD.CONNECTION_PASSWORD, credentials);
  }

  async model() {
    return ascii(await this.request(CMD.DEVICE_TYPE));
  }

  async serial() {
    return ascii(await this.request(CMD.SERIAL));
  }

  async clock(): Promise<string | undefined> {
    const raw = await this.request(CMD.CLOCK);
    return raw.length >= 6 ? wallTime(2000 + raw[0], raw[1], raw[2], raw[3], raw[4], raw[5]) : undefined;
  }

  async counts(): Promise<{ users: number; logs: number }> {
    const raw = await this.request(CMD.RECORD_INFO);
    return { users: raw.readUIntBE(0, 3), logs: raw.readUIntBE(12, 3) };
  }

  private async table<T>(
    command: number, total: number, perPage: number, size: number,
    decode: (row: Buffer) => T, onProgress: (done: number) => void,
  ): Promise<T[]> {
    const rows: T[] = [];
    for (let first = 1; rows.length < total; first = 0) {
      const page = await this.request(command, Buffer.from([first, Math.min(perPage, total - rows.length)]));
      const count = page[0] ?? 0;
      if (count === 0) break;
      for (let i = 0; i < count; i++) rows.push(decode(page.subarray(1 + i * size, 1 + (i + 1) * size)));
      onProgress(rows.length);
    }
    return rows;
  }

  users(total: number) {
    return this.table(CMD.STAFF, total, 8, STAFF_LENGTH, decodeStaff, () => {});
  }

  /** 1 = كل السجلات. لا نطلب «الجديد فقط» لأن ذلك يغيّر مؤشر الجهاز. */
  logs(total: number, onProgress: (done: number) => void) {
    return this.table(CMD.RECORDS, total, 25, RECORD_LENGTH, decodeRecord, onProgress);
  }

  close() {
    this.socket.destroy();
  }
}

export const pullAnviz: Driver = async (target, onProgress) => {
  let client: AnvizClient;
  try {
    client = await AnvizClient.open(target.ip, target.port);
  } catch (error) {
    throw new DeviceError(`لا يوجد رد من ${target.ip}:${target.port}. تأكد أن الجهاز يعمل وعلى نفس الشبكة.`, { cause: error });
  }
  try {
    if (target.password) {
      try {
        await client.login(target.username || "admin", target.password);
      } catch (error) {
        throw new DeviceError("رفض الجهاز اسم المستخدم أو كلمة السر.", { cause: error });
      }
    }
    const model = await client.model();
    const serial = await client.serial().catch(() => undefined);
    const clock = await client.clock().catch(() => undefined);
    const counts = await client.counts();
    onProgress(`في الجهاز ${counts.users} موظف و${counts.logs} سجل`);
    const users = await client.users(counts.users);
    const logs = await client.logs(counts.logs, (done) =>
      onProgress(`قراءة السجلات ${Math.round((done / counts.logs) * 100)}%`),
    );
    if (logs.length < counts.logs) throw new DeviceError("انقطعت قراءة السجلات قبل اكتمالها. أعد المحاولة.");
    return {
      info: { model, serial, clockDriftSeconds: clock ? secondsBetween(clock, nowWallTime()) : undefined },
      users,
      logs,
    };
  } finally {
    client.close();
  }
};

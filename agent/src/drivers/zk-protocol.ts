/**
 * بروتوكول أجهزة ZKTeco المستقلة (المنفذ 4370).
 * المرجع: https://github.com/adrobinoga/zk-protocol
 */
import { wallTime } from "./types";

export const CMD = {
  USERTEMP_RRQ: 9,
  OPTIONS_RRQ: 11,
  ATTLOG_RRQ: 13,
  GET_FREE_SIZES: 50,
  GET_TIME: 201,
  CONNECT: 1000,
  EXIT: 1001,
  AUTH: 1102,
  PREPARE_DATA: 1500,
  DATA: 1501,
  FREE_DATA: 1502,
  DATA_WRRQ: 1503,
  DATA_RDY: 1504,
  ACK_OK: 2000,
  ACK_ERROR: 2001,
  ACK_UNAUTH: 2005,
  REG_EVENT: 500,
} as const;

export const TCP_MAGIC = Buffer.from([0x50, 0x50, 0x82, 0x7d]);

export interface Packet {
  command: number;
  session: number;
  reply: number;
  data: Buffer;
}

export function checksum(payload: Buffer): number {
  let sum = 0;
  for (let i = 0; i < payload.length; i += 2) {
    sum += i + 1 < payload.length ? payload.readUInt16LE(i) : payload[i];
  }
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return ~sum & 0xffff;
}

export function encodePacket({ command, session, reply, data }: Packet): Buffer {
  const packet = Buffer.alloc(8 + data.length);
  packet.writeUInt16LE(command, 0);
  packet.writeUInt16LE(session, 4);
  packet.writeUInt16LE(reply, 6);
  data.copy(packet, 8);
  packet.writeUInt16LE(checksum(packet), 2);
  return packet;
}

export function decodePacket(packet: Buffer): Packet {
  return {
    command: packet.readUInt16LE(0),
    session: packet.readUInt16LE(4),
    reply: packet.readUInt16LE(6),
    data: packet.subarray(8),
  };
}

export function wrapTcp(packet: Buffer): Buffer {
  const header = Buffer.alloc(8);
  TCP_MAGIC.copy(header);
  header.writeUInt32LE(packet.length, 4);
  return Buffer.concat([header, packet]);
}

/** يخلط كلمة سر الاتصال (Comm Key) برقم الجلسة كما يتوقعه الجهاز. */
export function scrambleCommKey(key: number, session: number, ticks = 50): Buffer {
  let reversed = 0;
  for (let bit = 0; bit < 32; bit++) {
    if ((key >>> bit) & 1) reversed = (reversed | (1 << (31 - bit))) >>> 0;
  }
  const mixed = Buffer.alloc(4);
  mixed.writeUInt32LE((reversed + session) >>> 0);
  const [a, b, c, d] = [mixed[0] ^ 0x5a, mixed[1] ^ 0x4b, mixed[2] ^ 0x53, mixed[3] ^ 0x4f];
  return Buffer.from([c ^ ticks, d ^ ticks, ticks, b ^ ticks]);
}

export function decodeTime(value: number): string {
  let rest = value;
  const take = (base: number) => {
    const part = rest % base;
    rest = Math.floor(rest / base);
    return part;
  };
  const second = take(60);
  const minute = take(60);
  const hour = take(24);
  const day = take(31) + 1;
  const month = take(12) + 1;
  return wallTime(rest + 2000, month, day, hour, minute, second);
}

/** الأجهزة الحديثة تكتب الأسماء بـ UTF-8، والقديمة بترميز ويندوز العربي. */
export function decodeText(raw: Buffer): string {
  const end = raw.indexOf(0);
  const bytes = end < 0 ? raw : raw.subarray(0, end);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
  } catch {
    // قد يقطع الجهاز الاسم في منتصف حرف، فنتجاهل البايت الأخير الناقص
    for (let cut = 1; cut <= 3 && cut < bytes.length; cut++) {
      const tail = bytes.subarray(bytes.length - cut);
      if (tail[0] < 0xc0) continue;
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, -cut)).trim();
      } catch {
        break;
      }
    }
    return new TextDecoder("windows-1256").decode(bytes).trim();
  }
}

export interface ZkUser {
  uid: number;
  pin: string;
  name: string;
}

export function decodeUsers(data: Buffer, count: number): ZkUser[] {
  const body = data.subarray(4, 4 + data.readUInt32LE(0));
  const size = recordSize(body.length, count, [28, 72]);
  const users: ZkUser[] = [];
  for (let at = 0; at + size <= body.length; at += size) {
    const row = body.subarray(at, at + size);
    users.push(
      size === 28
        ? { uid: row.readUInt16LE(0), name: decodeText(row.subarray(8, 16)), pin: String(row.readUInt32LE(24)) }
        : { uid: row.readUInt16LE(0), name: decodeText(row.subarray(11, 35)), pin: decodeText(row.subarray(48, 72)) },
    );
  }
  return users.filter((user) => user.pin !== "" && user.pin !== "0");
}

export interface ZkLog {
  pin: string;
  at: string;
  verify: number;
  state: number;
}

export function decodeLogs(data: Buffer, count: number, users: ZkUser[]): ZkLog[] {
  const body = data.subarray(4, 4 + data.readUInt32LE(0));
  const size = recordSize(body.length, count, [8, 16, 40]);
  const pinByUid = new Map(users.map((user) => [user.uid, user.pin]));
  const logs: ZkLog[] = [];
  for (let at = 0; at + size <= body.length; at += size) {
    const row = body.subarray(at, at + size);
    if (size === 8) {
      const uid = row.readUInt16LE(0);
      logs.push({
        pin: pinByUid.get(uid) ?? String(uid),
        verify: row[2], at: decodeTime(row.readUInt32LE(3)), state: row[7],
      });
    } else if (size === 16) {
      logs.push({
        pin: String(row.readUInt32LE(0)),
        at: decodeTime(row.readUInt32LE(4)), verify: row[8], state: row[9],
      });
    } else {
      logs.push({
        pin: decodeText(row.subarray(2, 26)),
        verify: row[26], at: decodeTime(row.readUInt32LE(27)), state: row[31],
      });
    }
  }
  return logs.filter((log) => log.pin !== "");
}

/** يختلف طول السجل بين الموديلات، فنستنتجه من الحجم الكلي وعدد السجلات. */
export function recordSize(bytes: number, count: number, known: number[]): number {
  if (bytes === 0) return known[known.length - 1];
  if (count > 0 && known.includes(bytes / count)) return bytes / count;
  // قد يزيد العدد بصمة أثناء القراءة، فنأخذ الأقرب الذي يقسم الحجم
  const fits = known.filter((size) => bytes % size === 0);
  if (fits.length === 0) throw new Error(`حجم سجلات غير معروف: ${bytes} بايت لعدد ${count}`);
  const estimate = count > 0 ? bytes / count : known[known.length - 1];
  return fits.reduce((best, size) => (Math.abs(size - estimate) < Math.abs(best - estimate) ? size : best));
}

/** جهاز ZKTeco وهمي للاختبار، مبني على وصف البروتوكول المنشور. */
import dgram from "node:dgram";
import net from "node:net";
import { CMD, decodePacket, encodePacket, scrambleCommKey, wrapTcp } from "../src/drivers/zk-protocol";

export interface FakeZkOptions {
  users: { uid: number; pin: string; name: string }[];
  logs: { pin: string; at: string; verify: number; state: number }[];
  commKey?: number;
  recordSize?: 8 | 16 | 40;
  /** جهاز قديم لا يعرف القراءة على دفعات */
  legacy?: boolean;
  clock?: () => string;
}

export function encodeTime(at: string): number {
  const [y, mo, d, h, mi, s] = at.split(/[-T:]/).map(Number);
  return ((y - 2000) * 12 * 31 + (mo - 1) * 31 + d - 1) * 86400 + (h * 60 + mi) * 60 + s;
}

function usersTable({ users, recordSize }: FakeZkOptions): Buffer {
  const rows = users.map(({ uid, pin, name }) => {
    const small = recordSize === 8 || recordSize === 16;
    const row = Buffer.alloc(small ? 28 : 72);
    row.writeUInt16LE(uid, 0);
    if (small) {
      row.write(name, 8, 8, "utf8");
      row.writeUInt32LE(Number(pin), 24);
    } else {
      row.write(name, 11, 24, "utf8");
      row.write(pin, 48, 24, "ascii");
    }
    return row;
  });
  return withSize(Buffer.concat(rows));
}

function logsTable({ logs, users, recordSize = 40 }: FakeZkOptions): Buffer {
  const uidOf = new Map(users.map((user) => [user.pin, user.uid]));
  const rows = logs.map(({ pin, at, verify, state }) => {
    const row = Buffer.alloc(recordSize);
    if (recordSize === 40) {
      row.writeUInt16LE(uidOf.get(pin) ?? 0, 0);
      row.write(pin, 2, 24, "ascii");
      row[26] = verify;
      row.writeUInt32LE(encodeTime(at), 27);
      row[31] = state;
    } else if (recordSize === 16) {
      row.writeUInt32LE(Number(pin), 0);
      row.writeUInt32LE(encodeTime(at), 4);
      row[8] = verify;
      row[9] = state;
    } else {
      row.writeUInt16LE(uidOf.get(pin) ?? 0, 0);
      row[2] = verify;
      row.writeUInt32LE(encodeTime(at), 3);
      row[7] = state;
    }
    return row;
  });
  return withSize(Buffer.concat(rows));
}

function withSize(body: Buffer): Buffer {
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([size, body]);
}

const SESSION = 0x4a21;

/** يعيد دالة تستقبل حزمة وترسل الردود. */
function brain(options: FakeZkOptions, seen: number[], packetSize: number) {
  let table = Buffer.alloc(0);
  let authorized = !options.commKey;
  return (raw: Buffer, send: (packet: Buffer) => void) => {
    const { command, reply, data } = decodePacket(raw);
    seen.push(command);
    const answer = (code: number, body: Buffer = Buffer.alloc(0)) =>
      send(encodePacket({ command: code, session: SESSION, reply, data: body }));
    const stream = (body: Buffer) => {
      const head = Buffer.alloc(8);
      head.writeUInt32LE(body.length, 0);
      answer(CMD.PREPARE_DATA, head);
      for (let at = 0; at < body.length; at += packetSize) answer(CMD.DATA, body.subarray(at, at + packetSize));
      answer(CMD.ACK_OK);
    };

    if (command === CMD.CONNECT) return answer(authorized ? CMD.ACK_OK : CMD.ACK_UNAUTH);
    if (command === CMD.AUTH) {
      authorized = data.equals(scrambleCommKey(options.commKey ?? 0, SESSION));
      return answer(authorized ? CMD.ACK_OK : CMD.ACK_UNAUTH);
    }
    if (!authorized) return answer(CMD.ACK_UNAUTH);

    switch (command) {
      case CMD.OPTIONS_RRQ: {
        const name = data.toString("ascii").replace(/\0.*$/s, "");
        const values: Record<string, string> = { "~SerialNumber": "FAKE0001", "~DeviceName": "K40-FAKE" };
        return name in values ? answer(CMD.ACK_OK, Buffer.from(`${name}=${values[name]}\0`)) : answer(CMD.ACK_ERROR);
      }
      case CMD.GET_TIME: {
        const time = Buffer.alloc(4);
        time.writeUInt32LE(encodeTime(options.clock?.() ?? "2026-12-24T10:00:00"));
        return answer(CMD.ACK_OK, time);
      }
      case CMD.GET_FREE_SIZES: {
        const sizes = Buffer.alloc(92);
        sizes.writeUInt32LE(options.users.length, 16);
        sizes.writeUInt32LE(options.logs.length, 32);
        return answer(CMD.ACK_OK, sizes);
      }
      case CMD.DATA_WRRQ: {
        if (options.legacy) return answer(0xffff);
        const wanted = data.readUInt16LE(1);
        table = Buffer.from(wanted === CMD.ATTLOG_RRQ ? logsTable(options) : usersTable(options));
        if (table.length <= 1024) return answer(CMD.DATA, table);
        const size = Buffer.alloc(13);
        size.writeUInt32LE(table.length, 1);
        size.writeUInt32LE(table.length, 5);
        return answer(CMD.ACK_OK, size);
      }
      case CMD.DATA_RDY:
        return stream(table.subarray(data.readUInt32LE(0), data.readUInt32LE(0) + data.readUInt32LE(4)));
      case CMD.ATTLOG_RRQ:
        return stream(logsTable(options));
      case CMD.USERTEMP_RRQ:
        return stream(usersTable(options));
      default:
        return answer(CMD.ACK_OK);
    }
  };
}

export async function startFakeZk(options: FakeZkOptions, via: "tcp" | "udp" = "tcp", port = 0, host = "127.0.0.1") {
  /** كل الأوامر التي وصلت للجهاز، لنتأكد أن الأداة لا ترسل أي أمر كتابة */
  const seen: number[] = [];
  if (via === "udp") {
    const socket = dgram.createSocket("udp4");
    const respond = brain(options, seen, 1024);
    socket.on("message", (raw, from) => respond(raw, (packet) => socket.send(packet, from.port, from.address)));
    await new Promise<void>((resolve) => socket.bind(port, host, resolve));
    return { port: socket.address().port, seen, close: () => socket.close() };
  }
  const server = net.createServer((socket) => {
    const respond = brain(options, seen, 0xffff);
    let pending = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 8 && pending.length >= 8 + pending.readUInt32LE(4)) {
        const end = 8 + pending.readUInt32LE(4);
        respond(pending.subarray(8, end), (packet) => socket.write(wrapTcp(packet)));
        pending = pending.subarray(end);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  return { port: (server.address() as net.AddressInfo).port, seen, close: () => void server.close() };
}

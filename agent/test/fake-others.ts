import http from "node:http";
import net from "node:net";
import { decodeFrame, encodeFrame, RECORD_LENGTH, STAFF_LENGTH } from "../src/drivers/anviz";
import { digestHeader, parseChallenge } from "../src/drivers/hikvision";

interface Data {
  users: { pin: string; name: string }[];
  logs: { pin: string; at: string; state: number }[];
}

export async function startFakeAnviz({ users, logs }: Data) {
  const server = net.createServer((socket) => {
    let staffAt = 0;
    let logAt = 0;
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      const request = decodeFrame(chunk)!.frame;
      const reply = (data: Buffer) => socket.write(encodeFrame(7, request.command + 0x80, data, 0));
      const page = (rows: Buffer[]) => reply(Buffer.concat([Buffer.from([rows.length]), ...rows]));
      switch (request.command) {
        case 0x48: return reply(Buffer.from("W1 Pro\0\0"));
        case 0x24: return reply(Buffer.from("ANV123\0\0"));
        case 0x38: return reply(Buffer.from([26, 12, 24, 10, 0, 0]));
        case 0x3c: {
          const counts = Buffer.alloc(18);
          counts.writeUIntBE(users.length, 0, 3);
          counts.writeUIntBE(logs.length, 12, 3);
          return reply(counts);
        }
        case 0x72: {
          if (request.data[0] === 1) staffAt = 0;
          const rows = users.slice(staffAt, staffAt + request.data[1]);
          staffAt += rows.length;
          return page(rows.map(({ pin, name }) => {
            const row = Buffer.alloc(STAFF_LENGTH);
            row.writeUIntBE(Number(pin), 0, 5);
            Buffer.from(name, "utf16le").swap16().copy(row, 12, 0, 20);
            return row;
          }));
        }
        case 0x40: {
          if (request.data[0] === 1) logAt = 0;
          const rows = logs.slice(logAt, logAt + request.data[1]);
          logAt += rows.length;
          return page(rows.map(({ pin, at, state }) => {
            const row = Buffer.alloc(RECORD_LENGTH);
            row.writeUIntBE(Number(pin), 0, 5);
            row.writeUInt32BE((Date.parse(`${at}Z`) - Date.UTC(2000, 0, 2)) / 1000, 5);
            row[10] = state;
            return row;
          }));
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as net.AddressInfo).port, close: () => void server.close() };
}

export async function startFakeHikvision({ users, logs }: Data, password: string) {
  let failures = 0;
  const server = http.createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const given = parseChallenge(request.headers.authorization ?? "");
    const challenge = { realm: "DS-K1T804", nonce: "n1", qop: "auth" };
    const expected = parseChallenge(digestHeader(challenge, {
      username: "admin", password, method: request.method!, uri: request.url!, cnonce: given.cnonce ?? "", nc: given.nc ?? "",
    }));
    if (given.response !== expected.response) {
      if (given.response) failures++;
      response.writeHead(401, { "WWW-Authenticate": 'Digest realm="DS-K1T804", nonce="n1", qop="auth"' });
      return response.end();
    }
    const page = <T,>(rows: T[], condition: { searchResultPosition: number; maxResults: number }) => {
      const slice = rows.slice(condition.searchResultPosition, condition.searchResultPosition + condition.maxResults);
      const more = condition.searchResultPosition + slice.length < rows.length;
      return {
        slice,
        head: { responseStatusStrg: slice.length ? (more ? "MORE" : "OK") : "NO MATCH", numOfMatches: slice.length, totalMatches: rows.length },
      };
    };
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
    if (request.url === "/ISAPI/System/deviceInfo") {
      return response.end("<DeviceInfo><model>DS-K1T804</model><serialNumber>HIK9</serialNumber></DeviceInfo>");
    }
    if (request.url === "/ISAPI/System/time") {
      return response.end("<Time><localTime>2026-12-24T10:00:00+03:00</localTime></Time>");
    }
    if (request.url?.startsWith("/ISAPI/AccessControl/UserInfo/Search")) {
      const { slice, head } = page(users, body.UserInfoSearchCond);
      return response.end(JSON.stringify({ UserInfoSearch: { ...head, UserInfo: slice.map(({ pin, name }) => ({ employeeNo: pin, name })) } }));
    }
    const events = logs.flatMap(({ pin, at }) => [
      { major: 5, minor: 38, time: `${at}+03:00`, employeeNoString: pin },
      { major: 5, minor: 21, time: `${at}+03:00` },
      { major: 5, minor: 39, time: `${at}+03:00`, employeeNoString: pin },
    ]);
    const { slice, head } = page(events, body.AcsEventCond);
    response.end(JSON.stringify({ AcsEvent: { ...head, InfoList: slice } }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as net.AddressInfo).port, failures: () => failures, close: () => void server.close() };
}

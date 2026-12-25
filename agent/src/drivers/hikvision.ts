/** أجهزة Hikvision عبر واجهتها الرسمية ISAPI. */
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import https from "node:https";
import type { DeviceLog, DeviceUser } from "../../../shared/protocol";
import { DeviceError, type Driver, isRealTime, nowWallTime, pad, secondsBetween } from "./types";

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

export interface Endpoint {
  ip: string;
  port: number;
  timeout?: number;
}

export function isapiRequest(
  { ip, port, timeout = 15000 }: Endpoint,
  method: string, path: string, body?: string, authorization?: string,
): Promise<Reply> {
  const secure = port === 443;
  return new Promise((resolve, reject) => {
    const request = (secure ? https : http).request(
      {
        host: ip, port, path, method, timeout,
        // شهادة الجهاز موقعة من نفسه دائمًا، وهذا الاستثناء لا يشمل اتصالنا بالموقع
        ...(secure ? { rejectUnauthorized: false } : {}),
        headers: {
          ...(body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : {}),
          ...(authorization ? { Authorization: authorization } : {}),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    request.on("timeout", () => request.destroy(new Error("لم يرد الجهاز في الوقت المتوقع")));
    request.on("error", reject);
    request.end(body);
  });
}

export function parseChallenge(header: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [, key, quoted, plain] of header.matchAll(/(\w+)=(?:"([^"]*)"|([^\s,]+))/g)) {
    fields[key.toLowerCase()] = quoted ?? plain;
  }
  return fields;
}

export function digestHeader(
  challenge: Record<string, string>,
  { username, password, method, uri, cnonce, nc }: Record<"username" | "password" | "method" | "uri" | "cnonce" | "nc", string>,
): string {
  const algorithm = (challenge.algorithm ?? "MD5").toUpperCase();
  const hash = (text: string) =>
    createHash(algorithm.startsWith("SHA-256") ? "sha256" : "md5").update(text).digest("hex");
  let ha1 = hash(`${username}:${challenge.realm}:${password}`);
  if (algorithm.endsWith("-SESS")) ha1 = hash(`${ha1}:${challenge.nonce}:${cnonce}`);
  const ha2 = hash(`${method}:${uri}`);
  const qop = challenge.qop?.split(",").some((value) => value.trim() === "auth");
  const response = hash(qop ? `${ha1}:${challenge.nonce}:${nc}:${cnonce}:auth:${ha2}` : `${ha1}:${challenge.nonce}:${ha2}`);
  return [
    `Digest username="${username}"`, `realm="${challenge.realm}"`, `nonce="${challenge.nonce}"`, `uri="${uri}"`,
    `response="${response}"`,
    ...(challenge.algorithm ? [`algorithm=${challenge.algorithm}`] : []),
    ...(challenge.opaque ? [`opaque="${challenge.opaque}"`] : []),
    ...(qop ? [`qop=auth`, `nc=${nc}`, `cnonce="${cnonce}"`] : []),
  ].join(", ");
}

function tag(xml: string, name: string): string | undefined {
  return xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1].trim() || undefined;
}

class IsapiClient {
  private challenge: Record<string, string> | null = null;
  private uses = 0;

  constructor(private endpoint: Endpoint, private username: string, private password: string) {}

  async call(method: string, path: string, body?: unknown): Promise<string> {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    // محاولتان فقط: كل كلمة سر خاطئة تقرّب الجهاز من قفل الحساب
    for (let attempt = 0; attempt < 2; attempt++) {
      const authorization = this.challenge
        ? digestHeader(this.challenge, {
            username: this.username, password: this.password, method, uri: path,
            cnonce: randomBytes(8).toString("hex"), nc: (++this.uses).toString(16).padStart(8, "0"),
          })
        : undefined;
      const reply = await isapiRequest(this.endpoint, method, path, payload, authorization);
      if (reply.status === 200) return reply.body;
      if (reply.status !== 401) throw new DeviceError(`رد الجهاز بالخطأ ${reply.status} على ${path.split("?")[0]}`);
      if (tag(reply.body, "lockStatus") === "locked") {
        const minutes = Math.ceil(Number(tag(reply.body, "unlockTime") ?? 0) / 60);
        throw new DeviceError(`حساب الجهاز مقفل بسبب محاولات خاطئة. انتظر ${minutes || 30} دقيقة ثم أعد المحاولة.`);
      }
      const header = reply.headers["www-authenticate"] ?? "";
      const fresh = parseChallenge(header);
      if (!/digest/i.test(header) || (this.challenge && fresh.stale?.toLowerCase() !== "true")) break;
      this.challenge = fresh;
      this.uses = 0;
    }
    throw new DeviceError("رفض الجهاز اسم المستخدم أو كلمة السر.");
  }

  async json<T>(path: string, body: unknown): Promise<T> {
    return JSON.parse(await this.call("POST", `${path}?format=json`, body)) as T;
  }
}

/** رموز «تم التحقق بنجاح» ضمن الأحداث من النوع 5: بصمة أو وجه أو بطاقة أو رقم سري. */
const PASSED = new Set([1, 2, 38, 40, 43, 46, 54, 57, 60, 63, 66, 69, 72, 75, 77, 101]);

const ATTENDANCE_STATE: Record<string, number> = {
  checkIn: 0, checkOut: 1, breakOut: 2, breakIn: 3, overtimeIn: 4, overtimeOut: 5,
};

export interface AcsEvent {
  minor: number;
  time: string;
  employeeNoString?: string;
  employeeNo?: number;
  attendanceStatus?: string;
}

export function toLog(event: AcsEvent): DeviceLog | null {
  const pin = event.employeeNoString || (event.employeeNo ? String(event.employeeNo) : "");
  const at = event.time.slice(0, 19);
  if (!pin || !PASSED.has(event.minor) || !isRealTime(at)) return null;
  return { pin, at, verify: event.minor, state: ATTENDANCE_STATE[event.attendanceStatus ?? ""] ?? null };
}

interface Page {
  responseStatusStrg: string;
  numOfMatches: number;
  totalMatches: number;
}

function computerOffset(): string {
  const minutes = -new Date().getTimezoneOffset();
  const size = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
}

export const pullHikvision: Driver = async (target, onProgress) => {
  if (!target.password) throw new DeviceError("أجهزة Hikvision تحتاج كلمة سر مدير الجهاز (admin).");
  const client = new IsapiClient(target, target.username || "admin", target.password);
  let about: string;
  try {
    about = await client.call("GET", "/ISAPI/System/deviceInfo");
  } catch (error) {
    if (error instanceof DeviceError) throw error;
    throw new DeviceError(`لا يوجد رد من ${target.ip}:${target.port}. تأكد أن الجهاز يعمل وعلى نفس الشبكة.`, { cause: error });
  }
  const clock = tag(await client.call("GET", "/ISAPI/System/time"), "localTime");
  const offset = clock?.match(/[+-]\d{2}:\d{2}$/)?.[0] ?? computerOffset();

  const users: DeviceUser[] = [];
  for (let more = true; more; ) {
    const { UserInfoSearch: page } = await client.json<{
      UserInfoSearch: Page & { UserInfo?: { employeeNo: string; name?: string }[] };
    }>("/ISAPI/AccessControl/UserInfo/Search", {
      UserInfoSearchCond: { searchID: "hudoor-users", searchResultPosition: users.length, maxResults: 30 },
    });
    const rows = page.UserInfo ?? [];
    users.push(...rows.map((row) => ({ pin: String(row.employeeNo), name: row.name?.trim() ?? "" })));
    more = page.responseStatusStrg === "MORE" && rows.length > 0;
  }
  onProgress(`في الجهاز ${users.length} موظف`);

  const logs: DeviceLog[] = [];
  let position = 0;
  const start = "2000-01-01T00:00:00";
  const end = `${new Date().getFullYear() + 1}-12-31T23:59:59`;
  for (let more = true; more; ) {
    const { AcsEvent: page } = await client.json<{ AcsEvent: Page & { InfoList?: AcsEvent[] } }>(
      "/ISAPI/AccessControl/AcsEvent",
      {
        AcsEventCond: {
          searchID: "hudoor-events", searchResultPosition: position, maxResults: 30,
          major: 5, minor: 0, startTime: `${start}${offset}`, endTime: `${end}${offset}`,
        },
      },
    );
    const rows = page.InfoList ?? [];
    position += rows.length;
    for (const row of rows) {
      const log = toLog(row);
      if (log) logs.push(log);
    }
    if (page.totalMatches) onProgress(`قراءة السجلات ${Math.round((position / page.totalMatches) * 100)}%`);
    more = page.responseStatusStrg === "MORE" && rows.length > 0;
  }

  return {
    info: {
      model: tag(about, "model"),
      serial: tag(about, "serialNumber"),
      clockDriftSeconds: clock ? secondsBetween(clock.slice(0, 19), nowWallTime()) : undefined,
    },
    users,
    logs,
  };
};

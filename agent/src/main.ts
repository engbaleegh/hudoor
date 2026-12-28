import { execFile } from "node:child_process";
import http from "node:http";
import { z } from "zod";
import { WEEKDAYS } from "../../shared/attendance/dates";
import { LEAVE_LABEL } from "../../shared/attendance/labels";
import { type FoundDevice, PULLABLE, VENDOR_LABEL, targetSchema } from "../../shared/protocol";
import { REPORT_CSS } from "../../shared/reports/html";
import { autostartState, setAutostart } from "./autostart";
import { UnpairedError, pair, poll, runJob } from "./cloud";
import { defaultServer, loadConfig, normalizeServer, saveConfig } from "./config";
import { isPrivate, probeAddress, scan } from "./discover";
import { pull } from "./drivers";
import { DeviceError } from "./drivers/types";
import pageSource from "./page.html";
import { menu, reportFile, reportHtml } from "./reports";
import { addPull, overview, saveSettings } from "./store";
import { LOCAL_PORT, VERSION } from "./version";

const port = Number(process.env.HUDOOR_PORT ?? LOCAL_PORT);
const home = `http://127.0.0.1:${port}`;

let config = loadConfig();
let scanProgress: { done: number; total: number } | null = null;
let message = "";
let cloudMessage = "";
let cloudFailed = false;
let lastSync: number | null = null;

/** عملية واحدة على الأجهزة في كل مرة: كثير من الأجهزة لا يقبل اتصالين معًا. */
let deviceQueue: Promise<unknown> = Promise.resolve();
function exclusively<T>(work: () => Promise<T>): Promise<T> {
  const turn = deviceQueue.then(work, work);
  deviceQueue = turn.catch(() => {});
  return turn;
}

let syncing: Promise<void> | null = null;
let timer: NodeJS.Timeout | undefined;

function sync(): Promise<void> {
  syncing ??= syncOnce().finally(() => {
    syncing = null;
  });
  return syncing;
}

async function syncOnce(): Promise<void> {
  clearTimeout(timer);
  let waitMinutes = 15;
  try {
    // قد يضغط المستخدم «سحب» أثناء تنفيذ طلب سابق، فنكرر حتى تنتهي الطلبات
    while (config) {
      const answer = await poll(config);
      waitMinutes = answer.pollMinutes;
      lastSync = Date.now();
      cloudFailed = false;
      if (answer.jobs.length === 0) break;
      const current = config;
      for (const job of answer.jobs) {
        try {
          await exclusively(() => runJob(current, job, (text) => (cloudMessage = text)));
          cloudMessage = "اكتمل تنفيذ طلبات الموقع.";
        } catch (error) {
          if (error instanceof UnpairedError) throw error;
          cloudFailed = true;
          cloudMessage = (error as Error).message;
        }
      }
    }
  } catch (error) {
    cloudFailed = true;
    if (error instanceof UnpairedError) {
      saveConfig((config = null));
      cloudMessage = error.message;
    } else {
      waitMinutes = 5;
      cloudMessage = `تعذر الاتصال بالموقع: ${(error as Error).message}`;
    }
  }
  if (config) timer = setTimeout(sync, msUntilNext(waitMinutes));
}

/**
 * نوائم مواعيد كل الأدوات على الساعة نفسها (00، 15، 30…)
 * حتى تنام قاعدة البيانات بين المواعيد بدل أن تبقى تعمل طوال اليوم.
 */
function msUntilNext(minutes: number): number {
  const step = minutes * 60_000;
  return step - (Date.now() % step) + Math.random() * 20_000;
}

const PAGE = pageSource
  .replace("__REPORT_CSS__", () => REPORT_CSS)
  .replace("__DATA__", () => JSON.stringify({ LABEL: VENDOR_LABEL, PULLABLE, MENU: menu, LEAVE: LEAVE_LABEL, WEEKDAYS }));

type Handler = (body: unknown) => Promise<unknown>;

const actions: Record<string, Handler> = {
  "/api/scan": (body) =>
    exclusively(async () => {
      const { ip } = z.object({ ip: z.string().optional() }).parse(body);
      if (ip !== undefined) {
        if (!z.ipv4().safeParse(ip).success || !isPrivate(ip)) throw new DeviceError("اكتب عنوانًا من شبكتك، مثل 192.168.1.201");
        return { devices: await probeAddress(ip) };
      }
      let devices: FoundDevice[];
      try {
        devices = await scan((done, total) => (scanProgress = { done, total }));
      } finally {
        scanProgress = null;
      }
      return { devices };
    }),
  "/api/pull": (body) =>
    exclusively(async () => {
      const target = targetSchema.parse(body);
      message = "";
      const result = await pull(target, (text) => (message = text));
      addPull(result);
      return { userCount: result.users.length, logCount: result.logs.length };
    }).finally(() => (message = "")),
  "/api/pair": async (body) => {
    const { server, code } = z.object({ server: z.string().min(1), code: z.string().min(1) }).parse(body);
    config = await pair(normalizeServer(server), code);
    saveConfig(config);
    cloudMessage = "تم الربط.";
    cloudFailed = false;
    void sync();
    return {};
  },
  "/api/unpair": async () => {
    clearTimeout(timer);
    saveConfig((config = null));
    cloudMessage = "";
    return {};
  },
  "/api/sync": async () => {
    await sync();
    return {};
  },
  "/api/settings": async (body) => {
    saveSettings(body);
    return {};
  },
  "/api/autostart": async (body) => {
    setAutostart(z.object({ enabled: z.boolean() }).parse(body).enabled);
    return {};
  },
};

/** رسائلنا العربية تُعرض كما هي، ورسائل zod الإنجليزية لا تفيد المستخدم. */
const readable = (error: z.ZodError) => error.issues.map((issue) => issue.message).find((text) => /[\u0600-\u06ff]/.test(text)) ?? "بيانات غير صحيحة";

async function readBody(request: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > 4 * 1024 * 1024) throw new Error("طلب كبير");
    chunks.push(chunk as Buffer);
  }
  return size ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

const server = http.createServer(async (request, response) => {
  const send = (status: number, body: unknown) => {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify(body));
  };
  // يمنع موقعًا خبيثًا من الوصول إلى الأداة باسم نطاق يشير إلى هذا الكمبيوتر
  if (request.headers.host !== `127.0.0.1:${port}` && request.headers.host !== `localhost:${port}`) return send(403, {});
  const url = new URL(request.url ?? "/", home);
  const origin = request.headers.origin;

  // زر «سحب» في الموقع ينبّه الأداة لتبدأ فورًا، ولا يستطيع أن يطلب منها غير ذلك
  if (url.pathname === "/poke") {
    if (!config || origin !== config.server) return send(403, {});
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Private-Network", "true");
    if (request.method === "POST") void sync();
    return send(200, {});
  }

  if (request.method === "GET") {
    if (url.pathname === "/") {
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
      });
      return response.end(PAGE);
    }
    if (url.pathname === "/api/state") {
      return send(200, {
        app: "hudoor", version: VERSION, companyName: config?.companyName ?? null, defaultServer: defaultServer(),
        scan: scanProgress, message, cloudMessage, cloudFailed, lastSync, autostart: autostartState(),
      });
    }
    try {
      if (url.pathname === "/api/data") return send(200, overview());
      if (url.pathname === "/api/report") return send(200, reportHtml(url.searchParams));
      if (url.pathname === "/report/file") {
        const file = await reportFile(url.searchParams);
        response.writeHead(200, {
          "Content-Type": file.type, "Cache-Control": "no-store", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        });
        return response.end(file.body);
      }
    } catch (error) {
      return send(400, { error: (error as Error).message });
    }
    return send(404, { error: "غير موجود" });
  }

  const action = actions[url.pathname];
  if (request.method !== "POST" || !action) return send(404, { error: "غير موجود" });
  if (origin !== home && origin !== `http://localhost:${port}`) return send(403, { error: "طلب من صفحة أخرى" });
  try {
    send(200, await action(await readBody(request)));
  } catch (error) {
    const text = error instanceof z.ZodError ? readable(error) : (error as Error).message;
    send(400, { error: text });
  }
});

function openBrowser() {
  if (process.argv.includes("--background") || process.platform !== "win32") return;
  execFile("rundll32", ["url.dll,FileProtocolHandler", home]);
}

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code !== "EADDRINUSE") throw error;
  // الأداة تعمل من قبل، فنفتح صفحتها فقط
  openBrowser();
  setTimeout(() => process.exit(0), 1500);
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Hudoor agent ${VERSION}: ${home}`);
  openBrowser();
  if (config) void sync();
});

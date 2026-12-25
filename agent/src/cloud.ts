import os from "node:os";
import {
  BATCH_SIZE, type Job, type JobReport, pairResponseSchema, pollResponseSchema,
} from "../../shared/protocol";
import type { Config } from "./config";
import { scan } from "./discover";
import { logsSince, pull } from "./drivers";
import { DeviceError } from "./drivers/types";
import { VERSION } from "./version";

/** الموقع ألغى ربط هذا الكمبيوتر. */
export class UnpairedError extends Error {}

async function post(url: string, body: unknown, token?: string): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const answer = (await response.json().catch(() => null)) as { error?: string } | null;
  if (response.status === 401 && token) throw new UnpairedError(answer?.error ?? "أُلغي ربط هذا الكمبيوتر من الموقع");
  if (!response.ok) throw new Error(answer?.error ?? `رد الموقع بالخطأ ${response.status}`);
  return answer;
}

async function withRetry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt === 3 || error instanceof UnpairedError) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
}

export async function pair(server: string, code: string): Promise<Config> {
  const answer = await post(`${server}/api/agent/pair`, {
    code: code.replace(/\s|-/g, "").toUpperCase(), hostname: os.hostname().slice(0, 100), version: VERSION,
  });
  return { server, ...pairResponseSchema.parse(answer) };
}

function chunks<T>(rows: T[]): T[][] {
  const parts: T[][] = [];
  for (let at = 0; at < rows.length; at += BATCH_SIZE) parts.push(rows.slice(at, at + BATCH_SIZE));
  return parts;
}

export async function runJob(config: Config, job: Job, say: (message: string) => void): Promise<void> {
  const report = (body: JobReport) =>
    withRetry(() => post(`${config.server}/api/agent/jobs/${job.id}`, body, config.token));

  if (job.type === "SCAN") {
    say("البحث عن أجهزة البصمة في الشبكة");
    await report({ kind: "scan", devices: await scan() });
    return;
  }

  let result;
  try {
    say(`الاتصال بـ ${job.target.ip}`);
    result = await pull(job.target, say);
  } catch (error) {
    const message = error instanceof DeviceError ? error.message : `تعذر السحب من الجهاز: ${(error as Error).message}`;
    await report({ kind: "failed", error: message.slice(0, 500) });
    throw error;
  }
  const logs = logsSince(result.logs, job.since);
  say(`إرسال ${logs.length} سجل إلى الموقع`);
  for (const users of chunks(result.users)) await report({ kind: "users", users });
  for (const part of chunks(logs)) await report({ kind: "logs", logs: part });
  await report({ kind: "done", info: result.info, userCount: result.users.length, logCount: logs.length });
}

export async function poll(config: Config) {
  return pollResponseSchema.parse(await post(`${config.server}/api/agent/poll`, { version: VERSION }, config.token));
}

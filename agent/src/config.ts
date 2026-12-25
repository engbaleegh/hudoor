import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

const configSchema = z.object({
  server: z.string(),
  token: z.string(),
  companyName: z.string(),
});
export type Config = z.infer<typeof configSchema>;

export function dataDir(): string {
  if (process.env.HUDOOR_DATA_DIR) return process.env.HUDOOR_DATA_DIR;
  return process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "Hudoor")
    : path.join(os.homedir(), ".hudoor");
}

const file = () => path.join(dataDir(), "config.json");

export function loadConfig(): Config | null {
  try {
    return configSchema.parse(JSON.parse(fs.readFileSync(file(), "utf8")));
  } catch {
    return null;
  }
}

export function saveConfig(config: Config | null): void {
  if (!config) {
    fs.rmSync(file(), { force: true });
    return;
  }
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(config, null, 2), { mode: 0o600 });
}

/** عنوان الموقع الذي نزّل منه العميل الأداة، يُكتب في الملف عند بنائها. */
export function defaultServer(): string {
  try {
    const built = JSON.parse(fs.readFileSync(path.join(path.dirname(process.argv[1]), "server.json"), "utf8"));
    return typeof built.server === "string" ? built.server : "";
  } catch {
    return "";
  }
}

/** لا نرسل بيانات الموظفين إلا عبر HTTPS، ما عدا التجربة على الجهاز نفسه. */
export function normalizeServer(input: string): string {
  const url = new URL(/^https?:\/\//.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !local) throw new Error("عنوان الموقع يجب أن يبدأ بـ https://");
  return url.origin;
}

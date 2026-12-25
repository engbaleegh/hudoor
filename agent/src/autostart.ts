import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./config";

/** ملف في مجلد بدء التشغيل الخاص بالمستخدم؛ لا يحتاج صلاحية مدير. */
function startupFile(): string | null {
  return process.platform === "win32" && process.env.APPDATA
    ? path.join(process.env.APPDATA, "Microsoft/Windows/Start Menu/Programs/Startup/Hudoor.vbs")
    : null;
}

export function autostartState(): "on" | "off" | "unsupported" {
  const file = startupFile();
  if (!file) return "unsupported";
  return fs.existsSync(file) ? "on" : "off";
}

export function setAutostart(enabled: boolean): void {
  const file = startupFile();
  if (!file) throw new Error("التشغيل التلقائي متاح على ويندوز فقط");
  if (!enabled) {
    fs.rmSync(file, { force: true });
    return;
  }
  // ننسخ الأداة إلى مكان ثابت، فقد يحذف المستخدم مجلد التنزيل
  const home = path.join(dataDir(), "app");
  const current = path.dirname(process.argv[1]);
  if (path.resolve(home) !== path.resolve(current)) {
    fs.mkdirSync(home, { recursive: true });
    fs.copyFileSync(process.execPath, path.join(home, "node.exe"));
    fs.copyFileSync(process.argv[1], path.join(home, "agent.cjs"));
    const server = path.join(current, "server.json");
    if (fs.existsSync(server)) fs.copyFileSync(server, path.join(home, "server.json"));
  }
  const quote = (text: string) => `""${text}""`;
  const command = `${quote(path.join(home, "node.exe"))} ${quote(path.join(home, "agent.cjs"))} --background`;
  // UTF-16 حتى يعمل المسار إذا كان اسم المستخدم بالعربية
  fs.writeFileSync(file, `\ufeffCreateObject("WScript.Shell").Run "${command}", 0, False\r\n`, "utf16le");
}

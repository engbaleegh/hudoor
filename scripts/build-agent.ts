/**
 * يجهز ملف الأداة الذي ينزّله العميل: public/download/hudoor-windows.zip
 *
 * نرفق node.exe الرسمي الموقّع كما هو بدل دمجه في ملف exe جديد،
 * لأن الدمج يفسد التوقيع الرقمي فيحذّر ويندوز من الأداة.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { strToU8, zipSync } from "fflate";

const NODE_VERSION = "v22.24.0";
const root = path.resolve(import.meta.dirname, "..");
const cache = path.join(root, ".cache");
const output = path.join(root, "public/download");

async function windowsNode(): Promise<Uint8Array> {
  const file = path.join(cache, `node-${NODE_VERSION}.exe`);
  const base = `https://nodejs.org/dist/${NODE_VERSION}`;
  const sums = JSON.parse(fs.readFileSync(path.join(root, "scripts/node-sha256.json"), "utf8")) as Record<string, string>;
  if (!fs.existsSync(file)) {
    const response = await fetch(`${base}/win-x64/node.exe`);
    if (!response.ok) throw new Error(`nodejs.org: ${response.status}`);
    fs.mkdirSync(cache, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  const bytes = fs.readFileSync(file);
  if (createHash("sha256").update(bytes).digest("hex") !== sums[NODE_VERSION]) {
    fs.rmSync(file);
    throw new Error("node.exe لا يطابق البصمة الرسمية");
  }
  return bytes;
}

const bundle = await build({
  entryPoints: [path.join(root, "agent/src/main.ts")],
  bundle: true, platform: "node", target: "node22", format: "cjs", write: false, minify: true, charset: "utf8", loader: { ".html": "text" },
});

if (process.argv.includes("--dev")) {
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(path.join(cache, "agent.cjs"), bundle.outputFiles[0].contents);
  process.exit(0);
}

const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const server = process.env.APP_URL ?? (domain ? `https://${domain}` : "");
const readme = [
  "أداة سحب البصمات",
  "",
  "1. فك ضغط الملف في أي مجلد.",
  "2. افتح Hudoor.cmd. ستظهر صفحة الأداة في المتصفح.",
  "3. اضغط «بحث في الشبكة»، واختر جهاز البصمة، ثم «سحب البيانات».",
  "4. ستظهر التقارير. تأكد من أوقات الدوام في صفحة «الدوام».",
  "",
  "للتحديث من نسخة سابقة: أغلق نافذة Hudoor السوداء أولًا، ثم افتح النسخة الجديدة.",
  "",
  "يجب أن يكون الكمبيوتر على نفس شبكة جهاز البصمة.",
  "إذا سألك جدار حماية ويندوز فاختر السماح على الشبكات الخاصة.",
].join("\r\n");

fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(
  path.join(output, "hudoor-windows.zip"),
  zipSync(
    {
      Hudoor: {
        "Hudoor.cmd": strToU8('@echo off\r\ncd /d "%~dp0"\r\nstart "Hudoor" /min node.exe agent.cjs\r\n'),
        "agent.cjs": bundle.outputFiles[0].contents,
        "node.exe": await windowsNode(),
        "server.json": strToU8(JSON.stringify({ server })),
        "README.txt": strToU8(`\ufeff${readme}\r\n`),
      },
    },
    { level: 6 },
  ),
);
console.log(`agent: ${(fs.statSync(path.join(output, "hudoor-windows.zip")).size / 2 ** 20).toFixed(1)} MB, server=${server || "(none)"}`);

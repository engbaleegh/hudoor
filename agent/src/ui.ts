import { PULLABLE, VENDOR_LABEL } from "../../shared/protocol";

export const PAGE = /* html */ `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>أداة سحب البصمات</title>
<style>
  :root { --ink:#16302b; --quiet:#5b6f6a; --line:#d9e2df; --brand:#0f766e; --soft:#ecf5f3; --bad:#b42318; --page:#f6f8f7; }
  * { box-sizing:border-box }
  body { margin:0; font:15px/1.7 "Segoe UI",Tahoma,sans-serif; color:var(--ink); background:var(--page) }
  main { max-width:880px; margin:0 auto; padding:28px 20px 60px }
  header { display:flex; justify-content:space-between; align-items:baseline; gap:16px; margin-bottom:20px }
  h1 { font-size:22px; margin:0 } h2 { font-size:17px; margin:0 0 4px }
  p { margin:0 0 12px; color:var(--quiet) }
  section { background:#fff; border:1px solid var(--line); border-radius:10px; padding:20px; margin-bottom:16px }
  button { font:inherit; font-weight:600; border:1px solid var(--brand); background:var(--brand); color:#fff; border-radius:7px; padding:7px 16px; cursor:pointer }
  button.plain { background:#fff; color:var(--brand) } button:disabled { opacity:.5; cursor:default }
  input[type=text],input[type=password] { font:inherit; border:1px solid #b8c6c2; border-radius:7px; padding:7px 10px; min-width:0; width:100% }
  button:focus-visible,input:focus-visible { outline:3px solid #7cc4bb; outline-offset:1px }
  .row { display:flex; gap:10px; align-items:end; flex-wrap:wrap } .row label { flex:1 1 180px; font-size:13px; color:var(--quiet) }
  .scroll { overflow-x:auto } table { width:100%; border-collapse:collapse } th,td { text-align:right; padding:8px 10px; border-bottom:1px solid var(--line); white-space:nowrap }
  th { font-size:13px; color:var(--quiet); font-weight:600; background:var(--page) }
  .num { font-variant-numeric:tabular-nums; direction:ltr; unicode-bidi:isolate }
  .note { background:var(--soft); border-radius:7px; padding:9px 13px; margin-top:12px; color:var(--ink) } .bad { background:#fef1f0; color:var(--bad) }
  .stats { display:flex; gap:28px; margin:10px 0 } .stats b { font-size:22px; display:block }
  [hidden] { display:none !important }
</style>
</head>
<body><main>
<header><h1>أداة سحب البصمات</h1><span id="link"></span></header>

<section>
  <h2>أجهزة البصمة في شبكتك</h2>
  <p>تبحث الأداة في شبكة هذا الكمبيوتر، وتقرأ من الأجهزة فقط دون أي تغيير فيها.</p>
  <div class="row">
    <button id="scan">بحث في الشبكة</button>
    <label>أو اكتب عنوان الجهاز<input type="text" id="ip" class="num" placeholder="192.168.1.201"></label>
    <button id="probe" class="plain">فحص العنوان</button>
  </div>
  <div id="scan-note" class="note" role="status" hidden></div>
  <div class="scroll"><table id="devices" hidden><thead><tr><th>الشركة</th><th>العنوان</th><th>المنفذ</th><th>الموديل</th><th>الرقم التسلسلي</th><th></th></tr></thead><tbody></tbody></table></div>
</section>

<section id="pull-box" hidden>
  <h2 id="pull-title"></h2>
  <p id="pull-hint"></p>
  <div class="row">
    <label id="user-field">اسم المستخدم<input type="text" id="user" class="num" value="admin" autocomplete="off"></label>
    <label>كلمة سر الجهاز (إن وُجدت)<input type="password" id="password" autocomplete="off"></label>
    <button id="pull">سحب البيانات</button>
  </div>
  <div id="pull-note" class="note" role="status" hidden></div>
  <div id="result" hidden>
    <div class="stats"><span><b id="n-users" class="num"></b>موظف</span><span><b id="n-logs" class="num"></b>سجل حضور</span><span><b id="last" class="num"></b>آخر بصمة</span></div>
    <div class="row"><button class="plain" id="save-logs">حفظ السجلات (CSV)</button><button class="plain" id="save-users">حفظ الموظفين (CSV)</button></div>
    <div class="scroll"><table style="margin-top:12px"><thead><tr><th>رقم الموظف</th><th>الاسم</th><th>التاريخ</th><th>الوقت</th></tr></thead><tbody id="logs"></tbody></table></div>
    <p style="margin-top:8px">أحدث 50 سجلًا.</p>
  </div>
</section>

<section>
  <h2>الربط بالموقع</h2>
  <div id="unpaired">
    <p>اكتب الرمز الذي يظهر لك في الموقع، في صفحة «الأجهزة».</p>
    <div class="row">
      <label>عنوان الموقع<input type="text" id="server" class="num"></label>
      <label>رمز الربط<input type="text" id="code" class="num" autocomplete="off"></label>
      <button id="pair">ربط</button>
    </div>
  </div>
  <div id="paired" hidden>
    <p id="paired-text"></p>
    <div class="row"><button id="sync">تنفيذ طلبات الموقع الآن</button><button class="plain" id="unpair">إلغاء الربط</button></div>
  </div>
  <div id="cloud-note" class="note" role="status" hidden></div>
  <label id="auto-field" style="display:block;margin-top:14px"><input type="checkbox" id="auto"> تشغيل الأداة تلقائيًا مع بدء ويندوز</label>
</section>
</main>
<script>
const LABEL = ${JSON.stringify(VENDOR_LABEL)}, PULLABLE = ${JSON.stringify(PULLABLE)};
const $ = (id) => document.getElementById(id);
let selected = null;
async function call(path, body) {
  const response = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}
function note(id, text, bad) { const box = $(id); box.hidden = !text; box.textContent = text || ""; box.classList.toggle("bad", !!bad); }
function cells(row, values) { for (const value of values) { const cell = row.insertCell(); if (value instanceof Node) cell.append(value); else { cell.textContent = value || "—"; if (/^[\\x20-\\x7e]+$/.test(value || "")) { cell.textContent = ""; const s = document.createElement("span"); s.className = "num"; s.textContent = value; cell.append(s); } } } }
async function busy(button, work) { button.disabled = true; try { await work(); } finally { button.disabled = false; } }

function showDevices(devices) {
  const body = $("devices").tBodies[0]; body.replaceChildren(); $("devices").hidden = !devices.length;
  for (const device of devices) {
    const button = document.createElement("button"); button.textContent = "اختيار"; button.className = "plain"; button.onclick = () => choose(device);
    const vendor = document.createElement("span"); vendor.textContent = LABEL[device.vendor] + (device.confirmed ? "" : " (غير مؤكد)");
    cells(body.insertRow(), [vendor, device.ip, String(device.port), device.model, device.serial, button]);
  }
}
function choose(device) {
  selected = device; $("pull-box").hidden = false; $("result").hidden = true; note("pull-note", "");
  $("pull-title").textContent = LABEL[device.vendor] + " على " + device.ip;
  $("user-field").hidden = device.vendor === "ZKTECO";
  const can = PULLABLE.includes(device.vendor); $("pull").disabled = !can;
  $("pull-hint").textContent = !can ? "السحب المباشر من هذه الشركة غير متوفر بعد. نزّل ملف السجلات من الجهاز وارفعه في الموقع."
    : device.needsPassword ? "هذا الجهاز يطلب كلمة سر." : "لا يطلب هذا الجهاز كلمة سر.";
  $("pull-box").scrollIntoView({ behavior: "smooth" });
}
async function search(ip) {
  $("devices").hidden = true; note("scan-note", "جارٍ البحث…");
  const timer = setInterval(async () => { const s = await call("/api/state"); if (s.scan) note("scan-note", "فُحص " + s.scan.done + " من " + s.scan.total + " عنوانًا"); }, 700);
  try {
    const { devices } = await call("/api/scan", ip ? { ip } : {});
    showDevices(devices);
    note("scan-note", devices.length ? "وُجد " + devices.length + ". اختر جهاز البصمة." : "لم نجد أجهزة. تأكد أن جهاز البصمة موصول بنفس الشبكة، أو اكتب عنوانه كما يظهر في إعدادات الشبكة داخله.", !devices.length);
  } catch (error) { note("scan-note", error.message, true); } finally { clearInterval(timer); }
}
$("scan").onclick = (e) => busy(e.target, () => search());
$("probe").onclick = (e) => busy(e.target, () => search($("ip").value.trim()));
$("pull").onclick = (e) => busy(e.target, async () => {
  $("result").hidden = true; note("pull-note", "جارٍ الاتصال بالجهاز…");
  const timer = setInterval(async () => { const s = await call("/api/state"); if (s.message) note("pull-note", s.message); }, 700);
  try {
    const r = await call("/api/pull", { vendor: selected.vendor, ip: selected.ip, port: selected.port, username: $("user").value || undefined, password: $("password").value || undefined });
    clearInterval(timer); note("pull-note", "اكتمل السحب.");
    $("n-users").textContent = r.userCount; $("n-logs").textContent = r.logCount; $("last").textContent = r.recent[0] ? r.recent[0].at.replace("T", " ").slice(0, 16) : "—";
    $("logs").replaceChildren(); for (const log of r.recent) cells($("logs").insertRow(), [log.pin, log.name, log.at.slice(0, 10), log.at.slice(11)]);
    $("result").hidden = false;
  } catch (error) { note("pull-note", error.message, true); } finally { clearInterval(timer); }
});
$("save-logs").onclick = () => { location.href = "/api/export?kind=logs"; };
$("save-users").onclick = () => { location.href = "/api/export?kind=users"; };
$("pair").onclick = (e) => busy(e.target, async () => { try { note("cloud-note", ""); await call("/api/pair", { server: $("server").value, code: $("code").value }); await refresh(); } catch (error) { note("cloud-note", error.message, true); } });
$("unpair").onclick = async () => { await call("/api/unpair", {}); refresh(); };
$("sync").onclick = (e) => busy(e.target, async () => { try { await call("/api/sync", {}); } catch (error) { note("cloud-note", error.message, true); } refresh(); });
$("auto").onchange = async (e) => { try { await call("/api/autostart", { enabled: e.target.checked }); } catch (error) { note("cloud-note", error.message, true); e.target.checked = !e.target.checked; } };
let first = true;
async function refresh() {
  const s = await call("/api/state");
  $("unpaired").hidden = !!s.companyName; $("paired").hidden = !s.companyName;
  $("link").textContent = s.companyName ? "مرتبطة بـ " + s.companyName : "غير مرتبطة بالموقع";
  $("paired-text").textContent = s.companyName ? "هذا الكمبيوتر مرتبط بحساب «" + s.companyName + "». " + (s.lastSync ? "آخر اتصال بالموقع: " + new Date(s.lastSync).toLocaleTimeString("ar") : "") : "";
  if (s.cloudMessage) note("cloud-note", s.cloudMessage, s.cloudFailed);
  $("auto-field").hidden = s.autostart === "unsupported"; $("auto").checked = s.autostart === "on";
  if (first) { const query = new URLSearchParams(location.search); $("server").value = query.get("server") || s.defaultServer; $("code").value = query.get("code") || ""; first = false; }
}
refresh(); setInterval(refresh, 4000);
</script></body></html>`;

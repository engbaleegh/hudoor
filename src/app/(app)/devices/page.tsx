import fs from "node:fs";
import path from "node:path";
import { DEFAULT_PORT, type FoundDevice, PULLABLE, VENDOR_LABEL, foundDeviceSchema } from "@shared/protocol";
import { addDevice, removeAgent, removeDevice, requestPull, requestScan, updateDevice } from "@/actions/devices";
import { PairBox, RequestButton, Watcher } from "@/components/devices";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { Check, Empty, Field, Num, PageTitle, Panel, Select } from "@/components/fields";
import type { Device } from "@/generated/prisma/client";
import { requireCompany } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "الأجهزة" };

const AUTO = [
  { value: "0", label: "عند الطلب فقط" }, { value: "15", label: "كل ربع ساعة" }, { value: "60", label: "كل ساعة" },
  { value: "240", label: "كل 4 ساعات" }, { value: "1440", label: "كل يوم" },
];
const DOWNLOAD = "/download/hudoor-windows.zip";

export default async function Devices() {
  const { company } = await requireCompany();
  const [agents, devices, jobs] = await Promise.all([
    db.agent.findMany({ where: { companyId: company.id }, orderBy: { createdAt: "asc" } }),
    db.device.findMany({ where: { companyId: company.id }, orderBy: { createdAt: "asc" } }),
    db.job.findMany({ where: { companyId: company.id }, orderBy: { createdAt: "desc" }, take: 60 }),
  ]);
  const when = (date: Date | null) =>
    date ? date.toLocaleString("ar", { timeZone: company.timezone, dateStyle: "short", timeStyle: "short", numberingSystem: "latn" }) : "لم يحدث بعد";
  const isActive = (job?: { status: string }) => job?.status === "PENDING" || job?.status === "RUNNING";
  const agentOptions = agents.map((agent) => ({ value: agent.id, label: agent.hostname }));
  const hasDownload = fs.existsSync(path.join(process.cwd(), "public", DOWNLOAD)) || !!process.env.VERCEL;

  return (
    <>
      <PageTitle title="الأجهزة" about="تسحب الأداة من جهاز البصمة وترسل إلى هنا." />
      <Watcher active={jobs.some(isActive)} />

      <section className="card space-y-4">
        <h2>أداة ويندوز</h2>
        {agents.length === 0 && (
          <ol className="list-inside list-decimal space-y-1 text-quiet">
            <li>نزّل الأداة على كمبيوتر موصول بنفس شبكة جهاز البصمة.</li>
            <li>فك الضغط وافتح <Num>Hudoor.cmd</Num>.</li>
            <li>أنشئ رمز الربط واكتبه في الأداة.</li>
          </ol>
        )}
        <div className="flex flex-wrap items-start gap-3">
          {hasDownload ? <a href={DOWNLOAD} download className={agents.length ? "btn-plain" : "btn"}>تنزيل الأداة</a> : <p className="text-warn">ملف الأداة غير متوفر في هذه النسخة من الموقع.</p>}
          <PairBox paired={agents.length} />
        </div>
        {agents.map((agent) => {
          const scan = jobs.find((job) => job.type === "SCAN" && job.agentId === agent.id);
          return (
            <div key={agent.id} className="space-y-3 border-t border-line pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="font-semibold"><Num>{agent.hostname}</Num></p><p className="text-sm text-quiet">آخر اتصال: {when(agent.lastSeen)}</p></div>
                <div className="flex flex-wrap items-center gap-2">
                  <RequestButton action={requestScan} fields={{ agentId: agent.id }} label={isActive(scan) ? "جارٍ البحث…" : "بحث عن أجهزة البصمة"} />
                  <ConfirmButton action={removeAgent} id={agent.id} label="إلغاء الربط" question="ستتوقف الأداة عن الإرسال." />
                </div>
              </div>
              {isActive(scan) && <Waiting pending={scan!.status === "PENDING"} />}
              {scan?.status === "FAILED" && <p className="text-bad">{scan.error}</p>}
              {scan?.status === "DONE" && <Found list={foundDeviceSchema.array().safeParse(scan.found).data ?? []} added={devices} agentId={agent.id} />}
            </div>
          );
        })}
      </section>

      <section className="space-y-3">
        <h2>أجهزة البصمة</h2>
        {devices.length === 0 && <div className="card"><Empty>لا توجد أجهزة بعد. ابحث عنها من الأداة، أو أضفها بعنوانها من الأسفل.</Empty></div>}
        {devices.map((device) => {
          const job = jobs.find((item) => item.deviceId === device.id);
          const drift = device.clockDriftSeconds ?? 0;
          return (
            <article key={device.id} className="card space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold">{device.name}</p>
                  <p className="text-sm text-quiet">{VENDOR_LABEL[device.vendor]} على <Num>{device.ip}:{device.port}</Num>{device.serial && <>، رقم تسلسلي <Num>{device.serial}</Num></>}</p>
                  <p className="text-sm text-quiet">آخر سحب: {when(device.lastPullAt)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <RequestButton action={requestPull} fields={{ id: device.id }} label={isActive(job) ? "جارٍ السحب…" : "سحب الجديد"} />
                  <RequestButton action={requestPull} fields={{ id: device.id, full: "1" }} label="سحب كل السجلات" className="btn-plain" />
                </div>
              </div>
              {isActive(job) && <Waiting pending={job!.status === "PENDING"} />}
              {job?.status === "DONE" && <p className="text-good">اكتمل السحب {when(job.finishedAt)}، والبصمات الجديدة <Num>{job.newPunches}</Num>.</p>}
              {job?.status === "FAILED" && <p className="text-bad">{job.error}</p>}
              {Math.abs(drift) > 120 && (
                <p className="text-warn">ساعة الجهاز {drift > 0 ? "متقدمة" : "متأخرة"} <Num>{Math.round(Math.abs(drift) / 60)}</Num> دقيقة عن ساعة الكمبيوتر. اضبطها من الجهاز حتى يكون حساب التأخير صحيحًا.</p>
              )}
              <details>
                <summary className="text-brand">إعدادات الجهاز</summary>
                <ActionForm action={updateDevice} submit="حفظ" className="mt-4 space-y-4">
                  <input type="hidden" name="id" value={device.id} />
                  <DeviceFields device={device} agents={agentOptions} />
                  {device.passwordEnc && <Check label="حذف كلمة السر المحفوظة" name="clearPassword" />}
                </ActionForm>
                <div className="mt-4 border-t border-line pt-3"><ConfirmButton action={removeDevice} id={device.id} label="حذف الجهاز" question="تبقى البصمات التي سُحبت منه." /></div>
              </details>
            </article>
          );
        })}
      </section>

      {agents.length > 0 && (
        <Panel title="إضافة جهاز بعنوانه">
          <ActionForm action={addDevice} submit="إضافة وسحب" reset className="space-y-4"><DeviceFields agents={agentOptions} /></ActionForm>
        </Panel>
      )}
    </>
  );
}

const Waiting = ({ pending }: { pending: boolean }) => (
  <p role="status" className="text-quiet">
    {pending ? "بانتظار الأداة. إذا كانت على كمبيوتر آخر فستبدأ خلال ربع ساعة، أو اضغط فيها «تنفيذ طلبات الموقع الآن»." : "الأداة تعمل الآن…"}
  </p>
);

function DeviceFields({ device, agents }: { device?: Device; agents: { value: string; label: string }[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="اسم الجهاز" name="name" defaultValue={device?.name} placeholder="مثل: المدخل الرئيسي" required />
      <Select label="الشركة" name="vendor" defaultValue={device?.vendor} options={PULLABLE.map((vendor) => ({ value: vendor, label: `${VENDOR_LABEL[vendor]} (المنفذ ${DEFAULT_PORT[vendor]})` }))} />
      <Field label="العنوان" name="ip" dir="ltr" placeholder="192.168.1.201" defaultValue={device?.ip} required />
      <Field label="المنفذ" name="port" dir="ltr" type="number" min={1} max={65535} defaultValue={device?.port ?? 4370} required />
      <Field label="اسم المستخدم (Hikvision فقط)" name="username" dir="ltr" autoComplete="off" defaultValue={device?.username ?? ""} />
      <Field label="كلمة سر الجهاز" name="password" type="password" dir="ltr" autoComplete="new-password" placeholder={device?.passwordEnc ? "محفوظة" : "إن وُجدت"} />
      <Select label="يسحب منه" name="agentId" defaultValue={device?.agentId ?? undefined} options={agents} />
      <Select label="السحب التلقائي" name="autoPullMinutes" defaultValue={String(device?.autoPullMinutes ?? 60)} options={AUTO} />
    </div>
  );
}

function Found({ list, added, agentId }: { list: FoundDevice[]; added: Device[]; agentId: string }) {
  if (list.length === 0) {
    return <p className="text-warn">لم تجد الأداة أي جهاز. تأكد أن جهاز البصمة موصول بنفس الشبكة، أو أضفه بعنوانه من أسفل الصفحة.</p>;
  }
  return (
    <ul className="space-y-3">
      {list.map((device) => {
        const exists = added.some((item) => item.ip === device.ip && item.port === device.port);
        const can = PULLABLE.includes(device.vendor);
        return (
          <li key={`${device.ip}:${device.port}`} className="rounded-lg bg-soft p-4">
            <p className="font-semibold">{VENDOR_LABEL[device.vendor]}{device.model && ` ${device.model}`} على <Num>{device.ip}</Num> والمنفذ <Num>{device.port}</Num>{!device.confirmed && " (غير مؤكد)"}</p>
            {exists ? <p className="text-sm text-good">مضاف.</p> : !can ? (
              <p className="text-sm text-warn">السحب المباشر من هذه الشركة غير متوفر بعد. صدّر ملف السجلات من الجهاز وارفعه من صفحة البصمات.</p>
            ) : (
              <ActionForm action={addDevice} submit="إضافة وسحب" className="mt-3 flex flex-wrap items-end gap-3">
                {Object.entries({ vendor: device.vendor, ip: device.ip, port: device.port, agentId, autoPullMinutes: 60, found: JSON.stringify(device) })
                  .map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
                <Field label="اسم الجهاز" name="name" defaultValue="جهاز البصمة" required />
                {device.vendor !== "ZKTECO" && <Field label="اسم المستخدم" name="username" dir="ltr" defaultValue="admin" autoComplete="off" />}
                {(device.needsPassword || device.vendor === "HIKVISION") && <Field label="كلمة سر الجهاز" name="password" type="password" dir="ltr" autoComplete="new-password" required />}
              </ActionForm>
            )}
          </li>
        );
      })}
    </ul>
  );
}

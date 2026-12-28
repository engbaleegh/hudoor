import Link from "next/link";
import { Empty, Num, PageTitle } from "@/components/fields";
import type { DayResult, Status } from "@shared/attendance/compute";
import { requireCompany } from "@/lib/auth";
import { WEEKDAYS, clock, dayOf, duration, wallNow, weekday } from "@shared/attendance/dates";
import { db } from "@/lib/db";
import { STATUS_LABEL, STATUS_TONE } from "@shared/attendance/labels";
import { loadAttendance } from "@/lib/schedule";

const TONE = { good: "text-good", warn: "text-warn", bad: "text-bad", info: "text-info", quiet: "text-quiet" };
// من يحتاج متابعة يظهر أولًا
const ORDER: Status[] = ["ABSENT", "LATE", "PARTIAL", "MISSING", "EARLY", "PENDING", "PRESENT", "LEAVE", "HOLIDAY", "REST", "NONE"];

export default async function Today() {
  const { company } = await requireCompany();
  const today = dayOf(wallNow(company.timezone));
  const [attendance, devices] = await Promise.all([
    loadAttendance(company, { from: today, to: today }),
    db.device.findMany({ where: { companyId: company.id }, orderBy: { lastPullAt: "desc" } }),
  ]);

  if (devices.length === 0 && attendance.people.length + attendance.inactive.length === 0) return <Start />;

  const rows = attendance.people
    .map((employee) => ({ ...employee, day: employee.days[0] }))
    .filter(({ day }) => day.status !== "NONE")
    .sort((a, b) => ORDER.indexOf(a.day.status) - ORDER.indexOf(b.day.status));
  const count = (test: (day: DayResult) => boolean) => rows.filter(({ day }) => test(day)).length;
  const stats = [
    { label: "حضروا", value: count((day) => day.punches.length > 0), tone: "text-good" },
    { label: "متأخرون", value: count((day) => day.late > 0), tone: "text-warn" },
    { label: "غائبون", value: count((day) => day.status === "ABSENT"), tone: "text-bad" },
    { label: "لم يحضروا بعد", value: count((day) => day.status === "PENDING"), tone: "text-ink" },
    { label: "في إجازة", value: count((day) => day.status === "LEAVE"), tone: "text-ink" },
  ];
  const pulled = devices.find((device) => device.lastPullAt)?.lastPullAt;

  return (
    <>
      <PageTitle title={<>{WEEKDAYS[weekday(today)]} <Num>{today}</Num></>} about={pulled
        ? `آخر سحب من الجهاز: ${pulled.toLocaleString("ar", { timeZone: company.timezone, dateStyle: "medium", timeStyle: "short", numberingSystem: "latn" })}`
        : "لم يُسحب من أي جهاز بعد."}>
        <Link href="/devices" className="btn">سحب البصمات</Link>
      </PageTitle>
      <dl className="card grid grid-cols-2 gap-5 sm:grid-cols-5">
        {stats.map((stat) => (
          <div key={stat.label} className="flex flex-col-reverse"><dt className="text-sm text-quiet">{stat.label}</dt><dd className={`text-3xl font-semibold tabular-nums ${stat.tone}`}>{stat.value}</dd></div>
        ))}
      </dl>
      <div className="card overflow-x-auto p-0">
        {rows.length === 0 ? <Empty>لا يوجد موظفون على رأس العمل اليوم.</Empty> : (
          <table className="table">
            <thead><tr><th>الرقم</th><th>الموظف</th><th>القسم</th><th>الدخول</th><th>الخروج</th><th>التأخير</th><th>الحالة</th></tr></thead>
            <tbody>
              {rows.map(({ id, pin, name, department, day }) => (
                <tr key={id}>
                  <td><Num>{pin}</Num></td><td className="font-medium">{name}</td><td>{department || "—"}</td>
                  <td>{day.clockIn === null ? "—" : <Num>{clock(day.clockIn)}</Num>}</td>
                  <td>{day.clockOut === null ? "—" : <Num>{clock(day.clockOut)}</Num>}</td>
                  <td>{day.late ? <Num>{duration(day.late)}</Num> : "—"}</td>
                  <td className={TONE[STATUS_TONE[day.status] ?? "quiet"]}>{STATUS_LABEL[day.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function Start() {
  const steps = [
    { title: "نزّل أداة ويندوز واربطها", text: "ثبّتها على كمبيوتر موصول بنفس شبكة جهاز البصمة." },
    { title: "أضف جهاز البصمة", text: "تبحث الأداة عنه وتعرف عنوانه ومنفذه، ثم تسحب الموظفين والبصمات." },
    { title: "حدد أوقات الدوام", text: "بداية الدوام ونهايته وأيام الراحة، لحساب التأخير والغياب." },
  ];
  return (
    <>
      <PageTitle title="ابدأ من هنا" about="ثلاث خطوات حتى يظهر أول تقرير." />
      <ol className="card max-w-2xl space-y-5">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-4">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-soft font-semibold text-brand">{i + 1}</span>
            <div><p className="font-semibold">{step.title}</p><p className="text-quiet">{step.text}</p></div>
          </li>
        ))}
        <li><Link href="/devices" className="btn">إلى صفحة الأجهزة</Link></li>
      </ol>
      <p className="text-quiet">لديك ملف بصمات من USB؟ <Link href="/punches" className="text-brand underline">ارفعه من صفحة البصمات</Link>.</p>
    </>
  );
}

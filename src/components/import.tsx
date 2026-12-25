"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { importPunches } from "@/actions/punches";
import { type DateOrder, decodeText, parseLog } from "@/lib/parse-log";

const BATCH = 2000;

export function ImportFile() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [order, setOrder] = useState<DateOrder>("dmy");
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const file = text ? parseLog(text, order) : null;

  async function save() {
    if (!file) return;
    setBusy(true);
    let added = 0;
    try {
      for (let at = 0; at < file.rows.length; at += BATCH) {
        setNote({ text: `حُفظ ${at} من ${file.rows.length}` });
        const answer = await importPunches(file.rows.slice(at, at + BATCH));
        if ("error" in answer) throw new Error(answer.error);
        added += answer.added;
      }
      setNote({ text: `اكتمل. البصمات الجديدة ${added}، والموجودة من قبل ${file.rows.length - added}.` });
      setText("");
      router.refresh();
    } catch {
      setNote({ text: "توقف الحفظ. أعد المحاولة بنفس الملف، ولن تتكرر البصمات.", bad: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="label">ملف السجلات من الجهاز (attlog.dat أو txt أو CSV)</span>
        <input type="file" accept=".dat,.txt,.csv" className="input" onChange={async (event) => {
          setNote(null);
          const picked = event.target.files?.[0];
          setText(picked ? decodeText(await picked.arrayBuffer()) : "");
        }} />
      </label>
      {file && file.rows.length === 0 && <p className="text-bad">لم نجد في الملف أرقام موظفين وأوقات. تأكد أنه ملف السجلات (attlog)، وليس ملف الموظفين.</p>}
      {file && file.rows.length > 0 && (
        <>
          {file.ambiguous && (
            <label className="block max-w-xs"><span className="label">كيف يُقرأ التاريخ في الملف؟</span>
              <select className="input" value={order} onChange={(event) => setOrder(event.target.value as DateOrder)}><option value="dmy">يوم ثم شهر</option><option value="mdy">شهر ثم يوم</option></select>
            </label>
          )}
          <p>في الملف {file.rows.length} بصمة{file.skipped > 0 && `، وتخطينا ${file.skipped} سطرًا غير مفهوم`}. أول السطور:</p>
          <table className="table max-w-lg"><thead><tr><th>رقم الموظف</th><th>التاريخ</th><th>الوقت</th></tr></thead>
            <tbody>{file.rows.slice(0, 4).map((row, i) => <tr key={i}><td><span className="num">{row.pin}</span></td><td><span className="num">{row.at.slice(0, 10)}</span></td><td><span className="num">{row.at.slice(11)}</span></td></tr>)}</tbody>
          </table>
          <button type="button" className="btn" disabled={busy} onClick={save}>حفظ البصمات</button>
        </>
      )}
      {note && <p role="status" className={note.bad ? "text-bad" : "text-good"}>{note.text}</p>}
    </div>
  );
}

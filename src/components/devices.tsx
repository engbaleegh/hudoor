"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useState } from "react";
import type { Action } from "@/actions/result";
import { createPairingCode } from "@/actions/devices";

const LOCAL = "http://127.0.0.1:47600";

/** ينبّه الأداة لتبدأ الآن إن كانت على هذا الكمبيوتر. إن لم تكن فستأخذ الطلب في موعدها. */
function poke() {
  fetch(`${LOCAL}/poke`, { method: "POST" }).catch(() => {});
}

export function RequestButton({ action, fields, label, className = "btn" }: { action: Action; fields: Record<string, string>; label: string; className?: string }) {
  const [result, dispatch, pending] = useActionState(action, null);
  useEffect(() => {
    if (result?.ok) poke();
  }, [result]);
  const send = () => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    startTransition(() => dispatch(form));
  };
  return (
    <span>
      <button type="button" className={className} disabled={pending} onClick={send}>{label}</button>
      {result?.error && <span role="status" className="ms-2 text-sm text-bad">{result.error}</span>}
    </span>
  );
}

/** يحدّث الصفحة ما دام هناك طلب جارٍ، ثم يتوقف حتى لا تبقى قاعدة البيانات مستيقظة. */
export function Watcher({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    poke();
    const timer = setInterval(() => router.refresh(), 2500);
    const stop = setTimeout(() => clearInterval(timer), 5 * 60_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [active, router]);
  return null;
}

export function PairBox({ paired }: { paired: number }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [before, setBefore] = useState(paired);
  const waiting = code !== "" && paired === before;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => router.refresh(), 4000);
    const stop = setTimeout(() => clearInterval(timer), 15 * 60_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [waiting, router]);

  if (code && !waiting) return <p className="text-good">تم الربط. اضغط «بحث عن أجهزة البصمة».</p>;
  if (!code) {
    return (
      <button type="button" className="btn-plain" onClick={async () => {
        setBefore(paired);
        setCode((await createPairingCode()).code);
      }}>إنشاء رمز الربط</button>
    );
  }
  const link = `${LOCAL}/?${new URLSearchParams({ server: window.location.origin, code })}`;
  return (
    <div className="space-y-2">
      <p><span className="num rounded-lg bg-soft px-4 py-2 text-2xl font-semibold tracking-widest">{code.slice(0, 4)}-{code.slice(4)}</span></p>
      <p className="text-sm text-quiet">صالح ربع ساعة ولمرة واحدة. على نفس الكمبيوتر: <a className="text-brand underline" href={link} target="_blank">افتح الأداة والرمز مكتوب فيها</a>، ثم اضغط «ربط».</p>
    </div>
  );
}

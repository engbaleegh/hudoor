"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { Action } from "@/actions/result";

export function ActionForm({ action, submit, children, className, reset, button = "btn" }: {
  action: Action; submit: string; children?: React.ReactNode; className?: string;
  /** يفرغ الحقول بعد النجاح، للنماذج التي تضيف */
  reset?: boolean; button?: string;
}) {
  const [result, dispatch, pending] = useActionState(action, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (reset && result?.ok) form.current?.reset();
  }, [result, reset]);
  // onSubmit بدل action، لأن React يفرغ النموذج بعد action حتى عند وجود خطأ
  const send = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => dispatch(data));
  };
  return (
    <form ref={form} className={className} onSubmit={send}>
      {children}
      <div className="flex items-center gap-3">
        <button className={button} disabled={pending}>{pending ? "لحظة…" : submit}</button>
        {result && !pending && <p role="status" className={result.error ? "text-bad" : "text-good"}>{result.error ?? result.ok}</p>}
      </div>
    </form>
  );
}

/** زر حذف يطلب التأكيد في مكانه. */
export function ConfirmButton({ action, id, label = "حذف", question }: { action: Action; id: string; label?: string; question: string }) {
  const [asking, setAsking] = useState(false);
  const [result, dispatch, pending] = useActionState(action, null);
  if (!asking) return <button type="button" className="btn-danger" onClick={() => setAsking(true)}>{label}</button>;
  return (
    <form action={dispatch} className="flex flex-wrap items-center gap-2 text-sm">
      <input type="hidden" name="id" value={id} />
      <span>{result?.error ?? question}</span>
      <button className="btn-danger" disabled={pending}>{label}</button>
      <button type="button" className="btn-plain" onClick={() => setAsking(false)}>تراجع</button>
    </form>
  );
}

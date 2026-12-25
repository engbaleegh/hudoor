import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

export function Field({ label, hint, className, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={`block ${className ?? ""}`}>
      <span className="label">{label}</span>
      <input className="input" {...input} />
      {hint && <span className="mt-1 block text-xs text-quiet">{hint}</span>}
    </label>
  );
}

export function Select({ label, options, empty, className, ...select }: {
  label: string; options: { value: string; label: string }[]; empty?: string;
} & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className={`block ${className ?? ""}`}>
      <span className="label">{label}</span>
      <select className="input" {...select}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

export function Check({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-brand" {...input} />{label}</label>;
}

/** جزء يُفتح عند الحاجة، حتى تبقى الصفحة للقائمة. */
export function Panel({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="card no-print" open={open}>
      <summary className="font-semibold text-brand">{title}</summary>
      <div className="pt-4">{children}</div>
    </details>
  );
}

export function PageTitle({ title, about, children }: { title: ReactNode; about?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><h1>{title}</h1>{about && <p className="text-quiet">{about}</p>}</div>
      {children}
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="px-3 py-8 text-center text-quiet">{children}</p>;
export const Num = ({ children }: { children: ReactNode }) => <span className="num">{children}</span>;

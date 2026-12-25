"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-md px-5 pt-[14vh]">
      <h1>حدث خطأ</h1>
      <p className="my-4 text-quiet">لم نتمكن من إكمال الطلب. أعد المحاولة، وإذا تكرر الخطأ فأبلغ مزوّد الخدمة.</p>
      <button className="btn" onClick={reset}>إعادة المحاولة</button>
    </main>
  );
}

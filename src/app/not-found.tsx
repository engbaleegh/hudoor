import Link from "next/link";

export default function NotFound() {
  return <main className="mx-auto max-w-md px-5 pt-[14vh]"><h1>الصفحة غير موجودة</h1><Link href="/" className="mt-4 inline-block text-brand underline">العودة للرئيسية</Link></main>;
}

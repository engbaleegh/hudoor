import { logout } from "@/actions/auth";

export default function Expired() {
  return (
    <main className="mx-auto max-w-md px-5 pt-[14vh]">
      <h1>الاشتراك متوقف</h1>
      <p className="my-4 text-quiet">بياناتك محفوظة. تواصل مع مزوّد الخدمة لتجديد الاشتراك.</p>
      <form action={logout}><button className="btn-plain">خروج</button></form>
    </main>
  );
}

import Link from "next/link";
import { logout } from "@/actions/auth";
import { Nav } from "@/components/nav";
import { requireCompany } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, company } = await requireCompany();
  return (
    <div className="min-h-screen md:flex">
      <aside className="no-print border-line bg-white p-4 max-md:border-b md:sticky md:top-0 md:flex md:h-screen md:w-56 md:shrink-0 md:flex-col md:border-e">
        <p className="px-3 pb-3 text-lg font-semibold md:pb-5">{company.name}</p>
        <Nav />
        <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 px-3 pt-3 text-sm text-quiet md:block md:space-y-2">
          <p>{user.name}</p>
          {user.role === "OWNER" && <Link href="/admin" className="block text-brand">كل الشركات</Link>}
          <form action={logout}><button className="text-brand">خروج</button></form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 space-y-5 p-5 md:p-8">{children}</main>
    </div>
  );
}

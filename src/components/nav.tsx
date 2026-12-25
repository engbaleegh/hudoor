"use client";

import { CalendarClock, CalendarOff, FileSpreadsheet, Fingerprint, LayoutDashboard, ListChecks, Settings, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "اليوم", icon: LayoutDashboard },
  { href: "/reports", label: "التقارير", icon: FileSpreadsheet },
  { href: "/devices", label: "الأجهزة", icon: Fingerprint },
  { href: "/employees", label: "الموظفون", icon: Users },
  { href: "/shifts", label: "الدوام والأقسام", icon: CalendarClock },
  { href: "/leaves", label: "الإجازات والعطل", icon: CalendarOff },
  { href: "/punches", label: "البصمات", icon: ListChecks },
  { href: "/settings", label: "الإعدادات", icon: Settings },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto md:flex-col">
      {LINKS.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 whitespace-nowrap ${active ? "bg-soft font-semibold text-brand-dark" : "text-quiet hover:bg-page hover:text-ink"}`}>
            <Icon size={18} aria-hidden />{label}
          </Link>
        );
      })}
    </nav>
  );
}

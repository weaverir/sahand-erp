import Link from "next/link";
import { CalendarDays, GitCompare, ClipboardPen, Users, Activity, LayoutDashboard, Package } from "lucide-react";
const links = [
  { key: "center", href: "/production/aps/center", label: "مرکز برنامه‌ریزی", icon: LayoutDashboard },
  { key: "plan", href: "/production/aps", label: "برنامه و گانت", icon: CalendarDays },
  { key: "scenarios", href: "/production/aps/scenarios", label: "مقایسه سناریوها", icon: GitCompare },
  { key: "draft", href: "/production/aps/draft", label: "ویرایش پیشنهادی", icon: ClipboardPen },
  { key: "resources", href: "/production/aps/resources", label: "پیشنهاد منابع", icon: Users },
  { key: "supply", href: "/production/aps/supply", label: "برنامه مشروط تأمین", icon: Package },
  { key: "deviation", href: "/production/aps/deviation", label: "پایش و اصلاح", icon: Activity },
] as const;
// Call only after the parent has verified ALL work-order and APS view grants.
export default function PlanningNav({ active, canMaterials }: { active: typeof links[number]["key"]; canMaterials: boolean }) {
  return <nav aria-label="میز کار برنامه‌ریزی" className="min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] p-2">
    <div className="flex flex-wrap gap-1.5">{links.filter(l => l.key !== "supply" || canMaterials).map(({key,href,label,icon:Icon}) => <Link key={key} href={href} aria-current={active === key ? "page" : undefined} className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] ${active === key ? "bg-blue-700 text-white" : "text-[var(--prd-text)] hover:bg-[var(--prd-soft)]"}`}><Icon size={17} aria-hidden="true"/>{label}</Link>)}</div>
  </nav>;
}

import Link from "next/link";
import { CalendarDays, Factory, Gauge, Users } from "lucide-react";
import { productionPanel } from "@/components/production/production-ui";
const links = [
  { key: "machines", href: "/production/machines", label: "دستگاه‌ها", icon: Factory },
  { key: "standards", href: "/production/standards", label: "ظرفیت ساعتی", icon: Gauge },
  { key: "shifts", href: "/production/shifts", label: "جلسات تولید", icon: CalendarDays },
  { key: "allocation", href: "/production/shifts/planning", label: "صلاحیت و تخصیص", icon: Users },
] as const;
// All destinations independently require global production.work_order.view.
export function ResourceNav({ active }: { active: typeof links[number]["key"] }) {
  return <nav aria-label="آماده‌سازی منابع تولید" className={`${productionPanel} !p-2`}><div className="flex flex-wrap gap-1.5">{links.map(({key,href,label,icon:Icon}) => <Link key={key} href={href} aria-current={active === key ? "page" : undefined} className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] ${active === key ? "bg-blue-700 text-white" : "text-[var(--prd-text)] hover:bg-[var(--prd-soft)]"}`}><Icon size={17} aria-hidden="true"/>{label}</Link>)}</div></nav>;
}
export function ResourceSteps({ steps }: { steps: readonly string[] }) {
  return <ol aria-label="ترتیب انجام کار" className="grid min-w-0 gap-2 sm:grid-cols-3">{steps.map((step,i)=><li key={step} className="flex min-w-0 items-center gap-3 rounded-xl border border-[var(--prd-border)] bg-[var(--prd-panel)] p-3 text-sm font-medium"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--prd-soft)] font-bold text-[var(--prd-accent)]">{(i+1).toLocaleString("fa-IR")}</span><span className="min-w-0 [overflow-wrap:anywhere]">{step}</span></li>)}</ol>;
}

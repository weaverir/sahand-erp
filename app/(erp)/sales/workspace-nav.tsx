"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Users, PackageSearch } from "lucide-react";
import { orderTheme } from "@/components/orders/order-ui";
import { activeSalesWorkspaceLink, type SalesWorkspaceLink } from "@/modules/sales/workspace-navigation";
const groups=[{id:"sales",label:"فروش و اسناد",Icon:ClipboardList},{id:"crm",label:"ارتباط با مشتری",Icon:Users},{id:"supply",label:"محصول و تأمین",Icon:PackageSearch}] as const;
export default function WorkspaceNav({links}:{links:SalesWorkspaceLink[]}) {
  const pathname=usePathname();
  const active=activeSalesWorkspaceLink(pathname,links);
  if(!links.length)return null;
  return <nav aria-label="مسیرهای کاری فروش" className={`${orderTheme} !gap-0 rounded-2xl border border-[var(--ord-border)] bg-[var(--ord-panel)] p-2 sm:p-3`}>
    <div className="grid min-w-0 gap-2 xl:grid-cols-[repeat(auto-fit,minmax(230px,1fr))]">
      {groups.map(({id,label,Icon})=>{const items=links.filter(link=>link.group===id);return items.length>0&&<section key={id} className="min-w-0 rounded-xl bg-[var(--ord-subtle)] p-2.5"><h2 className="mb-1.5 flex items-center gap-2 px-1 text-xs font-bold text-[var(--ord-muted)]"><Icon size={15} aria-hidden="true"/>{label}</h2><div className="flex flex-wrap gap-1">{items.map(link=><Link key={link.href} href={link.href} aria-current={active===link.href?"page":undefined} className={`inline-flex min-h-9 items-center rounded-lg px-2.5 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-[var(--ord-accent)] ${active===link.href?"bg-[var(--ord-panel)] text-[var(--ord-accent)] shadow-sm ring-1 ring-[var(--ord-border)]":"hover:bg-[var(--ord-panel)]"}`}>{link.label}</Link>)}</div></section>;})}
    </div>
  </nav>;
}

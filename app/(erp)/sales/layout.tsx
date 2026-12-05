import type { ReactNode } from "react";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AUTH_COOKIE_NAMES } from "@/modules/auth/auth.cookies";
import { getAuthenticatedUser } from "@/modules/auth/auth.service";
import { checkPermission } from "@/modules/permissions/access-control";
import { salesWorkspaceKeys, salesWorkspaceLinks } from "@/modules/sales/workspace-navigation";
import WorkspaceNav from "./workspace-nav";

async function Navigation() {
  const token=(await cookies()).get(AUTH_COOKIE_NAMES.access)?.value;
  if(!token) redirect("/login");
  const user=await getAuthenticatedUser(token).catch(()=>redirect("/login"));
  let links: ReturnType<typeof salesWorkspaceLinks> | null;
  try {
    const entries=await Promise.all(salesWorkspaceKeys.map(async permission=>[permission,await checkPermission({userId:user.id,permission})] as const));
    links=salesWorkspaceLinks(Object.fromEntries(entries));
  } catch {
    links=null;
  }
  if(links===null) return <p role="alert" className="rounded-xl border border-[var(--border)] p-3 text-sm">خواندن مسیرهای مجاز فروش ناموفق بود. دسترسی مستقیم صفحات همچنان جداگانه بررسی می‌شود.</p>;
  return <WorkspaceNav links={links}/>;
}
export default function SalesLayout({children}:{children:ReactNode}) {
  return <div dir="rtl" className="mx-auto grid w-full min-w-0 max-w-[1700px] gap-4">
    <Suspense fallback={null}><Navigation/></Suspense>
    {children}
  </div>;
}

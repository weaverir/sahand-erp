import PlanningNav from "@/components/production/planning-nav";
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { productionTheme } from '@/components/production/production-ui';
import { requirePagePermission } from '@/modules/permissions/page-access';
import { checkPermission } from '@/modules/permissions/access-control';
import { APS_VIEW } from '@/modules/production/aps-policy';
import { APS_APPROVE } from '@/modules/production/aps-baseline-policy';
import ApsDraftEditor from '@/components/production/aps-draft-editor';
export default async function DraftPage(){
  const user=await requirePagePermission('production.work_order.view');
  const grants=await Promise.all([APS_VIEW,'production.work_order.view','warehouse.stock.view','items.items.view',APS_APPROVE].map(permission=>checkPermission({userId:user.id,permission})));
  const allowed=(i:number)=>grants[i].allowed&&grants[i].scopes.includes('ALL');
  if(!allowed(0)||!allowed(1))redirect('/forbidden');
  return <main dir="rtl" className={productionTheme}>
    <PlanningNav active="draft" canMaterials={allowed(2)&&allowed(3)}/><header className="space-y-2"><h1 className="text-xl font-bold">میز کار برنامه‌ریز تولید</h1><p className="text-sm opacity-80">ویرایش و قفل پیشنهادی عملیات با نرخ استاندارد مصوب. ثبت برنامه مصوب فقط با تأیید صریح کاربر مجاز انجام می‌شود.</p><Link className="underline" href="/production/aps">بازگشت به برنامه‌ریزی تولید</Link></header><ApsDraftEditor canMaterials={allowed(2)&&allowed(3)} canApprove={allowed(4)}/></main>;
}

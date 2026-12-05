import 'server-only';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { ITEM_LABEL_READ, ITEM_LABEL_PRINT, ITEM_LABEL_PAGE_SIZE, ItemLabelError, itemLabelCode, parseItemLabelQuery } from './item-label-policy';
const select = {id:true,sku:true,name:true,itemType:true,baseUnit:true} as const;
async function allowed(tx: Prisma.TransactionClient, actor: string, permission: string) {
  const g = await checkPermission({userId:actor,permission},tx);
  return g.allowed && g.scopes.includes('ALL');
}
export async function readItemLabels(actor: string, raw: Record<string,string|string[]|undefined>) {
  return prisma.$transaction(async tx => {
    for (const key of ITEM_LABEL_READ) if (!await allowed(tx,actor,key)) throw new ItemLabelError('مجوز سراسری مشاهده انبار و کالا لازم است.',403);
    const query = parseItemLabelQuery(raw);
    const canPrint = await allowed(tx,actor,ITEM_LABEL_PRINT);
    const label = (item: {id:string;sku:string;name:string;itemType:string;baseUnit:string}) => ({...item,code:itemLabelCode(item.id)});
    if (query.mode === 'scan') {
      const item = await tx.item.findFirst({where:{id:query.id,isActive:true},select});
      if (!item) throw new ItemLabelError('کالای فعال با این QR پیدا نشد.',404);
      return {mode:'scan' as const, item:label(item),canPrint};
    }
    const where: Prisma.ItemWhereInput = {isActive:true,...(query.search ? {OR:[{sku:{contains:query.search,mode:'insensitive'}},{name:{contains:query.search,mode:'insensitive'}}]} : {})};
    const total = await tx.item.count({where});
    const pages = Math.max(1,Math.ceil(total/ITEM_LABEL_PAGE_SIZE));
    const page = Math.min(query.page,pages);
    const rows = await tx.item.findMany({where,select,orderBy:[{sku:'asc'},{id:'asc'}],skip:(page-1)*ITEM_LABEL_PAGE_SIZE,take:ITEM_LABEL_PAGE_SIZE});
    return {mode:'list' as const,rows:rows.map(label),total,pages,page,search:query.search,canPrint};
  },{isolationLevel:'RepeatableRead',timeout:20000});
}

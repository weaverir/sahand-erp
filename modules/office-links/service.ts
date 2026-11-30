import 'server-only';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { TASK_PERMISSIONS as P } from '@/modules/tasks/policy';
import { LinkError, RECORD_GRANTS, RECORD_KINDS, recordHref, type Parent, type RecordKind, type parseLinkQuery, type parseLinkCommand } from './policy';
type Tx=Prisma.TransactionClient;
async function grant(tx:Tx,userId:string,permission:string,global=true,assignmentId?:string){const g=await checkPermission({userId,permission,assignmentId},tx);return g.allowed&&!g.isSystemAdmin&&(global?g.scopes.includes('ALL'):g.scopes.some(s=>s==='ALL'||s==='OWN'));}
async function active(tx:Tx,userId:string,id:string,now:Date){return !!await tx.employeeAssignment.findFirst({where:{id,userId,status:'ACTIVE',startDate:{lte:now},OR:[{endDate:null},{endDate:{gt:now}}]},select:{id:true}});}
async function parentRights(tx:Tx,userId:string,p:Parent,now:Date){
  if(!await tx.user.findFirst({where:{id:userId,isActive:true,accessLevel:'ERP'},select:{id:true}}))throw new LinkError('دسترسی معتبر نیست.',403);
  if(p.type==='task'){
    if(!await grant(tx,userId,P.view,false))throw new LinkError('دسترسی معتبر نیست.',403);
    if(p.scope==='oversight'&&!await grant(tx,userId,P.oversight))throw new LinkError('دسترسی معتبر نیست.',403);
    const t=await tx.officeTask.findFirst({where:{id:p.id,...(p.scope==='mine'?{OR:[{creatorUserId:userId},{targetUserId:userId}]}:{})},select:{id:true,creatorUserId:true,creatorAssignmentId:true,status:true}});
    if(!t)throw new LinkError('رکورد در دسترس نیست.',404);
    return p.scope==='mine'&&t.creatorUserId===userId&&['OPEN','IN_PROGRESS','SUBMITTED'].includes(t.status)&&await active(tx,userId,t.creatorAssignmentId,now)&&await grant(tx,userId,P.create,false,t.creatorAssignmentId)&&await grant(tx,userId,P.review,false,t.creatorAssignmentId);
  }
  if(p.scope==='oversight'&&!await grant(tx,userId,'correspondence.oversight.view'))throw new LinkError('دسترسی معتبر نیست.',403);
  const ids=p.scope==='mine'?(await tx.employeeAssignment.findMany({where:{userId},select:{id:true}})).map(a=>a.id):[];
  const l=await tx.correspondenceLetter.findFirst({where:{id:p.id,...(p.scope==='mine'?{OR:[{senderUserId:userId},{referrals:{some:{targetUserId:userId}}},{currentReviewerAssignmentId:{in:ids}},{actions:{some:{OR:[{actorAssignmentId:{in:ids}},{toAssignmentId:{in:ids}}]}}}]}:{})},select:{id:true,status:true,currentReviewerAssignmentId:true,revisionPending:true}});
  if(!l)throw new LinkError('رکورد در دسترس نیست.',404);
  return p.scope==='mine'&&l.status==='PENDING'&&!l.revisionPending&&!!l.currentReviewerAssignmentId&&await active(tx,userId,l.currentReviewerAssignmentId,now);
}
async function canReadKind(tx:Tx,userId:string,k:RecordKind){for(const permission of RECORD_GRANTS[k])if(!await grant(tx,userId,permission))return false;return true;}
type RecordView={id:string;label:string;status:string|null;href:string|null};
// Each adapter selects only the reference and state, never the source body, price, medical/personal data or QR.
async function records(tx:Tx,k:RecordKind,filter:{ids?:string[];q?:string}):Promise<RecordView[]>{
  const q=filter.q??'';const exact=filter.ids;const idFilter=exact?{in:exact}:undefined;
  const contains={contains:q,mode:'insensitive' as const};
  const take=exact?exact.length:31;
  if(take===0)return [];
  const make=(id:string,label:string,status:string|null)=>({id,label,status,href:recordHref(k,id)});
  switch(k){
    case 'WORK_ORDER':return (await tx.workOrder.findMany({where:{id:idFilter,...(q?{OR:[{id:q},{orderNumber:contains}]}:{})},select:{id:true,orderNumber:true,status:true},orderBy:[{createdAt:'desc'},{id:'asc'}],take})).map(r=>make(r.id,r.orderNumber,r.status));
    case 'SALES_ORDER':return (await tx.salesOrder.findMany({where:{id:idFilter,productionReview:{isNot:null},...(q?{OR:[{id:q},{orderNumber:contains}]}:{})},select:{id:true,orderNumber:true,status:true},orderBy:[{createdAt:'desc'},{id:'asc'}],take})).map(r=>make(r.id,r.orderNumber,r.status));
    case 'PURCHASE_REQUEST':return (await tx.warehousePurchaseRequest.findMany({where:{id:idFilter,...(q?{OR:[{id:q},{itemSku:contains}]}:{})},select:{id:true,itemSku:true,status:true},orderBy:[{createdAt:'desc'},{id:'asc'}],take})).map(r=>make(r.id,r.itemSku,r.status));
    case 'MAINTENANCE':return (await tx.productionMaintenanceTicket.findMany({where:{id:idFilter,...(q?{OR:[{id:q},{machine:{code:{contains:q,mode:'insensitive' as const}}}]}:{})},select:{id:true,status:true,machine:{select:{code:true}}},orderBy:[{createdAt:'desc'},{id:'asc'}],take})).map(r=>make(r.id,r.machine.code,r.status));
    case 'PERSONNEL':return (await tx.employeeProfile.findMany({where:{id:idFilter,...(q?{OR:[{id:q},{personnelCode:contains}]}:{})},select:{id:true,personnelCode:true,employmentStatus:true},orderBy:[{createdAt:'desc'},{id:'asc'}],take})).map(r=>make(r.id,r.personnelCode??r.id,r.employmentStatus));
    case 'QUALITY_INSPECTION':return (await tx.productionQualityInspection.findMany({where:{id:idFilter,...(q?{id:q}:{})},select:{id:true,revision:true,released:true},orderBy:[{createdAt:'desc'},{id:'asc'}],take})).map(r=>make(r.id,`نسخه ${r.revision} · ${r.id}`,r.released?'RELEASED':'HELD'));
  }
}
const parentWhere=(p:Parent)=>p.type==='letter'?{letterId:p.id}:{taskId:p.id};
export async function readOfficeLinks(userId:string,input:ReturnType<typeof parseLinkQuery>){return prisma.$transaction(async tx=>{
  const canAttach=await parentRights(tx,userId,input.parent,new Date());
  const kinds:RecordKind[]=[];for(const k of RECORD_KINDS)if(await canReadKind(tx,userId,k))kinds.push(k);
  if(input.kind&&(!canAttach||!kinds.includes(input.kind)))throw new LinkError('دسترسی به فهرست رکوردهای این ماژول مجاز نیست.',403);
  // Never reveal links, IDs or counts for inaccessible record types.
  const links=kinds.length?await tx.officeRecordLink.findMany({where:{...parentWhere(input.parent),kind:{in:kinds}},select:{id:true,kind:true,recordId:true,createdAt:true},orderBy:[{createdAt:'desc'},{id:'asc'}],take:101}):[];
  if(links.length>100)throw new LinkError('تعداد ارتباطات بیش از حد مجاز است.',409);
  const visible=[];for(const k of kinds){const subset=links.filter(l=>l.kind===k);const rows=await records(tx,k,{ids:subset.map(l=>l.recordId)});for(const l of subset){const r=rows.find(r=>r.id===l.recordId);if(r)visible.push({linkId:l.id,kind:k,createdAt:l.createdAt,record:r});}}
  const options=input.kind?await records(tx,input.kind,{q:input.q}):[];
  return {canAttach, kinds:canAttach?kinds:[],links:visible,options:options.slice(0,30),optionsLimited:options.length>30};
},{isolationLevel:'RepeatableRead'});}
export async function attachOfficeLink(userId:string,input:ReturnType<typeof parseLinkCommand>){for(let attempt=0;attempt<3;attempt++){try{return await prisma.$transaction(async tx=>{
  if(!await parentRights(tx,userId,input.parent,new Date())||!await canReadKind(tx,userId,input.kind))throw new LinkError('مجوز ثبت ارتباط وجود ندارد.',403);
  const found=await records(tx,input.kind,{ids:[input.recordId]});if(found.length!==1||found[0].id!==input.recordId)throw new LinkError('رکورد مرتبط در دسترس نیست.',404);
  const where={...parentWhere(input.parent),kind:input.kind,recordId:input.recordId};
  const old=await tx.officeRecordLink.findFirst({where,select:{id:true}});if(old)return old;
  if(await tx.officeRecordLink.count({where:parentWhere(input.parent)})>=100)throw new LinkError('سقف ارتباطات این سند تکمیل شده است.',409);
  const link=await tx.officeRecordLink.create({data:{...where,createdByUserId:userId},select:{id:true}});
  await tx.auditLog.create({data:{actorUserId:userId,action:'OFFICE_RECORD_LINK_CREATE',entityType:'OfficeRecordLink',entityId:link.id,details:{parentType:input.parent.type,parentId:input.parent.id,kind:input.kind,recordId:input.recordId}}});return link;
},{isolationLevel:'Serializable'});}catch(e){const code=e&&typeof e==='object'&&'code'in e?e.code:null;if((code==='P2034'||code==='P2002')&&attempt<2)continue;if(code==='P2034'||code==='P2002')throw new LinkError('تداخل ثبت هم‌زمان؛ دوباره تلاش کنید.',409);throw e;}}throw new LinkError('تداخل ثبت.',409);}

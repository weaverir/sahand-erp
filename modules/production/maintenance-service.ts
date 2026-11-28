import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { MaintenanceError, MAINTENANCE_VIEW, MAINTENANCE_REQUEST, MAINTENANCE_WORK, MAINTENANCE_RELEASE, maintenancePermission, maintenanceTransition, parseMaintenanceCommand, type parseMaintenanceQuery } from "./maintenance-policy";
const VIEW = "production.work_order.view";
const ticketSelect = { id:true, machineId:true, kind:true, status:true, revision:true, requestedByUserId:true, technicianUserId:true, createdAt:true, updatedAt:true, closedAt:true, machine:{select:{id:true,code:true,name:true,status:true}}, requester:{select:{fullName:true}}, technician:{select:{fullName:true}} } as const;
function fail(message: string, statusCode = 409): never { throw new MaintenanceError(message, statusCode); }
async function allowed(tx: Prisma.TransactionClient, actor: string, permission: string) { const g = await checkPermission({userId:actor,permission},tx); return g.allowed && g.scopes.includes("ALL"); }
async function requireGrant(tx: Prisma.TransactionClient, actor: string, permission: string) { if (!await allowed(tx,actor,permission)) fail("مجوز سراسری لازم است.",403); }
async function transaction<T>(action: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let n=0;n<3;n++) {
    try { return await prisma.$transaction(action,{isolationLevel:"Serializable",timeout:20000}); }
    catch(e) { const code = e && typeof e === "object" && "code" in e ? e.code : null; if (code === "P2034" && n<2) continue; if (code === "P2034" || code === "P2002") fail("ثبت هم‌زمان؛ اطلاعات را دوباره دریافت کنید."); throw e; }
  }
  return fail("ثبت پرونده ممکن نشد.");
}
async function event(tx: Prisma.TransactionClient, data: {ticketId:string;revision:number;actorUserId:string;action:string;note:string;status:string;machineId:string}) {
  const {ticketId,revision,actorUserId,action,note,status,machineId}=data;
  await tx.productionMaintenanceEvent.create({data:{ticketId,revision,actorUserId,action,note}});
  await tx.auditLog.create({data:{actorUserId,entityType:"ProductionMaintenanceTicket",entityId:ticketId,action:`PRODUCTION_MAINTENANCE_${action}`,details:{revision,note,status,machineId}}});
}
export async function actMaintenance(actor: string, raw: unknown) {
  const input = parseMaintenanceCommand(raw);
  return transaction(async tx => {
    await requireGrant(tx,actor,VIEW); await requireGrant(tx,actor,MAINTENANCE_VIEW); await requireGrant(tx,actor,maintenancePermission(input.action));
    if (input.action === "REQUEST") {
      const machine = await tx.productionMachine.findUnique({where:{id:input.machineId},select:{id:true,status:true}});
      if (!machine) fail("دستگاه پیدا نشد.",404);
      if (machine.status === "INACTIVE") fail("دستگاه غیرفعال از این گردش قابل فعال‌سازی نیست.");
      if (await tx.productionMaintenanceTicket.findFirst({where:{machineId:machine.id,status:{not:"CLOSED"}},select:{id:true}})) fail("برای دستگاه پرونده باز وجود دارد.");
      // Write the same machine row used by the existing allocation/APS/custody gates.
      const changed=await tx.productionMachine.updateMany({where:{id:machine.id,status:machine.status},data:{status:"MAINTENANCE"}});
      if(changed.count!==1)fail("وضعیت دستگاه تغییر کرده است.");
      const ticket=await tx.productionMaintenanceTicket.create({data:{machineId:machine.id,kind:input.kind,requestedByUserId:actor},select:{id:true,revision:true,status:true}});
      await event(tx,{ticketId:ticket.id,revision:ticket.revision,actorUserId:actor,action:input.action,note:input.note,status:ticket.status,machineId:machine.id});
      return ticket;
    }
    const ticket=await tx.productionMaintenanceTicket.findUnique({where:{id:input.ticketId},select:ticketSelect});
    if(!ticket)fail("پرونده پیدا نشد.",404);
    if(ticket.machine.status!=="MAINTENANCE")fail("وضعیت دستگاه با پرونده تعمیر سازگار نیست.");
    const review=maintenancePermission(input.action)===MAINTENANCE_RELEASE;
    const participated=review && !!await tx.productionMaintenanceEvent.findFirst({where:{ticketId:ticket.id,actorUserId:actor,action:{in:["REQUEST","START","COMPLETE"]}},select:{id:true}});
    const next=maintenanceTransition(ticket,input,actor,participated);
    const revision=ticket.revision+1;
    const changed=await tx.productionMaintenanceTicket.updateMany({where:{id:ticket.id,status:ticket.status,revision:ticket.revision},data:{...next,revision,closedAt:next.status==="CLOSED"?new Date():null}});
    if(changed.count!==1)fail("پرونده هم‌زمان تغییر کرده است.");
    if(next.status==="CLOSED") {
      const machine=await tx.productionMachine.updateMany({where:{id:ticket.machineId,status:"MAINTENANCE"},data:{status:"ACTIVE"}});
      if(machine.count!==1)fail("وضعیت دستگاه تغییر کرده است.");
    }
    await event(tx,{ticketId:ticket.id,revision,actorUserId:actor,action:input.action,note:input.note,status:next.status,machineId:ticket.machineId});
    return {id:ticket.id,revision,status:next.status};
  });
}
const eventSelect = {id:true,revision:true,action:true,note:true,createdAt:true,actor:{select:{fullName:true}}} as const;
export async function readMaintenance(actor: string, query: ReturnType<typeof parseMaintenanceQuery>) {
  return prisma.$transaction(async tx=>{
    await requireGrant(tx,actor,VIEW); await requireGrant(tx,actor,MAINTENANCE_VIEW);
    const [request,work,release]=await Promise.all([MAINTENANCE_REQUEST,MAINTENANCE_WORK,MAINTENANCE_RELEASE].map(p=>allowed(tx,actor,p)));
    const where: Prisma.ProductionMaintenanceTicketWhereInput={...(query.machineId?{machineId:query.machineId}:{}),...(query.status==="ALL"?{}:query.status==="OPEN_CASES"?{status:{not:"CLOSED"}}:{status:query.status})};
    const [machines,rows]=await Promise.all([
      tx.productionMachine.findMany({orderBy:{code:"asc"},take:251,select:{id:true,code:true,name:true,status:true,maintenanceTickets:{where:{status:{not:"CLOSED"}},select:{id:true},take:2}}}),
      tx.productionMaintenanceTicket.findMany({where,orderBy:[{createdAt:"desc"},{id:"asc"}],skip:(query.page-1)*30,take:31,select:ticketSelect}),
    ]);
    if(machines.length>250)fail("بیش از ۲۵۰ دستگاه ثبت شده است؛ صفحه‌بندی دستگاه‌ها باید توسعه یابد.",422);
    if(machines.some(m=>m.maintenanceTickets.length>1))fail("پرونده‌های باز دستگاه ناسازگارند.");
    const selected=query.ticketId?await tx.productionMaintenanceTicket.findUnique({where:{id:query.ticketId},select:ticketSelect}):null;
    if(query.ticketId&&!selected)fail("پرونده پیدا نشد.",404);
    const events=selected?await tx.productionMaintenanceEvent.findMany({where:{ticketId:selected.id},orderBy:{revision:"desc"},skip:(query.eventPage-1)*30,take:31,select:eventSelect}):[];
    const serialize=(r:typeof rows[number])=>({...r,createdAt:r.createdAt.toISOString(),updatedAt:r.updatedAt.toISOString(),closedAt:r.closedAt?.toISOString()??null});
    return {grants:{request,work,release},actor,machines:machines.map(m=>({id:m.id,code:m.code,name:m.name,status:m.status,openTicketId:m.maintenanceTickets[0]?.id??null})),tickets:rows.slice(0,30).map(serialize),hasNext:rows.length>30,selected:selected?serialize(selected):null,events:events.slice(0,30).map(e=>({...e,createdAt:e.createdAt.toISOString()})),hasNextEvents:events.length>30};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}

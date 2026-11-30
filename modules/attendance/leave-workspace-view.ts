/** Presentation only: saved approval steps are the source of truth, never the current job title. */
export type LeaveStepView = { stepOrder: number; requiredRole: string; decision: string | null; decidedAt?: string | null; note?: string | null };
export type LeaveWorkspaceRow = {
  id: string; employee: string; unit: string; status: string; startAt: string; endAt: string;
  leaveTypeKey: string; requestedMinutes: number; approvalSteps: LeaveStepView[];
  canDecide: boolean; reason?: string | null;
  earlyReturn?: { status: string; returnedAt: string; originalEndAt: string; refundedMinutes?: number; usedMinutes?: number } | null;
};
export type LeaveFlow = 'production' | 'office' | 'unknown';
export type LeaveFilter = { query: string; flow: 'all' | LeaveFlow; status: string; unit: string; mine: boolean };
export const emptyLeaveFilter: LeaveFilter = { query: '', flow: 'all', status: 'all', unit: '', mine: false };
export const leaveRoleLabels: Record<string,string> = { SECTION_SUPERVISOR:'مسئول مستقیم تولید', PRODUCTION_MANAGER:'مدیر تولید', HR_MANAGER:'مدیر منابع انسانی', CEO_OR_DEPUTY:'مدیرعامل / قائم‌مقام' };
export const leaveStatusLabels: Record<string,string> = { PENDING:'در انتظار', PARTIALLY_APPROVED:'تأیید مرحله‌ای', APPROVED:'تأیید نهایی', REJECTED:'ردشده', CANCELLED:'لغوشده', DRAFT:'پیش‌نویس' };
const types: Record<string,string> = {annual:'استحقاقی',hourly:'ساعتی',unpaid:'بدون حقوق',sick:'استعلاجی',maternity:'زایمان',marriage:'ازدواج',bereavement:'فوت بستگان'};
export const leaveTypeLabel = (key:string) => types[key.toLowerCase()] ?? key;
export const leaveFlowLabel = (flow:LeaveFlow) => ({production:'مسیر تولید',office:'مسیر اداری',unknown:'مسیر نامشخص'})[flow];
export const isOpenLeave = (status:string) => status==='PENDING'||status==='PARTIALLY_APPROVED';
export function leaveFlow(steps:readonly LeaveStepView[]):LeaveFlow {
  const ordered=[...steps].sort((a,b)=>a.stepOrder-b.stepOrder);
  if(ordered.length!==2||ordered[0].stepOrder!==1||ordered[1].stepOrder!==2)return 'unknown';
  const signature=ordered.map(s=>s.requiredRole).join('/');
  return signature==='SECTION_SUPERVISOR/PRODUCTION_MANAGER'?'production':signature==='HR_MANAGER/CEO_OR_DEPUTY'?'office':'unknown';
}
export type LeaveStepState = "approved" | "rejected" | "current" | "waiting" | "stopped" | "unknown";
export function leaveTimeline(status:string,steps:readonly LeaveStepView[]): (LeaveStepView & {state:LeaveStepState})[] {
  const ordered=[...steps].sort((a,b)=>a.stepOrder-b.stepOrder);
  const next=isOpenLeave(status)&&!ordered.some(s=>s.decision!==null&&s.decision!=='APPROVED')?ordered.find(s=>s.decision===null):undefined;
  return ordered.map(s=>({...s,state:s.decision==='APPROVED'?'approved':s.decision==='REJECTED'?'rejected':s.decision!==null?'unknown':!isOpenLeave(status)?'stopped':s===next?'current':'waiting'}));
}
export function currentLeaveAction(row:LeaveWorkspaceRow) {
  if(!row.canDecide)return undefined;
  return leaveTimeline(row.status,row.approvalSteps).find(s=>s.state==='current');
}
function normalize(value:string){return value.normalize('NFKC').replace(/ي|ى/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\u200d]/g,' ').replace(/\s+/g,' ').trim().toLowerCase();}
export function leaveWorkspaceView(rows:readonly LeaveWorkspaceRow[],filter:LeaveFilter) {
  const unique=[...new Map(rows.map(row=>[row.id,row])).values()];
  const counts={all:unique.length,open:0,approved:0,rejected:0,other:0,mine:0,production:0,office:0,unknown:0};
  for(const row of unique){
    if(isOpenLeave(row.status))counts.open++;else if(row.status==='APPROVED')counts.approved++;else if(row.status==='REJECTED')counts.rejected++;else counts.other++;
    if(currentLeaveAction(row))counts.mine++;
    counts[leaveFlow(row.approvalSteps)]++;
  }
  const q=normalize(filter.query);
  const filtered=unique.filter(row=>(!q||normalize(`${row.employee} ${row.unit} ${leaveTypeLabel(row.leaveTypeKey)}`).includes(q))&&(!filter.unit||row.unit===filter.unit)&&(filter.flow==='all'||leaveFlow(row.approvalSteps)===filter.flow)&&(filter.status==='all'||(filter.status==='open'?isOpenLeave(row.status):row.status===filter.status))&&(!filter.mine||!!currentLeaveAction(row)));
  return {counts,rows:filtered,units:[...new Set(unique.map(row=>row.unit).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fa'))};
}

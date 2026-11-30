import type { buildMonthlyFinalCandidate } from "./monthly-final-candidate";
import type { buildUnifiedMonthlyPreview } from "./monthly-work-unified-preview";

type Candidate = ReturnType<typeof buildMonthlyFinalCandidate>;
type Unified = ReturnType<typeof buildUnifiedMonthlyPreview>;
export const candidateBlockerLabels: Record<string,string> = {
  PERIOD_NOT_ELAPSED:"دوره یا شیفت هنوز پایان نیافته است", UNRESOLVED_EVIDENCE:"شواهد یا تصمیمات نیازمند بررسی", ALLOCATION_UNRESOLVED_OR_FRACTIONAL:"تعیین تکلیف ناقص یا باقی‌مانده کمتر از دقیقه", QUANTITY_ONLY_NIGHT_ALLOCATION:"بازه شب‌کاری در تصمیم بدون شیفت مشخص نیست", OVERTIME_PENDING:"اضافه‌کاری تعیین تکلیف نشده", UNCLASSIFIED_OUTSIDE:"حضور خارج شیفت فاقد طبقه‌بندی نهایی", QUANTITY_ONLY_ORDINARY_NIGHT:"بازه شب‌کاری در تصمیم عادی مشخص نیست", ORIGIN_CIVIL_MISMATCH:"اختلاف مرز دوره بین تاریخ کاری و تاریخ واقعی", CROSS_PERIOD_OUTSIDE_DUTY:"حضور خارج شیفت در مرز دو ماه نیازمند تعیین تکلیف است",
};
const natural = (x:unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const object = (x:unknown):Record<string,unknown> => {if(!x||typeof x!=="object"||Array.isArray(x))throw Error("Invalid candidate");return x as Record<string,unknown>;};
const kinds = ["FRIDAY","OFFICIAL_HOLIDAY","REST_DAY"] as const;
export function parseFinalCandidate(raw:unknown,summary:Unified):Candidate {
  const c=object(raw), t=object(c.totals), s=object(c.special);
  if(c.schemaVersion!==1||c.previewOnly!==true||c.payrollIntegrated!==false||c.asOf!==summary.asOf||!natural(c.approvedOvertime)||!Array.isArray(c.blockers)||new Set(c.blockers).size!==c.blockers.length||!c.blockers.every(b=>typeof b==="string"&&Object.hasOwn(candidateBlockerLabels,b)))throw Error("Invalid candidate");
  const keys=["paidPresence","netWork","actualNightNetWork","allocatedRegular","allocatedOvertime","allocatedRejected","specialApproved","specialRejected","specialPending","specialApprovedNightNet","unclassifiedOutside"] as const;
  if(!keys.every(k=>natural(t[k])))throw Error("Invalid totals");
  const v=t as Candidate["totals"];
  for(const kind of kinds){const b=object(s[kind]);if(!["approved","rejected","pending","approvedNet","approvedNightNet"].every(k=>natural(b[k])))throw Error("Invalid special totals");const a=b as Candidate["special"][typeof kind];if(a.approvedNightNet>a.approvedNet||a.approvedNet>a.approved||a.pending!==summary.specialPending[kind]||a.approved+a.rejected+a.pending>summary.civil[kind].outsideDutyPresence)throw Error("Invalid special capacity");}
  const special=s as Candidate["special"];
  const carry=c.carryRegular===undefined?{approved:0,rejected:0,pending:0,approvedNet:0,approvedNightNet:0}:object(c.carryRegular);
  if(!["approved","rejected","pending","approvedNet","approvedNightNet"].every(k=>natural(carry[k])) )throw Error("Invalid carry");
  const cr=carry as Candidate["special"]["FRIDAY"];
  if(cr.approvedNightNet>cr.approvedNet||cr.approvedNet>cr.approved||cr.pending!==(summary.carryRegularPending??0)||cr.approved+cr.rejected+cr.pending>summary.civil.REGULAR.outsideDutyPresence)throw Error("Invalid carry capacity");
  const sum=(k:keyof Candidate["special"]["FRIDAY"])=>kinds.reduce((n,kind)=>n+special[kind][k],0);
  const civil=(k:keyof Unified["civil"]["REGULAR"])=>Object.values(summary.civil).reduce((n,b)=>n+b[k],0);
  if(v.specialApproved!==sum("approved")||v.specialRejected!==sum("rejected")||v.specialPending!==sum("pending")||v.specialApprovedNightNet!==sum("approvedNightNet")||v.paidPresence!==civil("paidPresence")||v.netWork!==civil("netWork")||v.actualNightNetWork!==civil("nightNetWork")||v.allocatedRegular!==civil("allocatedRegular")||v.allocatedOvertime!==civil("allocatedOvertime")||v.allocatedRejected!==civil("allocatedRejected")||c.approvedOvertime!==summary.ordinary.approved+v.allocatedOvertime+v.specialApproved+cr.approved||v.unclassifiedOutside!==civil("outsideDutyPresence")-civil("allocatedRegular")-civil("allocatedOvertime")-civil("allocatedRejected")-civil("allocationPending")-civil("allocationUnresolved")-civil("allocationRemainder")-summary.origin.compensated-summary.ordinary.approved-summary.ordinary.rejected-summary.ordinary.pending-v.specialApproved-v.specialRejected-v.specialPending-cr.approved-cr.rejected-cr.pending)throw Error("Invalid conservation");
  const knownNight=Object.values(summary.quantityNightExact??{}).reduce<number>((n,value)=>n+(value??0),0)+v.specialApprovedNightNet+cr.approvedNightNet;
  if(!natural(knownNight)||knownNight>v.actualNightNetWork)throw Error("Night double count");
  const ordinaryNight=summary.quantityNightAmbiguity?.ordinary??(summary.ordinary.approved>0&&summary.civil.REGULAR.nightNetWork>0);
  const allocationNight=summary.quantityNightAmbiguity?.allocation??Object.values(summary.civil).some(b=>b.nightNetWork>0&&(b.allocatedRegular>0||b.allocatedOvertime>0));
  if(ordinaryNight!==c.blockers.includes("QUANTITY_ONLY_ORDINARY_NIGHT")||allocationNight!==c.blockers.includes("QUANTITY_ONLY_NIGHT_ALLOCATION"))throw Error("Invalid night blockers");
  if(c.boundary!==undefined){
    const b=object(c.boundary);
    if(!["incomingDuty","outgoingDuty","incomingOutside","outgoingOutside","originDuty","civilDuty"].every(k=>natural(b[k]))||typeof b.verified!=="boolean")throw Error("Invalid boundary");
    const v=b as NonNullable<Candidate["boundary"]>;
    const mismatch=!v.verified||v.originDuty!==summary.origin.inShiftPresence||v.civilDuty!==civil("inDutyPresence")||v.originDuty-v.outgoingDuty+v.incomingDuty!==v.civilDuty;
    if(cr.approved+cr.rejected>(v.incomingResolved??0)||cr.pending>v.incomingOutside-(v.incomingResolved??0)||!natural(v.incomingResolved??0)||!natural(v.outgoingResolved??0)||(v.incomingResolved??0)>v.incomingOutside||(v.outgoingResolved??0)>v.outgoingOutside||mismatch!==c.blockers.includes("ORIGIN_CIVIL_MISMATCH")||(v.incomingOutside!==(v.incomingResolved??0)||v.outgoingOutside!==(v.outgoingResolved??0))!==c.blockers.includes("CROSS_PERIOD_OUTSIDE_DUTY"))throw Error("Invalid boundary blockers");
  }else if(c.carryRegular!==undefined||(summary.carryRegularPending??0)>0||(summary.origin.inShiftPresence!==civil("inDutyPresence"))!==c.blockers.includes("ORIGIN_CIVIL_MISMATCH")||c.blockers.includes("CROSS_PERIOD_OUTSIDE_DUTY"))throw Error("Missing boundary evidence");
  return c as Candidate;
}
/** Preview CSV only. Scope values get a fixed text prefix to prevent formula execution. */
export function finalCandidateCsv(c:Candidate,s:Unified,scope?:{employeeUserId:string;periodId:string;fullName:string;personnelCode:string|null;firstDate:string;lastDate:string}):string {
  const rows:(string|number)[][]=[["گزارش پیش‌نمایش - غیرقطعی","میلی‌ثانیه"],["زمان محاسبه",c.asOf],...(scope?[["کارمند",`نام: ${scope.fullName}`],["کد پرسنلی",`کد: ${scope.personnelCode??"—"}`],["شناسه کارمند",`ID: ${scope.employeeUserId}`],["شناسه دوره",`ID: ${scope.periodId}`],["اولین تاریخ گزارش (میلادی)",scope.firstDate],["آخرین تاریخ گزارش (میلادی)",scope.lastDate]]:[]),["موظفی",s.origin.required],["مرخصی",s.origin.approvedLeave],["جبران کسری",s.origin.compensated],["کسری باقی‌مانده",s.origin.remainingDeficit],["حضور واقعی",c.totals.paidPresence],["کار خالص",c.totals.netWork],["شب‌کاری واقعی",c.totals.actualNightNetWork],...(s.quantityNightExact?[["شب‌کاری خالص اضافه‌کاری عادی با مقدار قطعی",s.quantityNightExact.ordinary??"نامشخص"],["شب‌کاری خالص کار عادی بدون شیفت با مقدار قطعی",s.quantityNightExact.allocatedRegular??"نامشخص"],["شب‌کاری خالص اضافه‌کاری بدون شیفت با مقدار قطعی",s.quantityNightExact.allocatedOvertime??"نامشخص"]]:[]),["اضافه‌کاری عادی تأییدشده",s.ordinary.approved],["اضافه‌کاری بدون شیفت تأییدشده",c.totals.allocatedOvertime],["اضافه‌کاری ویژه تأییدشده",c.totals.specialApproved],["شب‌کاری خالص در بازه ویژه تأییدشده",c.totals.specialApprovedNightNet],... (c.carryRegular?[["اضافه‌کاری عادی انتقالی تأییدشده",c.carryRegular.approved],["مازاد عادی انتقالی ردشده",c.carryRegular.rejected],["مازاد عادی انتقالی بلاتکلیف",c.carryRegular.pending]]:[]),["جمع اضافه‌کاری دارای تصمیم معتبر",c.approvedOvertime],["حضور خارج شیفت بدون طبقه‌بندی",c.totals.unclassifiedOutside],...(c.boundary?[["حضور داخل شیفت از مبدأ قبل",c.boundary.incomingDuty],["حضور داخل شیفت خارج از ماه مبدأ",c.boundary.outgoingDuty],["حضور خارج شیفت از مبدأ قبل",c.boundary.incomingOutside],["حضور خارج شیفت خارج از ماه مبدأ",c.boundary.outgoingOutside],["مازاد ورودی تعیین تکلیف‌شده",c.boundary.incomingResolved??0],["مازاد خروجی تعیین تکلیف‌شده در ماه مقصد",c.boundary.outgoingResolved??0]]:[]),...c.blockers.map(b=>[candidateBlockerLabels[b]??"نیازمند بررسی",""])];
  return "\uFEFF"+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
}

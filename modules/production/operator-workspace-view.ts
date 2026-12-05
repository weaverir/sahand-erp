// Display-only guidance. The API remains the authority for all operations.
export type PackGuideInput = {
  current: {status:string} | null; isOperator:boolean; isSupervisor:boolean; isSender:boolean;
  peerAssignmentId:string|null; canSend:boolean; nextStep:unknown; assignments:readonly unknown[];
  blockedReason:string|null; completed:boolean; quality?:{state:string}|null;
};
export function packGuide(s:PackGuideInput): {title:string; detail:string; tone:"ready"|"wait"|"done"} {
  if(s.completed) return {title:"مسیر تولید تکمیل شده",detail:"تکمیل ایستگاه‌ها به معنی رسید قطعی محصول به انبار نیست.",tone:"done"};
  const state=s.current?.status;
  if(state==="OFFERED") return s.isOperator ? {title:"پک را تحویل بگیر",detail:"مقدار ورودی را فیزیکی کنترل کن و سپس دریافت را تأیید کن.",tone:"ready"} : {title:"منتظر دریافت مقصد",detail:"تا تأیید دریافت، انتقال کامل نشده است.",tone:"wait"};
  if(state==="ACCEPTED" && s.isOperator) return {title:"خروجی کار را ثبت کن",detail:"سالم و ضایعات واقعی را پس از اتمام کار وارد کن.",tone:"ready"};
  if(state==="SUBMITTED") {
    if(s.quality?.state==="PENDING" || s.quality?.state==="HELD") return {title:"منتظر کنترل کیفیت",detail:"بازرسی لازم است؛ تأیید مقدار فعلاً مسدود است.",tone:"wait"};
    if(s.isSupervisor || s.peerAssignmentId) return {title:"خروجی را مستقل بررسی کن",detail:"شمارش واقعی را بررسی کن؛ این تأیید به معنی تحویل پک نیست.",tone:"ready"};
    return {title:"منتظر بررسی خروجی",detail:"گزارش مصرف و مانده مواد را نیز طبق فرایند تکمیل کن.",tone:"wait"};
  }
  if(s.blockedReason) return {title:"اقدام بعدی مسدود است",detail:s.blockedReason,tone:"wait"};
  if(s.canSend && s.nextStep) return s.assignments.length ? {title:state==="VERIFIED"?"پک را به ایستگاه بعد بفرست":"پک را به اولین ایستگاه بفرست",detail:"مقصد را انتخاب کن؛ همان QR باقی می‌ماند.",tone:"ready"} : {title:"مقصد قابل انتخاب نیست",detail:"مسئول شیفت باید تخصیص دستگاه و اپراتور را بررسی کند.",tone:"wait"};
  return {title:"در انتظار اقدام مسئول مربوطه",detail:"وضعیت را تازه‌سازی کن؛ هیچ انتقالی خودکار ثبت نمی‌شود.",tone:"wait"};
}
export function materialReportLabel(status:string|null|undefined) {
  switch(status){case "SUBMITTED":return "منتظر تأیید";case "VERIFIED":return "تأییدشده";case "REJECTED":return "نیازمند اصلاح";case null:case undefined:return "بدون گزارش";default:return "وضعیت نامشخص";}
}
const unitNames:Record<string,string>={PIECE:"عدد",METER:"متر",KILOGRAM:"کیلوگرم",GRAM:"گرم",LITER:"لیتر",BOX:"جعبه",ROLL:"رول",SET:"ست"};
export function operatorUnit(unit:string){return unitNames[unit]??unit;}

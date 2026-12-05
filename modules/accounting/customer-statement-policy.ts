import {SettlementError,parseSettlementPage,tehranToday,type summarizeSettlement} from "./quotation-settlement-policy";
export const STATEMENT_VIEW="accounting.customer_statement.view";
export const STATEMENT_PRINT="accounting.customer_statement.print";
export const STATEMENT_LIMIT=250;
const bad=():never=>{throw new SettlementError("فیلتر صورتحساب نامعتبر است.",400);};
export function customerStatementId(value:unknown){if(typeof value!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(value))return bad();return value;}
export function parseCustomerDirectory(raw:Record<string,string|string[]|undefined>){
  const {q,...rest}=raw;const query=q??"";
  if(typeof query!=="string"||query.length>100||/[\x00-\x1f\x7f]/.test(query))return bad();
  return {q:query.trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)),page:parseSettlementPage(rest)};
}
function validDay(value:unknown){
  if(typeof value!=="string"||!/^20\d\d-\d\d-\d\d$/.test(value)||value<"2023-01-01")return bad();
  const date=new Date(value+"T00:00:00Z");if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)return bad();return value;
}
export function parseStatementRange(raw:Record<string,string|string[]|undefined>,now=new Date()){
  if(Object.keys(raw).some(k=>!["mode","from","to"].includes(k)))return bad();
  const mode=raw.mode??"all";
  if(mode==="all"&&(raw.from===undefined||raw.from==="")&&(raw.to===undefined||raw.to===""))return {mode:"all" as const,from:"",to:"",start:null,end:null};
  if(mode!=="range")return bad();
  const from=validDay(raw.from),to=validDay(raw.to);if(from>to||to>tehranToday(now))return bad();
  const start=new Date(`${from}T00:00:00+03:30`),end=new Date(new Date(`${to}T00:00:00+03:30`).getTime()+86400000);
  return {mode:"range" as const,from,to,start,end};
}
export type StatementRange=ReturnType<typeof parseStatementRange>;
export const statementMetrics=[
  ["grossTotal","جمع ناخالص کالاها"],["discountTotal","جمع تخفیف"],["netTotal","جمع خالص کالاها"],["vatAmount","مالیات ارزش افزوده"],["total","جمع فاکتورهای نهایی"],["collected","وصول نقدی تأییدشده"],["pendingBank","واریز نیازمند تأیید"],["pendingCheque","چک در انتظار وصول"],["transferred","چک واگذارشده"],["transferredCleared","وصول نزد گیرنده (غیرنقدی)"],["registered","پوشش معتبر"],["remaining","مانده بدون پوشش"],["bounced","سابقه مبلغ چک برگشتی"],
] as const;
export type MetricsKey=typeof statementMetrics[number][0];
type Totals=ReturnType<typeof summarizeSettlement>;
export function aggregateStatements(rows:readonly {id:string;pricing:{grossTotal:string;discountTotal:string;netTotal:string;vatAmount:string;total:string};totals:Totals}[]){
  if(rows.length>STATEMENT_LIMIT||new Set(rows.map(r=>r.id)).size!==rows.length)throw new SettlementError("تعداد یا هویت اسناد گزارش نامعتبر است.",409);
  const totals=Object.fromEntries(statementMetrics.map(([key])=>[key,"0"])) as Record<MetricsKey,string>;
  for(const row of rows){
    const values={...row.totals,...row.pricing};
    if(row.pricing.total!==row.totals.total)throw new SettlementError("مبالغ سند و پرونده ناسازگار است.",409);
    for(const [key] of statementMetrics){const value=values[key];if(!/^\d+$/.test(value))throw new SettlementError("مبلغ گزارش نامعتبر است.",409);totals[key]=(BigInt(totals[key])+BigInt(value)).toString();}
  }
  return totals;
}

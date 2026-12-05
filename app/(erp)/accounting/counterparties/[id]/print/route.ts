import {requirePagePermission} from "@/modules/permissions/page-access";
import {STATEMENT_VIEW} from "@/modules/accounting/customer-statement-policy";
import {SettlementError} from "@/modules/accounting/quotation-settlement-policy";
import {readCustomerStatement} from "@/modules/accounting/customer-statement-service";
import {renderCustomerStatement} from "@/modules/accounting/customer-statement-print";
const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store, max-age=0","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  const user=await requirePagePermission(STATEMENT_VIEW);
  try{const raw:Record<string,string|string[]|undefined>={};for(const [key,value] of new URL(request.url).searchParams){if(!["mode","from","to"].includes(key)||Object.hasOwn(raw,key))throw new SettlementError("فیلتر نامعتبر است.",400);raw[key]=value;}const data=await readCustomerStatement(user.id,(await params).id,raw,true);return new Response(renderCustomerStatement(data),{headers});}
  catch(e){return new Response(e instanceof SettlementError?e.message:"گزارش در دسترس نیست.",{status:e instanceof SettlementError?e.statusCode:500,headers:{...headers,"Content-Type":"text/plain; charset=utf-8"}});}
}

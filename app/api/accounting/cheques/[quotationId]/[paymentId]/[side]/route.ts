import {NextRequest} from "next/server";
import {authenticateRequest} from "@/modules/auth/auth.middleware";
import {authExceptionResponse} from "@/modules/auth/api-error-response";
import {readChequeImage} from "@/modules/accounting/quotation-settlement-service";
import {SettlementError} from "@/modules/accounting/quotation-settlement-policy";
const headers={"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; sandbox","Referrer-Policy":"no-referrer"};
export async function GET(request:NextRequest,{params}:{params:Promise<{quotationId:string;paymentId:string;side:string}>}){
 try{const user=await authenticateRequest(request),p=await params;const image=await readChequeImage(user.id,p.quotationId,p.paymentId,p.side);return new Response(new Uint8Array(image.content),{headers:{...headers,"Content-Type":image.mime,"Content-Disposition":"inline"}});}
 catch(error){if(error instanceof SettlementError)return new Response(error.message,{status:error.statusCode,headers:{...headers,"Content-Type":"text/plain; charset=utf-8"}});const response=authExceptionResponse(error,"دریافت تصویر ناموفق بود.");for(const [key,value] of Object.entries(headers))response.headers.set(key,value);return response;}
}

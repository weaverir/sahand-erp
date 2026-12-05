import { requirePagePermission } from "@/modules/permissions/page-access";
import { QUOTE_VIEW, QuotationError } from "@/modules/sales/quotation-pricing-policy";
import { SettlementError } from "@/modules/accounting/quotation-settlement-policy";
import { readFinalInvoice } from "@/modules/sales/final-invoice-service";
import { renderQuotationPrint } from "@/modules/sales/quotation-print";
const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store, max-age=0","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
  const user=await requirePagePermission(QUOTE_VIEW);
  try{const {id}=await params;const r=await readFinalInvoice(user.id,id,true);if(!r.invoice)throw new QuotationError("سند صادر نشده است.",409);return new Response(renderQuotationPrint({...r.doc,quoteNumber:r.quoteNumber,status:"SENT",revision:r.revision},r.invoice),{headers});}
  catch(error){return new Response("نسخه چاپی در دسترس نیست.",{status:error instanceof QuotationError||error instanceof SettlementError?error.statusCode:500,headers:{...headers,"Content-Type":"text/plain; charset=utf-8"}});}
}

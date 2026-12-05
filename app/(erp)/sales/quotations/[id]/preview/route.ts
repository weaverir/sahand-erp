import { requirePagePermission } from "@/modules/permissions/page-access";
import { QUOTE_VIEW, QuotationError } from "@/modules/sales/quotation-pricing-policy";
import { readQuotationDocument } from "@/modules/sales/quotation-document-service";
import { renderQuotationPrint } from "@/modules/sales/quotation-print";
const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store, max-age=0","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}) {
  const user=await requirePagePermission(QUOTE_VIEW);
  try{const {id}=await params;const doc=await readQuotationDocument(user.id,id,"preview");return new Response(renderQuotationPrint(doc,undefined,true),{headers});}
  catch(error){return new Response("نسخه پیشنهادی در دسترس نیست.",{status:error instanceof QuotationError?error.statusCode:500,headers:{...headers,"Content-Type":"text/plain; charset=utf-8"}});}
}

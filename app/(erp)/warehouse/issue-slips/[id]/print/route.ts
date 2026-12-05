import {requirePagePermission} from '@/modules/permissions/page-access';
import {ISSUE_READ,IssueError} from '@/modules/warehouse/issue-slip-policy';
import {readIssueSlipForPrint} from '@/modules/warehouse/issue-slip-service';
import {renderIssueSlip} from '@/modules/warehouse/issue-slip-print';
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store, max-age=0','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){const user=await requirePagePermission(ISSUE_READ[0]);try{return new Response(renderIssueSlip(await readIssueSlipForPrint(user.id,(await params).id)),{headers});}catch(e){return new Response('نسخه چاپی در دسترس نیست.',{status:e instanceof IssueError?e.statusCode:500,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});}}

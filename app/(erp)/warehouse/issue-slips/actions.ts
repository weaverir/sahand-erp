'use server';
import {revalidatePath} from 'next/cache';
import {requirePagePermission} from '@/modules/permissions/page-access';
import {ISSUE_READ,ISSUE_PATH,IssueError} from '@/modules/warehouse/issue-slip-policy';
import {lookupIssueItem,createIssueSlip,decideIssueSlip} from '@/modules/warehouse/issue-slip-service';
const message=(e:unknown)=>e instanceof IssueError?e.message:'عملیات فیش ناموفق بود. وضعیت را دوباره بررسی کنید.';
export async function scanIssueAction(code:unknown){const user=await requirePagePermission(ISSUE_READ[0]);try{return {data:await lookupIssueItem(user.id,code),error:null};}catch(e){return {data:null,error:message(e)};}}
export async function createIssueAction(raw:unknown){const user=await requirePagePermission(ISSUE_READ[0]);let id:string;try{id=(await createIssueSlip(user.id,raw)).id;}catch(e){return {id:null,error:message(e)};}revalidatePath(ISSUE_PATH);return {id,error:null};}
export async function decideIssueAction(raw:unknown){const user=await requirePagePermission(ISSUE_READ[0]);let id:string;try{id=(await decideIssueSlip(user.id,raw)).id;}catch(e){return {id:null,error:message(e)};}revalidatePath(ISSUE_PATH);revalidatePath('/warehouse/stock');revalidatePath('/warehouse/movements');return {id,error:null};}

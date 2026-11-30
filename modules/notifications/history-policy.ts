import { NotificationError } from './policy';

// A history event is immutable source evidence, not a pending action or delivery receipt.
export const HISTORY_CATEGORIES = ['letters', 'tasks', 'leave'] as const;
export type HistoryCategory = typeof HISTORY_CATEGORIES[number];
export const HISTORY_LIMIT = 30;
export type HistoryCursor = { at: string; id: string };
export type HistoryQuery = { category: HistoryCategory; cursor: HistoryCursor | null };
export type HistoryItem = { id: string; key: string; category: HistoryCategory; title: string; at: string; href: string; read: boolean };
export type HistoryPage = { category: HistoryCategory; items: HistoryItem[]; next: HistoryCursor | null };
export const HISTORY_PATHS: Record<HistoryCategory,string> = { letters: '/correspondence', tasks: '/tasks', leave: '/attendance/leave' };
export const LETTER_ACTION_LABELS = { SENT: 'نامه برای شما ارسال شد', FORWARDED: 'نامه به شما ارجاع شد', REFERRED: 'نامه به شما پاراف شد', PARALLEL_REFERRED: 'پاراف موازی برای شما ثبت شد', RETURNED: 'پاسخ نامه برای بررسی به شما بازگشت', REVISION_REQUESTED: 'نامه برای اصلاح به شما بازگشت', REVISION_SUBMITTED: 'نسخه اصلاح‌شده نامه برای شما ارسال شد', REPLIED: 'پاسخ نهایی نامه ثبت شد', REJECTED: 'نامه شما رد شد', CLOSED: 'نامه شما مختومه شد', REFERRAL_REPLIED: 'پاسخ نهایی پاراف ثبت شد', REFERRAL_INTERIM_REPLIED: 'پاسخ موقت پاراف ثبت شد', WORKFLOW_STAGE_COMPLETED: 'مرحله گردش نامه تکمیل شد', REFERRAL_CANCELLED: 'پاراف الزامی شما لغو شد', WORKFLOW_GROUP_REJECTED: 'گروه موازی تحت هماهنگی شما رد شد' } as const;
export const TASK_ACTION_LABELS = { CREATE: 'وظیفه جدید برای شما صادر شد', PROGRESS: 'گزارش پیشرفت وظیفه ثبت شد', SUBMIT: 'نتیجه وظیفه ارسال شد', RETURN: 'وظیفه برای اصلاح بازگشت', APPROVE: 'نتیجه وظیفه تأیید شد', CANCEL: 'وظیفه لغو شد' } as const;
function invalid(): never { throw new NotificationError('درخواست تاریخچه اعلان نامعتبر است.'); }
export function isHistoryCategory(v: unknown): v is HistoryCategory { return typeof v === 'string' && HISTORY_CATEGORIES.some(c=>c===v); }
export function isHistoryId(v: unknown): v is string { return typeof v==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v); }
export function isHistoryInstant(v: unknown): v is string { return typeof v==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString()===v; }
export function parseHistoryQuery(params: URLSearchParams): HistoryQuery {
  const keys = ['category','at','id'];
  for (const k of params.keys()) if(!keys.includes(k)||params.getAll(k).length!==1) invalid();
  const category=params.get('category'),at=params.get('at'),id=params.get('id');
  if(!isHistoryCategory(category)) invalid();
  if(at===null&&id===null) return {category,cursor:null};
  if(!isHistoryInstant(at)||!isHistoryId(id)) invalid();
  return {category,cursor:{at,id}};
}
export function parseHistoryRead(raw: unknown): {category:HistoryCategory; id:string} {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) invalid();
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==2||!Object.hasOwn(r,'category')||!Object.hasOwn(r,'id')||!isHistoryCategory(r.category)||!isHistoryId(r.id)) invalid();
  return {category:r.category,id:r.id};
}
export function validHistoryPage(raw:unknown,category:HistoryCategory): raw is HistoryPage {
  if(!raw||typeof raw!=='object')return false;
  const d=raw as HistoryPage;
  if(d.category!==category||!Array.isArray(d.items)||d.items.length>HISTORY_LIMIT)return false;
  if(!d.items.every(i=>i&&isHistoryId(i.id)&&typeof i.key==='string'&&/^[0-9a-f]{64}$/.test(i.key)&&i.category===category&&typeof i.title==='string'&&i.title.length<=250&&isHistoryInstant(i.at)&&i.href===HISTORY_PATHS[category]&&typeof i.read==='boolean'))return false;
  if(new Set(d.items.map(i=>i.id)).size!==d.items.length||new Set(d.items.map(i=>i.key)).size!==d.items.length)return false;
  const last=d.items.at(-1);
  return d.next===null||Boolean(d.next&&last&&d.items.length===HISTORY_LIMIT&&d.next.id===last.id&&d.next.at===last.at);
}

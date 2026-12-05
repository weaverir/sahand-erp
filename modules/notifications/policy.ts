/** Current-work notification feed: categories are independent grants, never execution privileges. */
export const NOTIFICATION_PERMISSIONS = {
  letters: 'correspondence.notification.receive',
  oversight: 'correspondence.referral.workflow_alert',
  tasks: 'correspondence.task_notification.receive',
  leave: 'attendance.notification.receive',
  shifts: 'attendance.notification.receive',
  sales: 'sales.notification.receive',
  production: 'production.notification.receive',
  planning: 'production.notification.receive',
  warehouse: 'warehouse.notification.receive',
  supply: 'warehouse.notification.receive',
  cheques: 'accounting.notification.receive',
} as const;
export type NotificationCategory = keyof typeof NOTIFICATION_PERMISSIONS;
export const NOTIFICATION_LABELS: Record<NotificationCategory,string> = {letters:'مکاتبات',oversight:'نظارت گردش',tasks:'وظایف',leave:'مرخصی',shifts:'شیفت استثنایی',sales:'فروش',production:'تولید',planning:'بازبینی برنامه تولید',warehouse:'انبار',supply:'تأمین مواد',cheques:'سررسید چک'};
export const NOTIFICATION_PATHS: Record<NotificationCategory,string> = {letters:'/correspondence',oversight:'/correspondence/oversight',tasks:'/tasks',leave:'/attendance/leave/reviews',shifts:'/attendance/exceptional-shifts',sales:'/sales/orders',production:'/production/incoming-orders',planning:'/production/aps/deviation',warehouse:'/warehouse/purchase-requests',supply:'/warehouse/production-supply/preventive',cheques:'/accounting/cheques'};
export const FEED_LIMIT = 50;
export const STREAM_INTERVAL = 10000;
export const STREAM_LIFETIME = 50000;
export type NotificationItem = {key:string; category:NotificationCategory; title:string; at:string; urgent:boolean; overdue:boolean; read:boolean; href:string};
export type NotificationSnapshot = {items:NotificationItem[]; unreadCount:number; limited:boolean; enabled:NotificationCategory[]; checkedAt:string};
export class NotificationError extends Error {constructor(message:string,public statusCode=400){super(message);}}
export function parseRead(raw:unknown):string {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new NotificationError('درخواست نامعتبر است.');
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==1||typeof r.key!=='string'||!/^[0-9a-f]{64}$/.test(r.key))throw new NotificationError('شناسه اعلان نامعتبر است.');
  return r.key;
}
export function deadline(due:Date|null,now:Date){return due===null?'NONE':+due<=+now?'OVERDUE':+due<=+now+86400000?'SOON':'NONE';}
export function orderNotifications<T extends Pick<NotificationItem,'urgent'|'overdue'|'at'|'key'>>(items:T[]):T[]{return [...items].sort((a,b)=>Number(b.overdue)-Number(a.overdue)||Number(b.urgent)-Number(a.urgent)||b.at.localeCompare(a.at)||a.key.localeCompare(b.key));}

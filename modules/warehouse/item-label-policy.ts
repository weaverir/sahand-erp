// A type-of-item identity, never a physical pack, batch, movement or authorization token.
export const ITEM_LABEL_PREFIX = 'SH-ITEM-V1:';
export const ITEM_LABEL_PATH = '/warehouse/item-labels';
export const ITEM_LABEL_READ = ['warehouse.stock.view', 'items.items.view'] as const;
export const ITEM_LABEL_PRINT = 'items.items.export';
export const ITEM_LABEL_PAGE_SIZE = 25;
export class ItemLabelError extends Error {
  constructor(message: string, public readonly statusCode = 400) { super(message); }
}
const hasControl = (value: string) => [...value].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
const validId = (id: string) => /^[A-Za-z0-9_-]{1,80}$/.test(id);
export function itemLabelCode(id: string) {
  if (!validId(id)) throw new ItemLabelError('شناسه کالا معتبر نیست.');
  return ITEM_LABEL_PREFIX + id;
}
export function parseItemLabel(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 512 || hasControl(raw)) throw new ItemLabelError('QR نوع کالا معتبر نیست.');
  let code = raw.trim();
  // Native camera URLs and scanner text are interpreted only as a local lookup. Never follow a scanned URL.
  if (/^https?:\/\//i.test(code)) {
    let url: URL;
    try { url = new URL(code); } catch { throw new ItemLabelError('نشانی QR معتبر نیست.'); }
    if (url.pathname !== ITEM_LABEL_PATH || url.username || url.password || url.hash || [...url.searchParams.keys()].length !== 1 || !url.searchParams.has('code')) throw new ItemLabelError('این نشانی مربوط به QR نوع کالا نیست.');
    code = url.searchParams.get('code') ?? '';
  }
  if (!code.startsWith(ITEM_LABEL_PREFIX) || !validId(code.slice(ITEM_LABEL_PREFIX.length))) throw new ItemLabelError('QR نوع کالا لازم است؛ QR کیت یا بسته قابل استفاده نیست.');
  return code.slice(ITEM_LABEL_PREFIX.length);
}
export function itemLabelHref(code: string) { return `${ITEM_LABEL_PATH}?code=${encodeURIComponent(itemLabelCode(parseItemLabel(code)))}`; }
export function itemLabelUrl(origin: string, code: string) {
  let url: URL;
  try { url = new URL(origin); } catch { throw new ItemLabelError('نشانی سایت معتبر نیست.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.origin !== origin) throw new ItemLabelError('نشانی سایت معتبر نیست.');
  return url.origin + itemLabelHref(code);
}
export function parseItemLabelQuery(raw: Record<string, string | string[] | undefined>) {
  for (const [k,v] of Object.entries(raw)) if (!['page','search','code'].includes(k) || (v !== undefined && typeof v !== 'string')) throw new ItemLabelError('پارامترهای جست‌وجو معتبر نیستند.');
  const {page,search,code} = raw;
  if (typeof code === 'string') {
    if (page !== undefined || search !== undefined) throw new ItemLabelError('جست‌وجو و اسکن باید جداگانه انجام شوند.');
    return {mode:'scan' as const,id:parseItemLabel(code)};
  }
  if (typeof search === 'string' && (search.length > 100 || hasControl(search))) throw new ItemLabelError('متن جست‌وجو معتبر نیست.');
  if (page !== undefined && (typeof page !== 'string' || !/^[1-9]\d{0,4}$/.test(page))) throw new ItemLabelError('شماره صفحه معتبر نیست.');
  return {mode:'list' as const,page:page === undefined ? 1 : Number(page),search:typeof search === 'string' ? search.trim() : ''};
}

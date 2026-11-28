import { DeskError } from './order-policy';

export type CrmCatalogQuery =
  | { kind: 'products'; after: string | null; limit: number }
  | { kind: 'customer'; code: string };

function invalid(): never { throw new DeskError('Invalid CRM catalog query.', 400); }
function code(value: string | null): string {
  if (!value || value.length > 128 || value.trim() !== value || /[\x00-\x1f\x7f]/.test(value)) return invalid();
  return value;
}
export function requireCatalogEnabled(value: string | undefined): void {
  if (value !== 'enabled') throw new DeskError('CRM catalog unavailable.', 503);
}
export function parseCrmCatalogQuery(params: URLSearchParams): CrmCatalogQuery {
  const kind = params.get('kind');
  const allowed = kind === 'products' ? ['kind', 'after', 'limit'] : kind === 'customer' ? ['kind', 'code'] : [];
  if (!allowed.length || [...params.keys()].some(k => !allowed.includes(k) || params.getAll(k).length !== 1)) return invalid();
  if (kind === 'customer') return { kind, code: code(params.get('code')) };
  const rawLimit = params.get('limit');
  if (rawLimit !== null && !/^(?:[1-9]|[1-9][0-9]|100)$/.test(rawLimit)) return invalid();
  return { kind: 'products', after: params.has('after') ? code(params.get('after')) : null, limit: rawLimit === null ? 50 : Number(rawLimit) };
}

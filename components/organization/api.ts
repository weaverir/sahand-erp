type ApiEnvelope = { success?: boolean; error?: string; message?: string; data?: unknown };
export async function api<T>(url:string,init?:RequestInit):Promise<T>{
 const r=await fetch(url,{credentials:"same-origin",...init,headers:{"Content-Type":"application/json",...(init?.headers||{})}});
 const b=await r.json().catch(()=>null) as ApiEnvelope | null;
 if(!r.ok||b?.success===false)throw new Error(b?.error||b?.message||`خطای سرور ${r.status}`);
 return (b&&"data" in b?b.data:b) as T;
}
export const req=(method:string,body?:unknown):RequestInit=>({method,...(body===undefined?{}:{body:JSON.stringify(body)})});
export function list<T>(value: unknown, key: string): T[] {
  if (Array.isArray(value)) return value;
  const v = value as Record<string, unknown> | null | undefined;
  const keyed = v?.[key];
  if (Array.isArray(keyed)) return keyed;
  if (Array.isArray(v?.items)) return v.items;
  if (Array.isArray(v?.data)) return v.data;
  return [];
}

// Presentation filters only. Never use these helpers to authorize or mutate a resource.
export function normalizeResourceSearch(value: string) {
  return value.normalize("NFKC").replace(/ي|ى/g,"ی").replace(/ك/g,"ک").replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x06f0)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x0660)).replace(/[\s\u200c\u200d]+/g," ").trim().toLowerCase();
}
export function matchesResourceSearch(query: string, ...values: string[]) {
  const tokens=normalizeResourceSearch(query).split(" ").filter(Boolean);
  const haystack=normalizeResourceSearch(values.join(" "));
  return tokens.every(token=>haystack.includes(token));
}
export function machineMode(managed: boolean | undefined) {
  return managed===true ? "مدیریت‌شده" : managed===false ? "روش قدیمی" : "نامشخص";
}

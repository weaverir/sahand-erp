import { customerPermissionScopes, intersectCustomerScopes, type CustomerPermissionGrant } from "./customer-directory-policy";

export const salesWorkspaceKeys = ["sales.sales_order.view", "sales.quotation.view", "sales.customer.view", "items.items.view", "production.work_order.view", "sales.stock_production_request.view", "sales.product_request.view", "sales.customer_opportunity.view", "sales.customer_followup.view"] as const;
type Key = typeof salesWorkspaceKeys[number];
export type SalesWorkspaceGroup = "sales" | "crm" | "supply";
export type SalesWorkspaceLink = { href: string; label: string; group: SalesWorkspaceGroup };
export function salesWorkspaceLinks(grants: Partial<Record<Key, CustomerPermissionGrant>>): SalesWorkspaceLink[] {
  const all = (...keys: Key[]) => keys.every(key => grants[key]?.allowed && grants[key]?.scopes.includes("ALL"));
  const scope = (key: Key) => customerPermissionScopes(grants[key] ?? { allowed: false, scopes: [] });
  const crm = (key: Key) => intersectCustomerScopes(scope("sales.customer.view"), scope(key)).length > 0;
  const links: SalesWorkspaceLink[] = [];
  const add = (allowed: boolean, href: string, label: string, group: SalesWorkspaceGroup) => { if (allowed) links.push({href,label,group}); };
  add(all("sales.sales_order.view"), "/sales", "داشبورد", "sales");
  const quotes = all("sales.quotation.view", "sales.customer.view", "items.items.view");
  add(quotes, "/sales/quotations", "پیش‌نویس پیش‌فاکتورها", "sales");
  add(quotes, "/sales/quotations/issued", "اسناد ارجاع‌شده", "sales");
  add(all("sales.sales_order.view"), "/sales/orders", "سفارش‌های مشتری", "sales");
  add(all("sales.sales_order.view"), "/sales/orders/changes", "تغییرات برنامه", "sales");
  add(scope("sales.customer.view").length > 0, "/sales/customers", "بانک مشتریان", "crm");
  add(crm("sales.customer_followup.view"), "/sales/customers/follow-ups", "پیگیری مشتریان", "crm");
  add(crm("sales.customer_opportunity.view"), "/sales/opportunities", "فرصت‌های فروش", "crm");
  const products = all("sales.sales_order.view", "items.items.view", "production.work_order.view");
  add(products, "/sales/catalog", "کاتالوگ و موجودی", "supply");
  add(products, "/sales/production", "پایش تولید", "supply");
  add(all("sales.sales_order.view", "sales.stock_production_request.view", "items.items.view"), "/sales/stock-requests", "تولید مازاد", "supply");
  add(all("sales.sales_order.view", "sales.product_request.view", "items.items.view"), "/sales/product-requests", "تعریف محصول", "supply");
  return links;
}
export function activeSalesWorkspaceLink(pathname: string, links: SalesWorkspaceLink[]): string | undefined {
  return links.filter(link => pathname === link.href || (link.href !== "/sales" && pathname.startsWith(link.href + "/"))).sort((a,b)=>b.href.length-a.href.length)[0]?.href;
}

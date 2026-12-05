import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import SalesProductCatalogWorkspace from "@/components/sales/product-catalog-workspace";
import {
  parseSalesProductCatalogQuery,
  SalesProductCatalogError,
  type SalesProductCatalogQuery,
} from "@/modules/sales/product-catalog-policy";
import { readSalesProductCatalog } from "@/modules/sales/product-catalog-service";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function SalesProductCatalogPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("sales.sales_order.view");

  let query: SalesProductCatalogQuery;
  try {
    query = parseSalesProductCatalogQuery(await searchParams);
  } catch (error) {
    if (error instanceof SalesProductCatalogError && error.statusCode === 400) {
      return (
        <main dir="rtl" className="mx-auto grid w-full max-w-5xl gap-4 p-4 text-[var(--foreground)]">
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <h1 className="text-lg font-black">کاتالوگ محصولات نهایی</h1>
            <p className="mt-2 text-sm text-rose-600" role="alert">{error.message}</p>
            <a className="mt-4 inline-flex rounded-xl border px-4 py-2 text-sm font-semibold" href="/sales/catalog">بازگشت به کاتالوگ</a>
          </section>
        </main>
      );
    }
    throw error;
  }

  let data: Awaited<ReturnType<typeof readSalesProductCatalog>> | null = null;
  let accessDenied = false;
  try {
    data = await readSalesProductCatalog(user.id, query);
  } catch (error) {
    if (error instanceof SalesProductCatalogError && error.statusCode === 403) {
      accessDenied = true;
    } else {
      throw error;
    }
  }
  if (accessDenied) redirect("/forbidden");
  if (!data) throw new Error("دریافت کاتالوگ محصولات ناموفق بود.");

  return <SalesProductCatalogWorkspace data={data} />;
}

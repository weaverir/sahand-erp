import { Suspense } from "react";
import ProductRequestWorkspace, { type RequestSearchParams } from "../../sales/product-requests/workspace";
export default function Page({searchParams}:{searchParams:RequestSearchParams}) {
  return <Suspense fallback={<p>در حال دریافت درخواست‌ها…</p>}><ProductRequestWorkspace desk="production" searchParams={searchParams}/></Suspense>;
}

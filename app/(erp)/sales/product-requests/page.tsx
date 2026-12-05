import { Suspense } from "react";
import ProductRequestWorkspace, { type RequestSearchParams } from "./workspace";
export default function Page({searchParams}:{searchParams:RequestSearchParams}) {
  return <Suspense fallback={<p>در حال دریافت درخواست‌ها…</p>}><ProductRequestWorkspace desk="sales" searchParams={searchParams}/></Suspense>;
}

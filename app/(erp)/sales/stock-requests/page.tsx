import { Suspense } from "react";
import StockRequestWorkspace, { type StockRequestSearchParams } from "./workspace";
export default function Page({searchParams}:{searchParams:StockRequestSearchParams}){
  return <Suspense fallback={<p>در حال دریافت درخواست‌ها…</p>}><StockRequestWorkspace desk="sales" searchParams={searchParams}/></Suspense>;
}

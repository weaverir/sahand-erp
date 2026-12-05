import { Suspense } from "react";
import OpportunityBoard from "./board";
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) { return <Suspense fallback={<p>در حال دریافت فرصت‌ها…</p>}><OpportunityBoard searchParams={searchParams}/></Suspense>; }

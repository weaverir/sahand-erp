import { Suspense } from "react";
import OpportunityBoard from "../../../opportunities/board";
async function Content({ params, searchParams }: { params: Promise<{id:string}>; searchParams: Promise<Record<string, string | string[] | undefined>> }) { const {id} = await params; return <OpportunityBoard customerId={id} searchParams={searchParams}/>; }
export default function Page(props: Parameters<typeof Content>[0]) { return <Suspense fallback={<p>در حال دریافت فرصت‌ها…</p>}><Content {...props}/></Suspense>; }

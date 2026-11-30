"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { GitBranch } from "lucide-react";
import { WORKFLOW_VIEW } from "@/modules/correspondence/workflow-template-policy";
export function WorkflowTemplateLink({ className }: { className: string }) {
  const [allowed,setAllowed]=useState(false);
  useEffect(()=>{
    const abort=new AbortController();
    fetch("/api/auth/permissions",{cache:"no-store",signal:abort.signal}).then(async r=>r.ok?await r.json():null).then(result=>{if(!abort.signal.aborted)setAllowed(Array.isArray(result?.data?.globalPermissions)&&result.data.globalPermissions.includes(WORKFLOW_VIEW));}).catch(()=>{if(!abort.signal.aborted)setAllowed(false);});
    return ()=>abort.abort();
  },[]);
  return allowed?<Link className={className} href="/correspondence/workflows"><GitBranch size={16}/> الگوهای گردش کار</Link>:null;
}

"use client";
import { useState } from "react";
import QualityInspectionClient from "./quality-client";
import ReturnedQualityClient from "./returned-quality-client";

export default function QualityTabsClient({ canDecide }: { canDecide: boolean }) {
  const [source, setSource] = useState<"INCOMING" | "RETURNED">("INCOMING");
  return <div dir="rtl" className="mx-auto max-w-6xl">
    <div className="mx-3 mt-4 rounded-xl border border-slate-400/25 p-3 sm:mx-5"><p className="font-bold">کنترل کیفیت انبار</p><p className="mt-1 text-sm opacity-75">منشأ مواد را انتخاب کنید. تأیید کیفیت مستقل از اندازه‌گیری و رزرو است.</p></div>
    <nav aria-label="نوع کنترل کیفیت" className="flex flex-wrap gap-2 px-3 pt-5 sm:px-5">
      <button type="button" aria-pressed={source === "INCOMING"} className={`rounded-xl border px-4 py-2 text-sm font-semibold ${source === "INCOMING" ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 group-data-[theme=dark]/theme:border-white/20"}`} onClick={() => setSource("INCOMING")}>مواد ورودی از تأمین‌کننده</button>
      <button type="button" aria-pressed={source === "RETURNED"} className={`rounded-xl border px-4 py-2 text-sm font-semibold ${source === "RETURNED" ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 group-data-[theme=dark]/theme:border-white/20"}`} onClick={() => setSource("RETURNED")}>مواد برگشتی از تولید</button>
    </nav>
    {source === "INCOMING" ? <QualityInspectionClient canDecide={canDecide}/> : <ReturnedQualityClient canDecide={canDecide}/>}
  </div>;
}

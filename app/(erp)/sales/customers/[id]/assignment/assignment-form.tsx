"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { Search, UserRound, Users } from "lucide-react";
import { orderButton, orderField, orderMuted, orderPanel, orderPrimary } from "@/components/orders/order-ui";
import { MAX_CUSTOMER_SHARES } from "@/modules/sales/customer-assignment-policy";
import { saveAssignment } from "./actions";
type Candidate = { id: string; fullName: string; username: string; canOwn: boolean; canShare: boolean };
export default function AssignmentForm({ id, revision, ownerUserId, shareIds, candidates }: { id: string; revision: number; ownerUserId: string | null; shareIds: string[]; candidates: Candidate[] }) {
  const [state, action, pending] = useActionState(saveAssignment.bind(null, id), { error: "" });
  const [owner, setOwner] = useState(ownerUserId ?? "");
  const [shares, setShares] = useState(shareIds);
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const visible = candidates.filter(u => shares.includes(u.id) || ((u.canShare || u.id === owner) && `${u.fullName} ${u.username}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  const invalid = (!!owner && !candidates.some(u => u.id === owner && u.canOwn)) || shares.some(id => !candidates.some(u => u.id === id && u.canShare));
  const changed = owner !== (ownerUserId ?? "") || shares.length !== shareIds.length || shares.some(id => !shareIds.includes(id));
  const number = new Intl.NumberFormat("fa-IR");
  return <form action={action} className={`${orderPanel} grid gap-5`}>
    <input type="hidden" name="revision" value={revision}/><input type="hidden" name="shareIds" value={JSON.stringify(shares)}/>
    <fieldset disabled={pending} className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <section className="grid content-start gap-3 rounded-2xl border border-[var(--ord-border)] p-4">
        <h2 className="flex items-center gap-2 font-bold"><UserRound size={20}/> کارشناس مسئول</h2><p className={orderMuted}>در هر زمان فقط یک مسئول؛ انتخاب «بدون مسئول» برای تخصیص بعدی مجاز است.</p>
        <label className="grid gap-1 text-sm font-medium">مسئول مشتری<select name="ownerUserId" className={orderField} value={owner} onChange={e => { const id = e.target.value; setOwner(id); setShares(previous => previous.filter(s => s !== id)); }}><option value="">بدون مسئول</option>{candidates.filter(u => u.canOwn || u.id === owner).map(u => <option key={u.id} value={u.id}>{u.fullName} — {u.username}{u.canOwn ? "" : " (فاقد مجوز فعلی)"}</option>)}</select></label>
        <p className={orderMuted}>انتخاب کاربر به‌عنوان مسئول، او را از فهرست اشتراک حذف می‌کند؛ سایر اشتراک‌ها حفظ می‌شوند.</p>
      </section>
      <section className="grid content-start gap-3 rounded-2xl border border-[var(--ord-border)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><Users size={20}/> کارشناسان اشتراکی</h2><span className={orderMuted}>{number.format(shares.length)} از {number.format(MAX_CUSTOMER_SHARES)} نفر</span></div>
        <label className="grid gap-1 text-sm font-medium"><span className="flex items-center gap-1"><Search size={15}/> جست‌وجوی همکار</span><input value={query} onChange={e => setQuery(e.target.value)} className={orderField} placeholder="نام یا نام کاربری"/></label>
        <div className="grid max-h-80 gap-1 overflow-y-auto rounded-xl bg-[var(--ord-subtle)] p-2">{visible.length === 0 && <p className={orderMuted}>کاربر قابل انتخابی یافت نشد.</p>}{visible.map(u => <label key={u.id} className="flex min-w-0 items-center gap-3 rounded-lg p-2 text-sm"><input type="checkbox" className="size-4 shrink-0 accent-blue-600" checked={shares.includes(u.id)} disabled={u.id === owner || (!shares.includes(u.id) && (!u.canShare || shares.length >= MAX_CUSTOMER_SHARES))} onChange={e => { const checked = e.target.checked; setShares(old => checked ? [...old, u.id] : old.filter(id => id !== u.id)); }}/><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{u.fullName}<span className={`block ${orderMuted}`}><bdi>{u.username}</bdi>{u.id === owner ? " · مسئول" : !u.canShare ? " · فاقد مجوز فعلی" : ""}</span></span></label>)}</div>
        <p className={orderMuted}>کاربران منتخب حتی هنگام جست‌وجو در فهرست باقی می‌مانند.</p>
      </section>
      <label className="grid gap-1 text-sm font-medium xl:col-span-2">دلیل تغییر مسئولیت یا اشتراک<textarea name="reason" rows={3} maxLength={500} required className={orderField} value={reason} onChange={e => setReason(e.target.value)} placeholder="دلیل تخصیص یا انتقال مشتری را وارد کنید"/></label>
    </fieldset>
    {invalid && <p role="alert" className="rounded-xl border border-amber-500/50 p-3 text-sm">برخی کاربران قبلی دیگر مجوز مناسب ندارند؛ قبل از ثبت، مسئول را تغییر دهید یا اشتراک نامعتبر را بردارید.</p>}
    {state.error && <p role="alert" className="rounded-xl border border-rose-500/50 p-3 text-sm">{state.error}</p>}
    <div className="flex flex-wrap gap-2"><button type="submit" className={orderPrimary} disabled={pending || invalid || !changed || !reason.trim()}>{pending ? "در حال ثبت…" : "ثبت تخصیص"}</button><Link className={orderButton} href={`/sales/customers/${encodeURIComponent(id)}`}>بازگشت به پرونده</Link></div>
  </form>;
}

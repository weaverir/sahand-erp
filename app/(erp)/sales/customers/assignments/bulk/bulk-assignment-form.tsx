"use client";
import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { CheckSquare, Users, UserRound } from "lucide-react";
import { orderButton, orderField, orderMuted, orderPanel, orderPrimary } from "@/components/orders/order-ui";
import { MAX_BULK_CUSTOMER_ASSIGNMENTS } from "@/modules/sales/customer-bulk-assignment-policy";
import { saveBulkCustomerAssignment } from "./actions";

type Row = { id: string; code: string; name: string; mobile: string | null; phone: string | null; isActive: boolean; revision: number };
type Owner = { id: string; fullName: string; username: string };

export default function BulkAssignmentForm({ rows, owners }: { rows: Row[]; owners: Owner[] }) {
  const [state, action, pending] = useActionState(saveBulkCustomerAssignment, { error: "" });
  const [selected, setSelected] = useState<string[]>([]);
  const [ownerUserId, setOwnerUserId] = useState("");
  const [reason, setReason] = useState("");
  const selectedRows = useMemo(() => rows.filter((row) => selected.includes(row.id)), [rows, selected]);
  const allVisibleSelected = rows.length > 0 && rows.every((row) => selected.includes(row.id));
  const items = JSON.stringify(selectedRows.map((row) => ({ customerId: row.id, revision: row.revision })));
  const number = new Intl.NumberFormat("fa-IR");

  function toggle(id: string, checked: boolean) {
    setSelected((current) => {
      if (checked) return current.length >= MAX_BULK_CUSTOMER_ASSIGNMENTS || current.includes(id) ? current : [...current, id];
      return current.filter((value) => value !== id);
    });
  }

  return <form action={action} className={`${orderPanel} grid gap-4`}>
    <input type="hidden" name="items" value={items}/>
    <section className="grid gap-3 rounded-2xl border border-[var(--ord-border)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold"><CheckSquare size={19}/> انتخاب مشتریان</h2>
        <span className={orderMuted}>{number.format(selected.length)} از {number.format(MAX_BULK_CUSTOMER_ASSIGNMENTS)} مشتری</span>
      </div>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" className="size-4 accent-blue-600" checked={allVisibleSelected} onChange={(event) => setSelected(event.target.checked ? rows.slice(0, MAX_BULK_CUSTOMER_ASSIGNMENTS).map((row) => row.id) : [])}/>
        انتخاب همه مشتریان این صفحه
      </label>
      {rows.length === 0 ? <p className={orderMuted}>مشتری فعال بدون مسئول پیدا نشد.</p> : <div className="grid gap-2">
        {rows.map((row) => <label key={row.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-[var(--ord-border)] p-3 text-sm hover:bg-[var(--ord-subtle)]">
          <input type="checkbox" className="size-4 shrink-0 accent-blue-600" checked={selected.includes(row.id)} disabled={pending || (!selected.includes(row.id) && selected.length >= MAX_BULK_CUSTOMER_ASSIGNMENTS)} onChange={(event) => toggle(row.id, event.target.checked)}/>
          <span className="min-w-0 flex-1"><span className="block font-semibold [overflow-wrap:anywhere]">{row.name}</span><span className={`${orderMuted} block`}><bdi>{row.code}</bdi> · <bdi>{row.mobile || row.phone || "بدون شماره تماس"}</bdi></span></span>
          <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs text-emerald-800 group-data-[theme=dark]/theme:bg-emerald-400/15 group-data-[theme=dark]/theme:text-emerald-200">فعال</span>
        </label>)}
      </div>}
      <p className={orderMuted}>فقط مشتریان فعال و بدون مسئول در این فهرست قرار می‌گیرند. برای جلوگیری از تغییر ناخواسته، حداکثر ۲۵ مشتری در هر عملیات قابل تخصیص است.</p>
    </section>

    <section className="grid gap-3 rounded-2xl border border-[var(--ord-border)] p-4">
      <h2 className="flex items-center gap-2 font-bold"><UserRound size={19}/> تعیین کارشناس مسئول</h2>
      <label className="grid gap-1 text-sm font-medium">کارشناس مقصد<select name="ownerUserId" required className={orderField} value={ownerUserId} onChange={(event) => setOwnerUserId(event.target.value)} disabled={pending}>
        <option value="">انتخاب کارشناس دارای مجوز OWN</option>
        {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.fullName} — {owner.username}</option>)}
      </select></label>
      {owners.length === 0 && <p className="rounded-xl border border-amber-500/40 p-3 text-sm">هیچ کارشناس فعال با مجوز مشاهده مشتری در محدوده ALL یا OWN پیدا نشد.</p>}
      <label className="grid gap-1 text-sm font-medium">دلیل توزیع یا ارجاع<textarea name="reason" required maxLength={500} rows={3} className={orderField} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="برای مثال: توزیع مشتریان جدید بین کارشناسان فروش" disabled={pending}/></label>
    </section>

    {state.error && <p role="alert" className="rounded-xl border border-rose-500/50 p-3 text-sm">{state.error}</p>}
    <div className="flex flex-wrap items-center gap-2">
      <button type="submit" className={orderPrimary} disabled={pending || selectedRows.length === 0 || !ownerUserId || !reason.trim() || owners.length === 0}>
        <Users size={17}/> {pending ? "در حال تخصیص…" : `تخصیص ${number.format(selectedRows.length)} مشتری`}
      </button>
      <Link href="/sales/customers?assignment=UNASSIGNED" className={orderButton}>بازگشت به بانک مشتریان</Link>
    </div>
  </form>;
}

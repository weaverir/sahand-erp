"use client";
import { useActionState, useState } from "react";
import { CheckCircle2, CalendarClock, XCircle } from "lucide-react";
import { JalaliDatePicker } from "@/components/jalali-date-picker";
import { orderButton, orderField, orderPrimary } from "@/components/orders/order-ui";
import { updateFollowUp } from "./actions";

export default function FollowUpControls({ id, version, dueOn, today, returnTo }: {
  id: string;
  version: number;
  dueOn: string;
  today: string;
  returnTo: string;
}) {
  const [state, action, pending] = useActionState(updateFollowUp.bind(null, id, returnTo), { error: "" });
  const [newDueOn, setNewDueOn] = useState(dueOn);
  const [rescheduleNote, setRescheduleNote] = useState("تغییر موعد پیگیری با هماهنگی مشتری");
  const [cancelNote, setCancelNote] = useState("");
  return <div className="grid gap-3 rounded-xl bg-[var(--ord-subtle)] p-3">
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="action" value="COMPLETE"/><input type="hidden" name="expectedVersion" value={version}/><input type="hidden" name="dueOn" value=""/><input type="hidden" name="note" value="پیگیری انجام شد."/>
      <button className={orderPrimary} disabled={pending}><CheckCircle2 size={15}/> تکمیل پیگیری</button>
    </form>
    <form action={action} className="grid gap-2">
      <input type="hidden" name="action" value="RESCHEDULE"/><input type="hidden" name="expectedVersion" value={version}/><input type="hidden" name="dueOn" value={newDueOn}/>
      <label className="text-xs font-semibold">تغییر موعد</label><JalaliDatePicker value={newDueOn} onChange={setNewDueOn} min={today} disabled={pending}/>
      <input name="note" required maxLength={500} className={orderField} value={rescheduleNote} onChange={(event) => setRescheduleNote(event.target.value)} aria-label="دلیل تغییر موعد"/>
      <button className={orderButton} disabled={pending || !newDueOn || newDueOn === dueOn || !rescheduleNote.trim()}><CalendarClock size={15}/> ثبت موعد جدید</button>
    </form>
    <form action={action} className="grid gap-2">
      <input type="hidden" name="action" value="CANCEL"/><input type="hidden" name="expectedVersion" value={version}/><input type="hidden" name="dueOn" value=""/>
      <label className="text-xs font-semibold">دلیل لغو</label><input name="note" required maxLength={500} className={orderField} value={cancelNote} onChange={(event) => setCancelNote(event.target.value)} placeholder="مثلاً مشتری از خرید منصرف شد"/>
      <button className={orderButton} disabled={pending || !cancelNote.trim()}><XCircle size={15}/> لغو پیگیری</button>
    </form>
    {state.error && <p role="alert" className="rounded-lg border border-rose-500/40 p-2 text-xs text-rose-600">{state.error}</p>}
  </div>;
}

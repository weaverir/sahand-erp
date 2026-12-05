"use client";
import { useActionState, useState } from "react";
import { JalaliDatePicker } from "@/components/jalali-date-picker";
import { orderField, orderPanel, orderPrimary, orderMuted, orderButton } from "@/components/orders/order-ui";
import { activityTypes, activityOutcomes } from "@/modules/sales/customer-activity-policy";
import { saveActivity } from "./actions";
export default function ActivityForm({ id, requestId, today, timeNow, canCreateFollowUp }: { id: string; requestId: string; today: string; timeNow: string; canCreateFollowUp: boolean }) {
  const [state, action, pending] = useActionState(saveActivity.bind(null, id), { error: "" });
  const [day, setDay] = useState(today);
  const [followUpDay, setFollowUpDay] = useState("");
  const [outcome, setOutcome] = useState("COMPLETED");
  const [type, setType] = useState("CALL_OUT");
  const [subject, setSubject] = useState("");
  const [notes, setNotes] = useState("");
  const [time, setTime] = useState(timeNow);
  return <form action={action} className={`${orderPanel} grid gap-4`}>
    <h2 className="text-lg font-bold">ثبت ارتباط جدید</h2>
    <p className={orderMuted}>سوابق ثبت‌شده دائمی هستند؛ برای اصلاح، ارتباط تکمیلی ثبت کنید.</p>
    <input type="hidden" name="requestId" value={requestId}/><input type="hidden" name="day" value={day}/><input type="hidden" name="followUpDay" value={followUpDay}/>
    <fieldset disabled={pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">نوع ارتباط<select className={orderField} name="type" value={type} onChange={e => setType(e.target.value)}>{Object.entries(activityTypes).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="grid gap-1 text-sm">نتیجه<select className={orderField} name="outcome" value={outcome} onChange={e => setOutcome(e.target.value)}>{Object.entries(activityOutcomes).filter(([key]) => key !== "FOLLOW_UP" || canCreateFollowUp).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <div className="grid content-start gap-1 text-sm"><span>تاریخ ارتباط (شمسی)</span><JalaliDatePicker value={day} onChange={setDay} disabled={pending}/></div>
      <label className="grid gap-1 text-sm">ساعت تهران<input type="time" required className={orderField} name="time" value={time} onChange={e => setTime(e.target.value)}/></label>
      <label className="grid gap-1 text-sm sm:col-span-2">موضوع<input required maxLength={160} name="subject" className={orderField} value={subject} onChange={e => setSubject(e.target.value)}/></label>
      <label className="grid gap-1 text-sm sm:col-span-2">شرح و نتیجه مذاکره<textarea required maxLength={4000} rows={5} name="notes" className={orderField} value={notes} onChange={e => setNotes(e.target.value)}/></label>
      <div className="grid gap-2 sm:col-span-2"><span className="text-sm">تاریخ پیگیری بعدی {outcome === "FOLLOW_UP" ? "(الزامی)" : "(اختیاری)"}</span><div className="flex flex-wrap gap-2"><div className="min-w-0 flex-1"><JalaliDatePicker value={followUpDay} min={day} onChange={setFollowUpDay} disabled={pending}/></div><button type="button" className={orderButton} onClick={() => setFollowUpDay("")}>پاک کردن تاریخ</button></div><p className={orderMuted}>{canCreateFollowUp ? "با انتخاب نتیجه «نیازمند پیگیری»، مورد پیگیری به‌صورت خودکار در کارتابل فروش شما ایجاد می‌شود." : "برای ساخت پیگیری، مجوز مشاهده و مدیریت کارتابل پیگیری در محدوده این مشتری باید فعال باشد."}</p></div>
    </fieldset>
    {state.error && <p role="alert" className="rounded-xl border border-rose-500/40 p-3 text-sm">{state.error}</p>}
    <button className={`${orderPrimary} justify-self-start`} disabled={pending || day > today || (outcome === "FOLLOW_UP" && !followUpDay) || Boolean(followUpDay && followUpDay < day)}>{pending ? "در حال ثبت…" : "ثبت ارتباط"}</button>
  </form>;
}

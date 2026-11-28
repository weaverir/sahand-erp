/** Calendar buckets are Tehran civil dates, not UTC dates or rolling 24-hour windows. */
export type DashboardDay = { key: string; label: string; date: Date; start: Date; end: Date };
export function dashboardDays(now: Date): DashboardDay[] {
  const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const today = new Date(`${key}T00:00:00.000Z`);
  if (!Number.isFinite(today.getTime())) throw new Error('Invalid dashboard date');
  const label = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', weekday: 'short', day: 'numeric', month: 'short' });
  return Array.from({length:7}, (_, i) => {
    const date = new Date(today.getTime() - (6-i)*86400000);
    const start = new Date(date.getTime()-210*60000);
    return {key:date.toISOString().slice(0,10),label:label.format(date),date,start,end:new Date(start.getTime()+86400000)};
  });
}
export type PersonalAttendanceRow = { workDate: Date; timeZone: string; status: string; requiredMinutes: number; workedMinutes: number; approvedAt: Date | null; approvedByUserId: string | null };
export function personalAttendance(days: DashboardDay[], rows: PersonalAttendanceRow[], actor: string, now: Date) {
  return days.map(day => {
    const found = rows.filter(row => row.workDate.getTime() === day.date.getTime());
    const row = found[0];
    if (found.length !== 1 || row.timeZone !== 'Asia/Tehran' || row.status !== 'APPROVED' || !row.approvedByUserId || row.approvedByUserId===actor || !row.approvedAt || !Number.isFinite(row.approvedAt.getTime()) || row.approvedAt>now || row.approvedAt<day.start || ![row.workedMinutes,row.requiredMinutes].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=1440)) return {label:day.label,worked:null,required:null};
    return {label:day.label,worked:row.workedMinutes,required:row.requiredMinutes};
  });
}
export function checkedCount(value: number): number {
  if (!Number.isSafeInteger(value) || value<0) throw new Error('Invalid dashboard count');
  return value;
}
export function chartSegments(values: number[]): {start:number;length:number}[] {
  const total = values.reduce((a,b)=>a+checkedCount(b),0);
  let cursor=0;
  return values.map(value => { const length=total?value/total*100:0;const start=cursor;cursor+=length;return {start,length}; });
}

import type { AttendancePunch } from "./attendance-calculator";

const dayFormat = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"});
const dayKey = (at: Date) => {const p=dayFormat.formatToParts(at);return ["year","month","day"].map(k=>p.find(x=>x.type===k)?.value).join("-");};
export type CalendarDay = { date:string; entries:string[]; exits:string[] };
export type WorktimeCalendar = {schemaVersion:1; days:CalendarDay[]};
function validDateKey(key:string){const d=new Date(`${key}T00:00:00Z`);return /^\d{4}-\d{2}-\d{2}$/.test(key)&&Number.isFinite(+d)&&d.toISOString().slice(0,10)===key;}
/** Show actual effective punch timestamps on their civil dates, never synthetic
 * midnight events or scheduled times. Open sessions can still display entry. */
export function buildWorktimeCalendar(dates:readonly string[], streams:readonly (readonly AttendancePunch[])[], asOf:Date):WorktimeCalendar{
  if(!Number.isFinite(+asOf)||dates.length===0||dates.length>35||new Set(dates).size!==dates.length||dates.some(d=>!validDateKey(d)))throw Error("Invalid calendar scope");
  const days=new Map(dates.map(date=>[date,{date,entries:[] as string[],exits:[] as string[]} ]));
  for(const stream of streams)for(const punch of stream){
    if(punch.type!=="CHECK_IN"&&punch.type!=="CHECK_OUT")continue;
    const at=new Date(punch.occurredAt);if(!Number.isFinite(+at)||+at>+asOf)continue;
    const day=days.get(dayKey(at));if(day)(punch.type==="CHECK_IN"?day.entries:day.exits).push(at.toISOString());
  }
  return {schemaVersion:1,days:[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(d=>({...d,entries:d.entries.sort(),exits:d.exits.sort()}))};
}
export function parseWorktimeCalendar(value:unknown):WorktimeCalendar{
  if(!value||typeof value!=="object"||!("schemaVersion" in value)||value.schemaVersion!==1||!("days" in value)||!Array.isArray(value.days)||value.days.length===0||value.days.length>35)throw Error("تقویم معتبر نیست.");
  const seen=new Set<string>();
  const days=value.days.map((d:unknown):CalendarDay=>{
    if(!d||typeof d!=="object"||!("date" in d)||typeof d.date!=="string"||!validDateKey(d.date)||seen.has(d.date)||!("entries" in d)||!("exits" in d))throw Error("تاریخ تقویم معتبر نیست.");
    const date=d.date;seen.add(date);
    function stamps(items:unknown):string[]{if(!Array.isArray(items)||items.length>500||!items.every((x:unknown)=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x&&dayKey(new Date(x))===date))throw Error("ساعت تردد معتبر نیست.");return [...items].sort();}
    return {date,entries:stamps(d.entries),exits:stamps(d.exits)};
  }).sort((a,b)=>a.date.localeCompare(b.date));
  if(days.some((d,i)=>i>0&&Date.parse(d.date)-Date.parse(days[i-1].date)!==86400000))throw Error("روزهای تقویم کامل نیست.");
  return {schemaVersion:1,days};
}

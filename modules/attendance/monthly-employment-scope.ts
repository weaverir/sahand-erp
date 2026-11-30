import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";

/** Employment dates are inclusive civil @db.Date values, never UTC instants.
 * An ended employment is not a missing shift. Never silently clip historical
 * attendance, approved leave or explicit shift evidence to this window. */
export function monthlyEmploymentScope(profile: {hireDate: Date; terminationDate: Date | null}, firstDate: string, lastDate: string) {
  const dateKey = (date: Date) => {
    getTehranWorkDateBounds(date);
    return date.toISOString().slice(0,10);
  };
  const hireDate=dateKey(profile.hireDate), terminationDate=profile.terminationDate===null?null:dateKey(profile.terminationDate);
  if(terminationDate!==null&&terminationDate<hireDate)throw Error("Invalid employment dates");
  const first=dateKey(new Date(`${firstDate}T00:00:00Z`)),last=dateKey(new Date(`${lastDate}T00:00:00Z`));
  if(first!==firstDate||last!==lastDate||first>last)throw Error("Invalid period dates");
  const startsAt=+getTehranWorkDateBounds(profile.hireDate).startsAt;
  const endsAt=profile.terminationDate===null?Infinity:+getTehranWorkDateBounds(profile.terminationDate).endsAt;
  const containsOrigin=(key:string)=>key>=hireDate&&(terminationDate===null||key<=terminationDate);
  const intersectsPeriod=hireDate<=last&&(terminationDate===null||terminationDate>=first);
  // Bind employment dates for boundary months (including first/last employed day).
  const boundary=hireDate>=first||(terminationDate!==null&&terminationDate<=last);
  return {hireDate,terminationDate,startsAt,endsAt,containsOrigin,intersectsPeriod,boundary,
    evidence:{hireDate,terminationDate,firstDate:first,lastDate:last}};
}

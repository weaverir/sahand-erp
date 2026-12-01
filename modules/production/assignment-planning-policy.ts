/** Pure rules for Phase 22C. Existing legacy assignments remain single-machine. */
export const MAX_MACHINES = 8;
export type Booking = { sessionId: string; routingStepId: string | null; machineId: string; operatorUserId: string };
export type CandidateFacts = {
  sessionId: string; machineId: string; operatorUserId: string;
  machineActive: boolean; machineManaged: boolean; orderActive: boolean; stepMatches: boolean;
  operatorActive: boolean; qualified: boolean; scheduleCovered: boolean; sessionEnded: boolean;
  live: boolean; present: boolean; maxMachines: number; bookings: readonly Booking[];
};
export function assessCandidate(f: CandidateFacts) {
  const reasons: string[] = [];
  if (!f.orderActive || f.sessionEnded) reasons.push("جلسه یا دستور تولید فعال نیست.");
  if (!f.machineActive || !f.machineManaged) reasons.push("دستگاه فعال و تحت تخصیص هوشمند نیست.");
  if (!f.stepMatches) reasons.push("دستگاه با مرحله مسیر این سفارش سازگار نیست.");
  if (!f.operatorActive) reasons.push("عضویت سازمانی فعال معتبر نیست.");
  if (!f.qualified) reasons.push("صلاحیت این دستگاه و نسخه عملیات تأیید نشده است.");
  if (!f.scheduleCovered) reasons.push("برنامه هفتگی یا شیفت استثنایی الزامی مصوب با بازه جلسه سازگار نیست.");
  if (f.live && !f.present) reasons.push("حضور معتبر و باز اپراتور در شیفت جاری احراز نشده است.");
  if (f.bookings.some(b => b.machineId === f.machineId)) reasons.push("دستگاه در جلسه هم‌پوشان تخصیص دارد.");
  const own = f.bookings.filter(b => b.operatorUserId === f.operatorUserId);
  if (own.some(b => b.sessionId !== f.sessionId || b.routingStepId === null)) reasons.push("تخصیص هم‌پوشان خارج از جلسه یا تخصیص قدیمی وجود دارد.");
  if (!Number.isInteger(f.maxMachines) || f.maxMachines < 1 || f.maxMachines > MAX_MACHINES || own.length >= f.maxMachines) reasons.push("ظرفیت مجاز اپراتور تکمیل شده است.");
  return { eligible: reasons.length === 0, reasons, usedMachines: own.length, maxMachines: f.maxMachines };
}
export type Segment = { startsAt: Date; endsAt: Date };
export function scheduleCovers(segments: readonly Segment[], startsAt: Date, endsAt: Date, now: Date) {
  if (!segments.length || !(startsAt < endsAt) || segments.some(s => !(s.startsAt < s.endsAt))) return false;
  // Unpaid breaks between approved segments are allowed in planning; no live
  // assignment or custody during a gap. Do not invent a scheduled segment.
  const first = Math.min(...segments.map(s => +s.startsAt));
  const last = Math.max(...segments.map(s => +s.endsAt));
  if (first > +startsAt || last < +endsAt) return false;
  return now < startsAt || (now < endsAt && segments.some(s => s.startsAt <= now && now < s.endsAt));
}
export type PresenceEvent = { eventType: string; occurredAt: Date; source: string; geofencePassed: boolean | null; verifications: readonly {verificationType: string; status: string; provider?: string | null; details?: unknown}[] };
export type PresenceRecord = { status: string; events: readonly PresenceEvent[] };
export function verifiedPresence(records: readonly PresenceRecord[], now: Date, allowMatchOnly = false) {
  // Only raw server-verified PWA evidence. No attendance adjustments or offline
  // unverified punches are promoted to proof of physical presence.
  if (records.some(r => r.events.length > 1000)) return false;
  const open = records.filter(r => ["CHECK_IN", "BREAK_START", "BREAK_END"].includes(r.events.at(-1)?.eventType ?? ""));
  if (open.length !== 1 || open[0].status !== "OPEN") return false;
  const events = open[0].events;
  const last = events.at(-1);
  const entry = [...events].reverse().find(e => e.eventType === "CHECK_IN");
  if (!last || !entry || !["CHECK_IN", "BREAK_END"].includes(last.eventType) || last.occurredAt > now || entry.occurredAt > now || +now - +entry.occurredAt > 16 * 3600000) return false;
  if (events.some(e => e.occurredAt > now)) return false;
  const proof = (e: PresenceEvent) => {
    if (e.source !== "PWA" || e.geofencePassed !== true) return false;
    const passed = (type: string) => e.verifications.some(v => v.verificationType === type && v.status === "PASSED") && !e.verifications.some(v => v.verificationType === type && v.status !== "PASSED");
    if (!passed("GPS") || !passed("FACE")) return false;
    if (passed("LIVENESS")) return true;
    if (!allowMatchOnly || e.verifications.some(v => v.verificationType === "LIVENESS")) return false;
    return e.verifications.some(v => {
      if (v.verificationType !== "FACE" || v.status !== "PASSED" || v.provider !== "SAHAND_LOCAL_SFACE" || !v.details || typeof v.details !== "object" || Array.isArray(v.details)) return false;
      const details = v.details as Record<string, unknown>;
      return details.mode === "FACE_MATCH_ONLY" && details.livenessPerformed === false;
    });
  };
  return proof(entry) && !events.slice(events.lastIndexOf(entry) + 1).some(e => ["CHECK_OUT", "AUTO_CHECK_OUT"].includes(e.eventType));
}
export function rankCandidates<T extends {operatorUserId:string; eligible:boolean; usedMachines:number; maxMachines:number}>(rows: readonly T[]): T[] {
  return rows.filter(r => r.eligible).slice().sort((a,b) => a.usedMachines - b.usedMachines || (b.maxMachines-b.usedMachines)-(a.maxMachines-a.usedMachines) || (a.operatorUserId < b.operatorUserId ? -1 : a.operatorUserId > b.operatorUserId ? 1 : 0));
}

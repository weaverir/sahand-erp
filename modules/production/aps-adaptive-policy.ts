/** Advisory empirical throughput; never an approved standard or execution authorization. */
import type { Rate, Slot } from './aps-policy.ts';
import { parseQuantity, printQuantity } from './execution-policy.ts';

export const ADAPTIVE_DAYS = 30;
export const ADAPTIVE_LIMIT = 3000;
export type AdaptiveObservation = {
  id: string; machineId: string; stepId: string; assignmentStepId: string | null;
  sessionId: string; status: string; unit: string; good: string | null; rejected: string | null;
  start: Date | null; end: Date | null; verifiedAt: Date | null;
  sessionStart: Date; sessionEnd: Date; verifiedReports: number;
};
export type AdaptiveRate = {
  standardId: string; machine: string; machineId: string; stepId: string; version: number;
  standard: string; observed: string | null; suggested: string | null;
  samples: number; sessions: number; hours: number;
  state: 'LEARNED' | 'INSUFFICIENT' | 'INVALID' | 'ZERO' | 'LIMIT';
};
export function learnAdaptiveRates(slots: readonly Slot[], standards: readonly Rate[], observations: readonly AdaptiveObservation[], now: Date) {
  const unique = [...new Map(slots.map(s => [s.standardId, s])).values()];
  const since = +now - ADAPTIVE_DAYS * 86400000;
  const duplicate = new Set(observations.map(o => o.id)).size !== observations.length;
  const rows: AdaptiveRate[] = unique.map(s => {
    const base: AdaptiveRate = { standardId: s.standardId, machine: s.machine, machineId: s.machineId, stepId: s.stepId, version: s.version,
      standard: s.rate, observed: null, suggested: null, samples: 0, sessions: 0, hours: 0, state: 'INSUFFICIENT' };
    if (observations.length > ADAPTIVE_LIMIT) return {...base, state:'LIMIT'};
    const matches = standards.filter(r => r.id === s.standardId && r.machineId === s.machineId && r.stepId === s.stepId && r.version === s.version && r.rate === s.rate && r.status === 'ACTIVE' && r.unit === 'PIECE');
    const rate = matches[0];
    if (duplicate || matches.length !== 1 || !rate.activated || !Number.isFinite(+rate.activated) || +rate.activated > +now || !rate.approver || rate.approver === rate.creator) return {...base,state:'INVALID'};
    const floor = Math.max(since,+rate.activated);
    const sample = observations.filter(o => o.machineId === s.machineId && o.stepId === s.stepId && (o.start === null || +o.start >= floor)).sort((a,b) => +(a.start??0) - +(b.start??0));
    let good = BigInt(0), elapsed = BigInt(0), prevEnd = -Infinity;
    const sessions = new Set<string>();
    try {
      for (const o of sample) {
        if (!o.id || !o.sessionId || o.assignmentStepId !== s.stepId || o.status !== 'VERIFIED' || o.unit !== 'PIECE' || o.verifiedReports !== 1 || !o.start || !o.end || !o.verifiedAt ||
            ![o.start,o.end,o.verifiedAt,o.sessionStart,o.sessionEnd].every(d => Number.isFinite(+d)) || +o.start < floor || +o.start < prevEnd || +o.start < +o.sessionStart || +o.end > +o.sessionEnd || +o.end <= +o.start || +o.verifiedAt < +o.end || +o.verifiedAt > +now) throw new Error('Invalid observation');
        good += parseQuantity(o.good,'PIECE',false);
        parseQuantity(o.rejected,'PIECE',false);
        elapsed += BigInt(+o.end - +o.start);
        sessions.add(o.sessionId); prevEnd = +o.end;
      }
      const summary = {...base,samples:sample.length,sessions:sessions.size,hours:Number(elapsed)/3600000};
      if (sample.length < 5 || sessions.size < 3 || elapsed < BigInt(7200000)) return summary;
      const observed = good * BigInt(3600000) / elapsed;
      const nominal = parseQuantity(s.rate,'METER');
      if (observed === BigInt(0)) return {...summary,observed:'0',state:'ZERO'};
      return {...summary,observed:printQuantity(observed),suggested:printQuantity(observed < nominal ? observed : nominal),state:'LEARNED'};
    } catch { return {...base,state:'INVALID'}; }
  });
  const learned = rows.filter(r=>r.state==='LEARNED').length;
  // Only missing sample evidence may fall back to standard; invalid/zero/capped data suppress the scenario.
  const usable = learned > 0 && rows.every(r=>r.state==='LEARNED'||r.state==='INSUFFICIENT');
  return {days:ADAPTIVE_DAYS,rows,learned,fallback:rows.filter(r=>r.state==='INSUFFICIENT').length,usable};
}
export type AdaptiveResult = ReturnType<typeof learnAdaptiveRates>;

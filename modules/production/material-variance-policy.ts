import { parseQuantity, printQuantity, unit, type Unit } from "./execution-policy.ts";

export class MaterialVarianceError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 409) {
    super(message); this.name = "MaterialVarianceError"; this.statusCode = statusCode;
  }
}
const fail = (message: string): never => { throw new MaterialVarianceError(message); };
const ZERO = BigInt(0), SCALE = BigInt(10000), PERCENT = BigInt(1000000);
const counted = new Set<Unit>(["PIECE", "BOX", "ROLL", "SET"]);
const signed = (n: bigint) => n < ZERO ? `-${printQuantity(-n)}` : printQuantity(n);
const ceil = (a: bigint, b: bigint) => (a + b - BigInt(1)) / b;
function qty(value: string, u: Unit, positive = false) { return parseQuantity(value, unit(u), positive); }
function unique(values: string[]) { return new Set(values).size === values.length; }

export type VarianceInput = {
  status: string; targetFinishedPieces: number; productUnit: Unit;
  bom: { status: string; matchesProduct: boolean; lines: { itemId: string; unit: Unit; quantity: string; wastePercentage: string; optional: boolean }[] };
  route: { matchesProduct: boolean; steps: { id: string; sequence: number; outputUnit: Unit | null }[] };
  lines: { id: string; itemId: string; batchId: string; batchItemId: string; unit: Unit; quantity: string }[];
  stages: { id: string; routingStepId: string; sequence: number; status: string; outputUnit: Unit; good: string | null; rejected: string | null;
    acceptedBy: string | null; submittedBy: string | null; verifiedBy: string | null; supervisorId: string; operatorId: string;
    reports: { id: string; revision: number; status: string; reporter: string; reviewer: string | null; reviewed: boolean;
      lines: { kitLineId: string; consumed: string; scrap: string; observed: string }[] }[];
  }[];
  returns: { status: string; requestedBy: string; receivedBy: string | null; received: boolean;
    lines: { kitLineId: string; sourceBatchId: string; receivedBatchId: string | null; quantity: string }[] }[];
};

/** Direct, version-linked BOM only. Never infer historical standards from the issued budget. */
export function evaluateMaterialVariance(input: VarianceInput) {
  if (!["ISSUED", "ACCEPTED"].includes(input.status)) fail("پک هنوز از انبار خارج نشده است.");
  if (!Number.isSafeInteger(input.targetFinishedPieces) || input.targetFinishedPieces < 1 || input.targetFinishedPieces > 1000000) fail("تعداد هدف پک معتبر نیست.");
  if (!input.route.matchesProduct || !input.route.steps.length || !unique(input.route.steps.map(s => s.id)) || !unique(input.route.steps.map(s => String(s.sequence)))) fail("مسیر تولید معتبر نیست.");
  const route = [...input.route.steps].sort((a,b) => a.sequence-b.sequence);
  if (!route.every((s,i) => s.sequence === i+1)) fail("ترتیب مسیر تولید ناقص است.");
  if (!input.lines.length || !unique(input.lines.map(l=>l.id))) fail("ردیف‌های تخصیص پک معتبر نیست.");
  const lineState = new Map(input.lines.map(l => {
    if (l.batchItemId !== l.itemId) fail("هویت بچ تخصیص مغایرت دارد.");
    return [l.id, { ...l, allocated:qty(l.quantity,l.unit,true), consumed:ZERO, scrap:ZERO, returned:ZERO }] as [string, typeof l & {allocated:bigint;consumed:bigint;scrap:bigint;returned:bigint}];
  }));
  const itemUnits = new Map<string,Unit>();
  for (const l of lineState.values()) { if(itemUnits.has(l.itemId) && itemUnits.get(l.itemId)!==l.unit) fail("واحد مواد یکسان نیست."); itemUnits.set(l.itemId,l.unit); }
  const stages = [...input.stages].sort((a,b)=>a.sequence-b.sequence);
  if (stages.length > route.length || !unique(stages.map(s=>s.id)) || stages.some((s,i)=>s.sequence!==route[i].sequence||s.routingStepId!==route[i].id||(route[i].outputUnit!==null&&s.outputUnit!==route[i].outputUnit))) fail("تحویل ایستگاه با مسیر نسخه سفارش مطابقت ندارد.");
  if (input.status !== "ACCEPTED" && stages.length) fail("پک تحویل‌گرفته نشده دارای سابقه ایستگاه است.");
  let prefixComplete = true, verifiedStages = 0;
  const stageRows = stages.map(s => {
    const reports = [...s.reports].sort((a,b)=>b.revision-a.revision);
    if (!unique(reports.map(r=>String(r.revision))) || reports.some(r=>!Number.isSafeInteger(r.revision)||r.revision<1||!["VERIFIED","SUBMITTED","REJECTED"].includes(r.status))) fail("نسخه گزارش مصرف معتبر نیست.");
    const latest = reports[0];
    const approved = reports.filter(r=>r.status==="VERIFIED");
    if (approved.length > 1 || (approved.length && latest?.id !== approved[0].id)) fail("چند گزارش تأییدشده یا گزارش جایگزین نامعتبر وجود دارد.");
    const trusted = latest?.status === "VERIFIED";
    if (trusted && (!prefixComplete || s.status!=="VERIFIED" || !s.verifiedBy || !s.submittedBy || s.submittedBy!==s.acceptedBy || s.verifiedBy===s.submittedBy || latest.reporter!==s.acceptedBy || s.operatorId!==s.acceptedBy || latest.reviewer!==s.supervisorId || latest.reviewer===latest.reporter || !latest.reviewed)) fail("زنجیره امضا و تأیید مصرف ناقص است.");
    if (!trusted && stages.some(other=>other.sequence>s.sequence)) fail("انتقال بعدی بدون گزارش مصرف تأییدشده وجود دارد.");
    const details = latest ? latest.lines.map(l=>{
      const state = lineState.get(l.kitLineId);
      if (!state) return fail("گزارش حاوی ماده خارج از پک است.");
      const before = state.allocated-state.consumed-state.scrap;
      const consumed = qty(l.consumed,state.unit), scrap=qty(l.scrap,state.unit), observed=qty(l.observed,state.unit);
      if (consumed+scrap>before) fail("مصرف و ضایعات بیش از مانده تخصیص است.");
      const expected=before-consumed-scrap, difference=observed-expected;
      if (trusted && difference!==ZERO) fail("گزارش امضاشده با مانده فیزیکی مطابقت ندارد.");
      return {kitLineId:l.kitLineId,itemId:state.itemId,unit:state.unit,consumed:printQuantity(consumed),scrap:printQuantity(scrap),expectedRemaining:printQuantity(expected),observedRemaining:printQuantity(observed),observationDifference:signed(difference)};
    }) : [];
    if(latest && (latest.lines.length!==lineState.size || !unique(latest.lines.map(l=>l.kitLineId)))) fail("گزارش مصرف فاقد تمام ردیف‌های یکتای پک است.");
    if(trusted) {
      for(const l of details){const state=lineState.get(l.kitLineId)!;state.consumed+=qty(l.consumed,state.unit);state.scrap+=qty(l.scrap,state.unit);}
      verifiedStages++;
    } else prefixComplete=false;
    return {id:s.id,sequence:s.sequence,status:s.status,reportStatus:latest?.status??null,revision:latest?.revision??null,trusted,details};
  });
  const complete = input.status==="ACCEPTED" && stages.length===route.length && prefixComplete;
  const final = stages[stages.length-1];
  let goodPieces: bigint | null = null;
  if(complete && final.outputUnit==="PIECE" && input.productUnit==="PIECE" && route[route.length-1].outputUnit==="PIECE" && final.good!==null && final.rejected!==null) {
    const good=qty(final.good,"PIECE"), rejected=qty(final.rejected,"PIECE");
    if(good+rejected<=BigInt(input.targetFinishedPieces)*SCALE)goodPieces=good/SCALE;
  }
  const received = input.returns.filter(r=>r.status==="RECEIVED");
  const pending = input.returns.filter(r=>r.status==="REQUESTED");
  if(received.length+pending.length>1)fail("چند برگشت فعال برای پک وجود دارد.");
  if(received.length) {
    const r=received[0];
    if(!complete||!r.received||!r.receivedBy||r.requestedBy===r.receivedBy||!unique(r.lines.map(l=>l.kitLineId))||!unique(r.lines.flatMap(l=>l.receivedBatchId?[l.receivedBatchId]:[])) || r.lines.length!==lineState.size)fail("سند دریافت برگشت معتبر نیست.");
    for(const l of r.lines){const state=lineState.get(l.kitLineId);if(!state||state.batchId!==l.sourceBatchId||l.receivedBatchId===l.sourceBatchId)return fail("هویت بچ برگشت معتبر نیست.");const n=qty(l.quantity,state.unit);if((n===ZERO&&l.receivedBatchId!==null)||(n>ZERO&&!l.receivedBatchId)||n!==state.allocated-state.consumed-state.scrap)fail("برگشت با مانده تأییدشده مطابقت ندارد.");state.returned=n;}
    if([...lineState.values()].some(l=>l.returned!==l.allocated-l.consumed-l.scrap))fail("دریافت برگشت تمام مانده را پوشش نمی‌دهد.");
  }
  const items = new Map<string,{unit:Unit;allocated:bigint;consumed:bigint;scrap:bigint;returned:bigint}>();
  for(const l of lineState.values()){const total=items.get(l.itemId)??{unit:l.unit,allocated:ZERO,consumed:ZERO,scrap:ZERO,returned:ZERO};total.allocated+=l.allocated;total.consumed+=l.consumed;total.scrap+=l.scrap;total.returned+=l.returned;items.set(l.itemId,total);}
  // BOM decimals can be fractional per finished piece even for countable materials. Round only the total budget.
  const standards=new Map<string,{unit:Unit;net:bigint;budget:bigint;perPiece:bigint;waste:bigint}>();
  let bomIssue: string | null=null;
  try {
    if(input.productUnit!=="PIECE"||!input.bom.matchesProduct||!["APPROVED","OBSOLETE"].includes(input.bom.status)||!input.bom.lines.length||!unique(input.bom.lines.map(l=>l.itemId))||input.bom.lines.some(l=>l.optional))fail("BOM مستقیم نسخه سفارش برای مقایسه معتبر نیست.");
    for(const l of input.bom.lines){const u=unit(l.unit);const perPiece=qty(l.quantity,"METER",true);const waste=qty(l.wastePercentage,"METER");if(waste>PERCENT)fail("درصد پرت BOM نامعتبر است.");const net=perPiece*BigInt(input.targetFinishedPieces);const quantum=counted.has(u)?SCALE:BigInt(1);const budget=ceil(net*(PERCENT+waste),PERCENT*quantum)*quantum;standards.set(l.itemId,{unit:u,net,budget,perPiece,waste});}
    if(items.size!==standards.size||[...items].some(([id,l])=>standards.get(id)?.unit!==l.unit))fail("مواد یا واحدهای تخصیص با BOM مستقیم نسخه سفارش یکسان نیستند.");
  }catch(e){bomIssue=e instanceof Error?e.message:"BOM نامعتبر است.";standards.clear();}
  const baselineMatchesAllocation = !bomIssue && [...items].every(([id,l])=>standards.get(id)?.budget===l.allocated);
  const rows=[...items].map(([itemId,l])=>{const ref=standards.get(itemId);const actual=l.consumed+l.scrap;const remaining=l.allocated-actual;const netGood=ref&&goodPieces!==null?ref.perPiece*goodPieces:null;
    return {itemId,unit:l.unit,allocated:printQuantity(l.allocated),consumed:printQuantity(l.consumed),scrap:printQuantity(l.scrap),actual:printQuantity(actual),remaining:printQuantity(remaining),returned:printQuantity(l.returned),notReturned:printQuantity(remaining-l.returned),targetNet:ref?printQuantity(ref.net):null,targetBudget:ref?printQuantity(ref.budget):null,allocationDifference:ref?signed(l.allocated-ref.budget):null,actualVsBudget:complete&&ref?signed(actual-ref.budget):null,goodNet:netGood===null?null:printQuantity(netGood),actualVsGoodNet:netGood===null?null:signed(actual-netGood)};});
  return {complete,verifiedStages,totalStages:route.length,goodPieces:goodPieces===null?null:goodPieces.toString(),bomIssue,baselineMatchesAllocation,returnStatus:received.length?"RECEIVED":pending.length?"REQUESTED":"NONE",rows,stages:stageRows};
}

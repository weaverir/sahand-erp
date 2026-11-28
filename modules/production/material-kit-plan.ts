/** Pure read-only kit planning. A kit is a demand group, NOT a posted stock issue or scannable QR. */
export type KitMaterial = { itemId: string; sku: string; name: string; unit: string; perFinishedUnit: string; wastePercentage: string };
export type KitPlanningInput = { workOrderId: string; orderNumber: string; status: string; plannedQuantity: string; bomStatus: string; materials: KitMaterial[] };
const SCALE = BigInt(10000);
const PERCENT_BASE = BigInt(100) * SCALE;
const COUNTED_UNITS = new Set(["PIECE","BOX","ROLL","SET"]);
const DECIMAL_RE = /^(0|[1-9][0-9]{0,13})(?:\.([0-9]{1,4}))?$/;
function parse(value: string): bigint {
  const m = DECIMAL_RE.exec(value);
  if (!m) throw new Error("مقدار غیرمجاز در BOM یا دستور تولید.");
  return BigInt(m[1]) * SCALE + BigInt((m[2] ?? "").padEnd(4,"0"));
}
function print(v: bigint) {
  const frac = String(v % SCALE).padStart(4,"0").replace(/0+$/,'');
  return `${v/SCALE}${frac?'.'+frac:''}`;
}
function up(a: bigint, b: bigint) { return (a+b-BigInt(1))/b; }
function requiredForKit(q: string, waste: string, units: string, kitCount: number): string {
  const perUnit = parse(q), percent = parse(waste);
  if (perUnit <= BigInt(0) || percent < BigInt(0) || percent > PERCENT_BASE) throw new Error("مقدار یا ضایعات BOM معتبر نیست.");
  const numerator = perUnit * BigInt(kitCount) * (PERCENT_BASE + percent);
  let result = up(numerator,PERCENT_BASE);
  if (COUNTED_UNITS.has(units)) result = up(result,SCALE)*SCALE;
  return print(result);
}
export function planWorkOrderKits(input: KitPlanningInput) {
  if (input.status !== "RELEASED" && input.status !== "IN_PROGRESS") throw new Error("دستور ساخت هنوز برای تحویل مواد آزاد نشده است.");
  if (input.bomStatus !== "APPROVED") throw new Error("BOM دستور ساخت تأیید نشده است.");
  if (!input.workOrderId || !input.orderNumber || input.materials.length===0 || input.materials.length>100) throw new Error("دستور یا مواد BOM معتبر نیست.");
  const planned = parse(input.plannedQuantity);
  if(planned===BigInt(0) || planned % SCALE!==BigInt(0)) throw new Error("تعداد محصول نهایی باید صحیح و مثبت باشد.");
  const total = planned / SCALE;
  if(total>BigInt(10000)) throw new Error("برای دستورهای بیش از ۱۰٬۰۰۰ عدد، صفحه‌بندی کیت‌ها لازم است.");
  const count = Number(up(total,BigInt(100)));
  const materialIds = new Set<string>();
  for(const m of input.materials){
    if(!m.itemId || !m.unit || materialIds.has(m.itemId))throw new Error("مواد BOM تکراری یا بدون شناسه‌اند.");
    materialIds.add(m.itemId);
    requiredForKit(m.perFinishedUnit,m.wastePercentage,m.unit,100);
  }
  const kits=Array.from({length:count},(_,i)=>{
    const remaining=Number(total)-i*100;
    const target=Math.min(100,remaining);
    return {
      planKey:`${input.workOrderId}:KIT:${String(i+1).padStart(4,'0')}`,
      sequence:i+1,
      targetFinishedPieces:target,
      status:"PLAN_ONLY" as const,
      materials:input.materials.map(m=>({
        itemId:m.itemId,sku:m.sku,name:m.name,unit:m.unit,
        required:requiredForKit(m.perFinishedUnit,m.wastePercentage,m.unit,target),
        handling:COUNTED_UNITS.has(m.unit)?"COUNTED" as const:"MEASURED_BULK" as const,
      })),
    };
  });
  return {workOrderId:input.workOrderId, orderNumber:input.orderNumber, plannedPieces:Number(total),kitSize:100,kits, notice:"کیت‌ها فقط برنامه‌اند؛ هیچ QR فیزیکی، حواله، رزرو یا تحویل واقعی ثبت نشده است."};
}

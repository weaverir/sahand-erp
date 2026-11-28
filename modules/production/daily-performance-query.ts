import { DailyTargetError, parseTargetDay, workDay } from "./daily-target-policy.ts";
import { ID } from "./execution-policy.ts";
export const DAILY_PERFORMANCE_PERMISSIONS = ["production.work_order.view", "production.performance.target.view", "production.performance.view"] as const;
export function parseDailyPerformanceQuery(params: URLSearchParams, now = new Date()) {
  if ([...params.keys()].some(k => !["day", "assignment", "summary"].includes(k) || params.getAll(k).length !== 1)) throw new DailyTargetError("فیلتر گزارش نامعتبر است.",400);
  const day = parseTargetDay(new URLSearchParams(params.has("day") ? [["day",params.get("day")!]] : []),now);
  const assignment = params.get("assignment");
  if (day.toISOString().slice(0,10)>workDay(now) || (assignment!==null&&!ID.test(assignment))) throw new DailyTargetError("تاریخ آینده یا شناسه نامعتبر است.",400);
  if (params.has("summary") && (params.get("summary") !== "1" || assignment === null)) throw new DailyTargetError("فیلتر تجمیع نامعتبر است.",400);
  return {day,assignment,...(params.has("summary")?{summary:true as const}:{})};
}

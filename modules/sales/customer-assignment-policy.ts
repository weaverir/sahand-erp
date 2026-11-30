import { CustomerDirectoryError } from "./customer-directory-policy";
import { validCustomerId } from "./customer-profile-policy";
export const CUSTOMER_ASSIGN = "sales.customer.assign";
export const ASSIGNMENT_EVENT = "CUSTOMER_ASSIGNMENT_CHANGED";
export const MAX_CUSTOMER_SHARES = 50;
export type AssignmentGrant = { allowed: boolean; scopes: readonly string[] };
export type AssignmentInput = { revision: number; ownerUserId: string | null; shareIds: string[]; reason: string };
export function canManageAssignment(view: AssignmentGrant, assign: AssignmentGrant) {
  return view.allowed && view.scopes.includes("ALL") && assign.allowed && assign.scopes.includes("ALL");
}
export function recipientEligibility(grant: AssignmentGrant) {
  return { canOwn: grant.allowed && (grant.scopes.includes("ALL") || grant.scopes.includes("OWN")), canShare: grant.allowed && (grant.scopes.includes("ALL") || grant.scopes.includes("ASSIGNED")) };
}
export function parseAssignmentInput(raw: Record<string, unknown>): AssignmentInput {
  const fail = (): never => { throw new CustomerDirectoryError("اطلاعات تخصیص نامعتبر است.", 400); };
  if (Object.keys(raw).length !== 4 || Object.keys(raw).some(k => !["revision", "ownerUserId", "shareIds", "reason"].includes(k))) return fail();
  const { revision, ownerUserId, shareIds, reason } = raw;
  if (typeof revision !== "string" || !/^(0|[1-9]\d{0,9})$/.test(revision) || Number(revision) >= 2147483647) return fail();
  if (typeof ownerUserId !== "string" || typeof shareIds !== "string" || shareIds.length > 8000 || typeof reason !== "string" || reason.length > 500 || !reason.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(reason)) return fail();
  let ids: unknown;
  try { ids = JSON.parse(shareIds); } catch { return fail(); }
  if (!Array.isArray(ids) || ids.length > MAX_CUSTOMER_SHARES || !ids.every((id): id is string => typeof id === "string")) return fail();
  const normalized = ids.map(validCustomerId).sort();
  const owner = ownerUserId === "" ? null : validCustomerId(ownerUserId);
  if (new Set(normalized).size !== normalized.length || (owner !== null && normalized.includes(owner))) return fail();
  return { revision: Number(revision), ownerUserId: owner, shareIds: normalized, reason: reason.trim() };
}
export function assignmentChanged(current: { ownerUserId: string | null; shareIds: string[] }, next: AssignmentInput) {
  const prior = [...current.shareIds].sort();
  return current.ownerUserId !== next.ownerUserId || prior.length !== next.shareIds.length || prior.some((id, index) => id !== next.shareIds[index]);
}

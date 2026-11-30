/** Pure view projections. The API remains the only source of access and deadline state. */
export type MailTab = "inbox" | "sent" | "referrals" | "archive" | "all";
export type WorkspaceAssignment = { id: string; organizationUnit: { name: string } };
export type WorkspaceLetter = {
  id: string; subject: string; priority: string; status: string; senderAssignmentId: string;
  currentReviewerAssignmentId: string | null; revisionPending?: boolean;
  referrals: readonly { targetAssignmentId: string; status: string; deadlineState: string }[];
};
export type MailFilters = { query: string; priority: string; status: string; deadline: string; unit: string };
export const emptyMailFilters: MailFilters = { query: "", priority: "", status: "", deadline: "", unit: "" };
export function normalizeMailSearch(value: string) {
  return value.normalize("NFKC").replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}
export function letterFlags(letter: WorkspaceLetter, ids: ReadonlySet<string>) {
  const own = letter.referrals.filter(r => ids.has(r.targetAssignmentId));
  const pending = letter.status === "PENDING";
  const reviewer = !!letter.currentReviewerAssignmentId && ids.has(letter.currentReviewerAssignmentId);
  const waiting = letter.referrals.some(r => r.status === "PENDING");
  const myReferral = pending && own.some(r => r.status === "PENDING");
  const myRevision = pending && !!letter.revisionPending && ids.has(letter.senderAssignmentId);
  return { inbox: reviewer && pending && !letter.revisionPending || myRevision || myReferral || own.some(r => r.status === "INFORMATIONAL"),
    sent: ids.has(letter.senderAssignmentId), referrals: own.length > 0 || reviewer && letter.referrals.length > 0,
    archive: letter.status === "CLOSED" || letter.status === "REJECTED", reviewer, waiting, myReferral,
    canDecide: pending && reviewer && !waiting && !letter.revisionPending, myRevision,
    overdue: pending && own.some(r => r.status === "PENDING" && r.deadlineState === "OVERDUE"),
    dueSoon: pending && own.some(r => r.status === "PENDING" && r.deadlineState === "DUE_SOON") };
}
export function mailboxView<T extends WorkspaceLetter>(letters: readonly T[], assignments: readonly WorkspaceAssignment[], tab: MailTab, filters: MailFilters) {
  const ids = new Set(assignments.map(a => a.id));
  const unitIds = new Set(assignments.filter(a => a.organizationUnit.name === filters.unit).map(a => a.id));
  const counts = { inbox: 0, sent: 0, referrals: 0, archive: 0, all: letters.length };
  const summary = { pending: 0, closed: 0, rejected: 0, other: 0, overdue: 0 };
  const query = normalizeMailSearch(filters.query);
  const rows = letters.filter(letter => {
    const flags = letterFlags(letter, ids);
    for (const key of ["inbox", "sent", "referrals", "archive"] as const) if (flags[key]) counts[key]++;
    if (letter.status === "PENDING") summary.pending++;
    else if (letter.status === "CLOSED") summary.closed++;
    else if (letter.status === "REJECTED") summary.rejected++;
    else summary.other++;
    if (flags.overdue) summary.overdue++;
    if (tab !== "all" && !flags[tab]) return false;
    if (query && !normalizeMailSearch(letter.subject).includes(query) && !normalizeMailSearch(letter.id).includes(query)) return false;
    if (filters.priority && letter.priority !== filters.priority || filters.status && letter.status !== filters.status) return false;
    if (filters.deadline === "OVERDUE" && !flags.overdue || filters.deadline === "DUE_SOON" && !flags.dueSoon) return false;
    if (filters.unit && !unitIds.has(letter.senderAssignmentId) && !(letter.currentReviewerAssignmentId && unitIds.has(letter.currentReviewerAssignmentId)) && !letter.referrals.some(r => unitIds.has(r.targetAssignmentId))) return false;
    return true;
  });
  return { rows, counts, summary };
}

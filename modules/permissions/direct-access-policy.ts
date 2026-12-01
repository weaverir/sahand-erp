/** Protected keys are never delegated through the ordinary access editor. */
export const protectedRoleKeys = ["system_admin", "super_admin"] as const;
export const businessSystemRoleKeys = ["hr_manager", "ceo", "ceo_deputy", "production_manager", "section_supervisor", "production_shift_supervisor"] as const;
export const directScopes = ["ALL", "OWN", "DEPARTMENT", "ASSIGNED"] as const;
export type DirectScope = typeof directScopes[number];
export function isProtectedRole(key: string) {
  return (protectedRoleKeys as readonly string[]).includes(key);
}
export function canAssignDirectRole(role: {key: string; isSystem: boolean; isActive: boolean}) {
  return role.isActive && !isProtectedRole(role.key) &&
    (!role.isSystem || (businessSystemRoleKeys as readonly string[]).includes(role.key));
}
export function canEditRole(role: {key: string; isSystem: boolean; isActive: boolean}) {
  return role.isActive && !role.isSystem && !isProtectedRole(role.key);
}
export function isDirectScope(value: unknown): value is DirectScope {
  return typeof value === "string" && (directScopes as readonly string[]).includes(value);
}

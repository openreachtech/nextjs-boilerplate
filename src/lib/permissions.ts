import type { CustomerAccess } from "@/lib/api";

export type Permission = "read" | "write";

export function isPermission(value: string): value is Permission {
  return value === "read" || value === "write";
}

export const READ_OPERATIONS: ReadonlySet<string> = new Set(["list_items"]);

export function permissionsOf(customer: CustomerAccess | null): ReadonlySet<Permission> {
  if (customer === null) return new Set();
  return customer.can_write ? new Set<Permission>(["read", "write"]) : new Set<Permission>(["read"]);
}

export function canCall(
  permissions: ReadonlySet<Permission>,
  operation: string,
  readOperations: ReadonlySet<string> = READ_OPERATIONS,
): boolean {
  return permissions.has("write") || (permissions.has("read") && readOperations.has(operation));
}

import type { CustomerAccess, MeResponse, MeUser } from "@/lib/api";
import { permissionsOf, type Permission } from "@/lib/permissions";

export type SessionData = {
  user: MeUser;
  userName: string;
  customers: CustomerAccess[];
  selectedCustomer: CustomerAccess | null;
  permissions: ReadonlySet<Permission>;
  canWrite: boolean;
};

export type Session = SessionData & {
  selectCustomer: (customerId: number) => void;
  signOut: () => Promise<void>;
};

export function pickCustomer(
  customers: readonly CustomerAccess[],
  preferredId: number | null,
): CustomerAccess | null {
  if (customers.length === 0) return null;
  if (preferredId !== null) {
    const match = customers.find((customer) => customer.id === preferredId);
    if (match !== undefined) return match;
  }
  return customers[0];
}

export function sessionOf(me: MeResponse, preferredCustomerId: number | null = null): SessionData {
  const selectedCustomer = pickCustomer(me.customers, preferredCustomerId);
  const permissions = permissionsOf(selectedCustomer);
  return {
    user: me.user,
    userName: me.user.username,
    customers: me.customers,
    selectedCustomer,
    permissions,
    canWrite: selectedCustomer?.can_write ?? false,
  };
}

export function describeAccess(customer: CustomerAccess): string {
  return customer.can_write ? customer.name : `${customer.name} (read only)`;
}

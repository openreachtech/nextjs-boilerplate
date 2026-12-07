function customerKey(userId: number): string {
  return `selectedCustomer:${userId}`;
}

export function readSelectedCustomerId(userId: number): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(customerKey(userId));
    if (raw === null || !/^\d+$/.test(raw)) return null;
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function writeSelectedCustomerId(userId: number, customerId: number | null): void {
  if (typeof window === "undefined") return;
  try {
    const key = customerKey(userId);
    if (customerId === null) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, String(customerId));
  } catch {
    // noop
  }
}

import { describe, expect, it } from "vitest";

import { describeAccess, pickCustomer, sessionOf } from "@/lib/session";

const CUSTOMERS = [
  { id: 1, name: "Acme", can_write: true },
  { id: 2, name: "Beta", can_write: false },
];

const ME = {
  user: { id: 9, username: "alice", email: "alice@example.com" },
  customers: CUSTOMERS,
};

describe("pickCustomer", () => {
  it("picks the preferred customer when it exists", () => {
    expect(pickCustomer(CUSTOMERS, 2)).toEqual(CUSTOMERS[1]);
  });

  it("falls back to the first customer when the preferred id is missing or stale", () => {
    expect(pickCustomer(CUSTOMERS, null)).toEqual(CUSTOMERS[0]);
    expect(pickCustomer(CUSTOMERS, 999)).toEqual(CUSTOMERS[0]);
  });

  it("returns null when the user has no customers", () => {
    expect(pickCustomer([], 1)).toBeNull();
  });
});

describe("sessionOf", () => {
  it("derives canWrite and permissions from the picked customer", () => {
    const writerSession = sessionOf(ME, 1);
    expect(writerSession.userName).toBe("alice");
    expect(writerSession.selectedCustomer).toEqual(CUSTOMERS[0]);
    expect(writerSession.canWrite).toBe(true);
    expect(writerSession.permissions.has("write")).toBe(true);

    const readerSession = sessionOf(ME, 2);
    expect(readerSession.selectedCustomer).toEqual(CUSTOMERS[1]);
    expect(readerSession.canWrite).toBe(false);
    expect(readerSession.permissions.has("read")).toBe(true);
    expect(readerSession.permissions.has("write")).toBe(false);
  });

  it("sets selectedCustomer to null and grants no permissions when customers is empty", () => {
    const emptySession = sessionOf({ user: ME.user, customers: [] });
    expect(emptySession.selectedCustomer).toBeNull();
    expect(emptySession.canWrite).toBe(false);
    expect(emptySession.permissions.size).toBe(0);
  });
});

describe("describeAccess", () => {
  it("names a writable account by its name alone", () => {
    expect(describeAccess(CUSTOMERS[0])).toBe("Acme");
  });

  it("marks a read-only account", () => {
    expect(describeAccess(CUSTOMERS[1])).toBe("Beta (read only)");
  });
});

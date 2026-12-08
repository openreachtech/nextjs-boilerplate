import { describe, expect, it } from "vitest";

import { canCall, isPermission, permissionsOf, READ_OPERATIONS, type Permission } from "@/lib/permissions";

describe("isPermission", () => {
  it("accepts only read and write", () => {
    expect(isPermission("read")).toBe(true);
    expect(isPermission("write")).toBe(true);
    expect(isPermission("admin")).toBe(false);
  });
});

describe("permissionsOf", () => {
  it("grants no permissions when no customer is selected", () => {
    expect([...permissionsOf(null)]).toEqual([]);
  });

  it("grants read only when can_write is false", () => {
    expect([...permissionsOf({ id: 2, name: "Beta", can_write: false })]).toEqual(["read"]);
  });

  it("grants read and write when can_write is true", () => {
    expect([...permissionsOf({ id: 1, name: "Acme", can_write: true })]).toEqual(["read", "write"]);
  });
});

describe("canCall", () => {
  it("lists list_items in READ_OPERATIONS and denies unlisted operations for read-only callers", () => {
    const readOnly: ReadonlySet<Permission> = new Set(["read"]);
    expect(READ_OPERATIONS.has("list_items")).toBe(true);
    expect(canCall(readOnly, "list_items")).toBe(true);
    expect(canCall(readOnly, "create_item")).toBe(false);
    expect(canCall(readOnly, "unknown_operation")).toBe(false);
  });

  it("allows a user with write permission to call any operation", () => {
    const writer: ReadonlySet<Permission> = new Set(["read", "write"]);
    expect(canCall(writer, "list_items")).toBe(true);
    expect(canCall(writer, "create_item")).toBe(true);
  });

  it("denies every operation when no permissions are granted", () => {
    const empty: ReadonlySet<Permission> = new Set();
    expect(canCall(empty, "list_items")).toBe(false);
    expect(canCall(empty, "create_item")).toBe(false);
  });
});

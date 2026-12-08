import { describe, expect, it } from "vitest";

import { formatCreatedAt, itemStatusLabel } from "@/lib/itemFormat";

describe("itemStatusLabel", () => {
  it("maps internal status values to display words", () => {
    expect(itemStatusLabel("active")).toBe("Active");
    expect(itemStatusLabel("archived")).toBe("Archived");
  });
});

describe("formatCreatedAt", () => {
  it("formats an ISO instant as UTC date and time", () => {
    expect(formatCreatedAt("2026-10-12T10:05:00+00:00")).toBe("2026-10-12 10:05 UTC");
  });

  it("returns a dash for an unparseable timestamp", () => {
    expect(formatCreatedAt("not-a-date")).toBe("-");
  });
});

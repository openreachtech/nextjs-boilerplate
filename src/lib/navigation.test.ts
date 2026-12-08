import { describe, expect, it } from "vitest";

import { isActivePath } from "@/lib/navigation";

describe("isActivePath", () => {
  it("matches exact paths regardless of trailing slash", () => {
    expect(isActivePath("/", "/")).toBe(true);
    expect(isActivePath("/settings/", "/settings")).toBe(true);
    expect(isActivePath("/settings", "/")).toBe(false);
  });
});

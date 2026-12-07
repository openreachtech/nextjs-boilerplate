import { describe, expect, it } from "vitest";

import { pageState } from "@/lib/pagination";

describe("pageState", () => {
  it("computes first page bounds and next offset", () => {
    expect(pageState(0, 10, 12, 10)).toEqual({
      currentPage: 1,
      pageCount: 2,
      hasPrevious: false,
      hasNext: true,
      previousOffset: 0,
      nextOffset: 10,
      startItem: 1,
      endItem: 10,
    });
  });

  it("computes last page bounds and previous offset", () => {
    expect(pageState(10, 10, 12, 2)).toEqual({
      currentPage: 2,
      pageCount: 2,
      hasPrevious: true,
      hasNext: false,
      previousOffset: 0,
      nextOffset: 10,
      startItem: 11,
      endItem: 12,
    });
  });

  it("handles empty totals cleanly", () => {
    expect(pageState(0, 10, 0, 0)).toEqual({
      currentPage: 1,
      pageCount: 1,
      hasPrevious: false,
      hasNext: false,
      previousOffset: 0,
      nextOffset: 0,
      startItem: 0,
      endItem: 0,
    });
  });
});

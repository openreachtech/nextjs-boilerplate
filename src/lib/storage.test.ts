import { afterEach, describe, expect, it, vi } from "vitest";

import { clearAllSelectedCustomers, readSelectedCustomerId, writeSelectedCustomerId } from "@/lib/storage";

function stubLocalStorage() {
  const store = new Map<string, string>();
  const localStorage = {
    get length() {
      return store.size;
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  vi.stubGlobal("window", { localStorage });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("selected customer storage", () => {
  it("returns null when window is unavailable", () => {
    expect(readSelectedCustomerId(1)).toBeNull();
  });

  it("scopes stored customer ids per user id", () => {
    stubLocalStorage();
    writeSelectedCustomerId(1, 10);
    writeSelectedCustomerId(2, 20);

    expect(readSelectedCustomerId(1)).toBe(10);
    expect(readSelectedCustomerId(2)).toBe(20);
  });

  it("removes the key when cleared with null", () => {
    stubLocalStorage();
    writeSelectedCustomerId(1, 10);
    writeSelectedCustomerId(1, null);

    expect(readSelectedCustomerId(1)).toBeNull();
  });

  it("clears every selectedCustomer key while leaving unrelated keys intact", () => {
    const store = stubLocalStorage();
    writeSelectedCustomerId(1, 10);
    writeSelectedCustomerId(2, 20);
    store.set("unrelatedKey", "keep");

    clearAllSelectedCustomers();

    expect(readSelectedCustomerId(1)).toBeNull();
    expect(readSelectedCustomerId(2)).toBeNull();
    expect(store.get("unrelatedKey")).toBe("keep");
  });

  it("ignores non-integer or non-positive stored values", () => {
    const store = stubLocalStorage();
    store.set("selectedCustomer:1", "abc");
    expect(readSelectedCustomerId(1)).toBeNull();

    store.set("selectedCustomer:1", "0");
    expect(readSelectedCustomerId(1)).toBeNull();
  });
});

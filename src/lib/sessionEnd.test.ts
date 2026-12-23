import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cancelSignOut, expectSession, startSignOut, takeSessionEnded } from "@/lib/sessionEnd";

function stubSessionStorage() {
  const store = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  vi.stubGlobal("window", { sessionStorage });
}

describe("takeSessionEnded", () => {
  beforeEach(() => {
    stubSessionStorage();
    takeSessionEnded();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("answers false on a first visit", () => {
    expect(takeSessionEnded()).toBe(false);
  });

  it("answers true once for a session that was expected", () => {
    expectSession();

    expect(takeSessionEnded()).toBe(true);
    expect(takeSessionEnded()).toBe(false);
  });

  it("answers true for a session expected before the page was loaded again", async () => {
    expectSession();
    vi.resetModules();
    const reloaded = await import("@/lib/sessionEnd");

    expect(reloaded.takeSessionEnded()).toBe(true);
  });

  it("answers false once the person signs out", () => {
    expectSession();
    startSignOut();

    expect(takeSessionEnded()).toBe(false);
  });

  it("answers false when an older answer arrives during the sign-out", () => {
    expectSession();
    startSignOut();
    expectSession();

    expect(takeSessionEnded()).toBe(false);
  });

  it("answers true when the session ends after a sign-out that failed", () => {
    expectSession();
    startSignOut();
    cancelSignOut();

    expect(takeSessionEnded()).toBe(true);
  });

  it("answers true for the session that follows a sign-out", () => {
    expectSession();
    startSignOut();
    takeSessionEnded();
    expectSession();

    expect(takeSessionEnded()).toBe(true);
  });

  it("still answers within the page where the browser refuses the storage", () => {
    vi.stubGlobal("window", {
      get sessionStorage() {
        throw new Error("The storage is refused.");
      },
    });
    expectSession();

    expect(takeSessionEnded()).toBe(true);
    expect(takeSessionEnded()).toBe(false);
  });
});

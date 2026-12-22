import { beforeEach, describe, expect, it } from "vitest";

import { expectSession, takeSessionEnded } from "@/lib/sessionEnd";

describe("takeSessionEnded", () => {
  beforeEach(() => {
    expectSession(false);
  });

  it("answers false on a first visit", () => {
    expect(takeSessionEnded()).toBe(false);
  });

  it("answers true once for a session that was expected", () => {
    expectSession(true);

    expect(takeSessionEnded()).toBe(true);
    expect(takeSessionEnded()).toBe(false);
  });

  it("answers false once the person signs out", () => {
    expectSession(true);
    expectSession(false);

    expect(takeSessionEnded()).toBe(false);
  });
});

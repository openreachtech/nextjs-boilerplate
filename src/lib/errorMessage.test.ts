import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/api";
import {
  isAborted,
  isAccountRefusal,
  isNonRetryableActionRefusal,
  isPermissionError,
  isRejectedArguments,
  isUnauthorized,
  isUnsupportedAction,
  KNOWN_CODES,
  loginErrorMessage,
  permissionMessage,
  technicalDetail,
  userMessage,
} from "@/lib/errorMessage";

describe("userMessage", () => {
  it("passes through a human-readable sentence from the backend for a domain code", () => {
    expect(userMessage(new ApiError("not_found", "No such item for this customer.", 200))).toBe(
      "No such item for this customer.",
    );
  });

  it("blocks raw JSON, HTTP statuses and exception messages", () => {
    const raw = [
      new TypeError("fetch failed"),
      new Error('{"detail":"x"}'),
      new ApiError("bad_response", "HTTP 502"),
      new ApiError("custom_code", '{"error":"boom"}'),
    ];
    for (const error of raw) {
      expect(userMessage(error)).not.toMatch(/[{}]|HTTP|502|fetch failed/);
    }
  });

  it("falls back to the generic sentence when a domain error has no sentence", () => {
    expect(userMessage(new ApiError("something_new", "  "))).toMatch(/^Something went wrong/);
    expect(userMessage(new ApiError("something_new", "snake_case_key"))).toMatch(/^Something went wrong/);
  });

  it("never lets internal vocabulary into a known code sentence", () => {
    for (const code of KNOWN_CODES) {
      expect(userMessage(new ApiError(code, "x"))).not.toMatch(/[{}]|https?:|Error|undefined/);
    }
  });
});

describe("loginErrorMessage", () => {
  it("shows the backend detail on a 400 or 401 login refusal", () => {
    expect(loginErrorMessage(new ApiError("unauthorized", "Invalid username or password.", 401))).toBe(
      "Invalid username or password.",
    );
  });

  it("falls back to a login-specific sentence when 401 has no safe detail", () => {
    expect(loginErrorMessage(new ApiError("unauthorized", "HTTP 401", 401))).toMatch(
      /username or password/,
    );
  });

  it("tells the user to reload on a 403 CSRF refusal instead of showing internal CSRF text", () => {
    const sentence = loginErrorMessage(new ApiError("forbidden", "CSRF verification failed.", 403));
    expect(sentence).toBe("Reload the page and try again.");
    expect(sentence).not.toMatch(/CSRF/);
  });

  it("uses the standard network sentence when the backend is unreachable", () => {
    expect(loginErrorMessage(new ApiError("network", "The server could not be reached."))).toMatch(
      /could not be reached/,
    );
  });
});

describe("permissionMessage", () => {
  it("explains write permission for the named scope", () => {
    expect(permissionMessage("Acme")).toBe(
      "This action needs write permission on Acme. Ask an administrator if you need it.",
    );
  });

  it("adds reload guidance when a previously offered control was refused", () => {
    expect(permissionMessage("Acme", { hadAccess: true })).toContain("Your permission may have changed.");
  });

  it("reports withdrawn access", () => {
    expect(permissionMessage("Acme", { withdrawn: true })).toContain("no longer have access");
  });
});

describe("predicates", () => {
  it("detects aborted errors", () => {
    expect(isAborted(new ApiError("aborted", "x"))).toBe(true);
    expect(isAborted(new ApiError("network", "x"))).toBe(false);
    expect(isAborted(new Error("aborted"))).toBe(false);
  });

  it("detects unauthorized errors by code or 401 status", () => {
    expect(isUnauthorized(new ApiError("unauthorized", "x", 401))).toBe(true);
    expect(isUnauthorized(new ApiError("session_expired", "x", 401))).toBe(true);
    expect(isUnauthorized(new ApiError("forbidden", "x", 403))).toBe(false);
  });

  it("detects unsupported action and non-retryable 400 refusals", () => {
    expect(isUnsupportedAction(new ApiError("unknown_action", "Unknown action.", 200))).toBe(true);
    expect(isUnsupportedAction(new ApiError("bad_request", "unknown action: list_items", 400))).toBe(true);
    expect(isUnsupportedAction(new ApiError("bad_request", "The X-Customer-Id header is required.", 400))).toBe(false);

    expect(isNonRetryableActionRefusal(new ApiError("unknown_action", "x", 200))).toBe(true);
    expect(isNonRetryableActionRefusal(new ApiError("bad_request", "x", 400))).toBe(true);
    expect(isNonRetryableActionRefusal(new ApiError("server_error", "x", 500))).toBe(false);
  });

  it("detects permission errors", () => {
    expect(isPermissionError(new ApiError("forbidden", "x", 403))).toBe(true);
    expect(isPermissionError(new ApiError("unauthorized", "x", 401))).toBe(true);
    expect(isPermissionError(new ApiError("not_found", "x"))).toBe(false);
  });

  it("detects account refusals", () => {
    expect(isAccountRefusal(new ApiError("forbidden", "x", 403))).toBe(true);
    expect(isAccountRefusal(new ApiError("bad_request", "x", 400))).toBe(true);
    expect(isAccountRefusal(new ApiError("unauthorized", "x", 401))).toBe(false);
  });

  it("detects rejected arguments", () => {
    expect(isRejectedArguments(new ApiError("invalid_arguments", "", 200))).toBe(true);
    expect(isRejectedArguments(new ApiError("bad_request", "x", 400))).toBe(false);
  });
});

describe("technicalDetail", () => {
  it("formats ApiError code and message", () => {
    expect(technicalDetail(new ApiError("not_found", "No such item."))).toBe("not_found: No such item.");
  });

  it("truncates long details at 500 characters", () => {
    expect(technicalDetail(new ApiError("x", "y".repeat(900))).length).toBe(500);
  });
});

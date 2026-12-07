import { afterEach, describe, expect, it, vi } from "vitest";

import {
  _call,
  ApiError,
  apiFetch,
  getCustomerId,
  getMe,
  listItems,
  login,
  logout,
  readCsrfToken,
  setCustomerId,
  setUnauthorizedHandler,
} from "@/lib/api";

const ACTION = "list_items";

function answer(body: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
}

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn<typeof fetch>(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response.clone()),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function stubCookies(cookie: string) {
  vi.stubGlobal("document", { cookie });
}

function headerRecord(init?: RequestInit): Record<string, string> {
  return Object.fromEntries(new Headers(init?.headers).entries());
}

async function failureOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    return error as ApiError;
  }
  throw new Error("the call did not fail");
}

afterEach(() => {
  vi.unstubAllGlobals();
  setCustomerId(null);
  setUnauthorizedHandler(null);
});

describe("readCsrfToken", () => {
  it("returns null when no cookie is present", () => {
    expect(readCsrfToken("")).toBeNull();
    expect(readCsrfToken("sessionid=abc")).toBeNull();
  });

  it("extracts and decodes the csrftoken cookie", () => {
    expect(readCsrfToken("sessionid=abc; csrftoken=tok%2B123%3D; theme=dark")).toBe("tok+123=");
  });

  it("reads from global document when no cookie string is passed", () => {
    stubCookies("csrftoken=from-doc");
    expect(readCsrfToken()).toBe("from-doc");
  });
});

describe("apiFetch", () => {
  it("omits X-CSRFToken on GET, HEAD and OPTIONS even when csrftoken is set", async () => {
    stubCookies("csrftoken=secret-token");
    const fetchMock = stubFetch(answer({ ok: true }));

    for (const method of ["GET", "HEAD", "OPTIONS"] as const) {
      await apiFetch("/api/v1/me", { method });
    }

    for (const [, init] of fetchMock.mock.calls) {
      expect(new Headers(init?.headers).get("x-csrftoken")).toBeNull();
    }
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "sends X-CSRFToken on %s requests when csrftoken cookie is set",
    async (method) => {
      stubCookies("csrftoken=token-42");
      const fetchMock = stubFetch(answer({ ok: true }));

      await apiFetch("/api/v1/example", { method, body: { a: 1 } });
      const [, init] = fetchMock.mock.calls[0];
      expect(new Headers(init?.headers).get("x-csrftoken")).toBe("token-42");
    },
  );

  it("sets X-Customer-Id once from setCustomerId and omits it after clearing", async () => {
    const fetchMock = stubFetch(answer({ ok: true }));

    expect(getCustomerId()).toBeNull();
    await apiFetch("/api/v1/me");
    setCustomerId(7);
    expect(getCustomerId()).toBe(7);
    await apiFetch("/api/v1/me");
    setCustomerId(null);
    await apiFetch("/api/v1/me");

    const headers = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers));
    expect(headers[0].get("x-customer-id")).toBeNull();
    expect(headers[1].get("x-customer-id")).toBe("7");
    expect(headers[2].get("x-customer-id")).toBeNull();
  });

  it("keeps detail and fields from a 4xx route refusal", async () => {
    stubFetch(
      answer(
        {
          detail: "Check the form fields.",
          fields: { username: ["This field is required."] },
        },
        400,
      ),
    );

    const failure = await failureOf(apiFetch("/api/v1/login", { method: "POST", body: {} }));
    expect(failure.code).toBe("bad_request");
    expect(failure.status).toBe(400);
    expect(failure.message).toBe("Check the form fields.");
    expect(failure.fields).toEqual({ username: ["This field is required."] });
  });

  it("honors an optional machine code beside detail on a 4xx refusal", async () => {
    stubFetch(answer({ code: "rate_limited", detail: "Too many attempts." }, 429));
    const failure = await failureOf(apiFetch("/api/v1/login", { method: "POST", body: {} }));
    expect([failure.code, failure.status, failure.message]).toEqual(["rate_limited", 429, "Too many attempts."]);
  });

  it("returns undefined for 204 No Content", async () => {
    stubFetch(answer(null, 204));
    expect(await apiFetch("/api/v1/logout", { method: "POST" })).toBeUndefined();
  });

  it("does not parse a response body for HEAD requests", async () => {
    stubFetch(new Response(null, { status: 200 }));
    expect(await apiFetch("/api/v1/me", { method: "HEAD" })).toBeUndefined();
  });

  it("deduplicates lowercase caller account and CSRF headers via Headers", async () => {
    stubCookies("csrftoken=fresh-csrf");
    setCustomerId(7);
    const fetchMock = stubFetch(answer({ ok: true }));

    await apiFetch("/api/v1/example", {
      method: "POST",
      body: { a: 1 },
      headers: { "x-customer-id": "999", "x-csrftoken": "stale-csrf" },
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toBeInstanceOf(Headers);
    const headers = new Headers(init?.headers);
    expect(headers.get("x-customer-id")).toBe("7");
    expect(headers.get("x-csrftoken")).toBe("fresh-csrf");
  });

  it("clears the customer id and notifies the unauthorized handler on 401 outside login", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    setCustomerId(7);
    stubFetch(answer({ detail: "Sign in to continue." }, 401));

    const failure = await failureOf(_call(ACTION));
    expect(failure.status).toBe(401);
    expect(getCustomerId()).toBeNull();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does not invoke the unauthorized handler on a 401 from /api/v1/login", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    stubFetch(answer({ detail: "Invalid username or password." }, 401));

    const failure = await failureOf(login({ username: "alice", password: "wrong" }));
    expect(failure.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it("ignores a late 401 from a request started before a newer login session", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);

    let resolveStaleMe!: (value: Response) => void;
    const staleMePromise = new Promise<Response>((resolve) => {
      resolveStaleMe = resolve;
    });

    const me = {
      user: { id: 1, username: "alice", email: "alice@example.com" },
      customers: [{ id: 10, name: "Acme", can_write: true }],
    };

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url === "/api/v1/me") return staleMePromise;
      if (url === "/api/v1/login") return Promise.resolve(answer(me));
      return Promise.resolve(answer({ detail: "Sign in to continue." }, 401));
    });
    vi.stubGlobal("fetch", fetchMock);

    const staleRequest = getMe();
    await login({ username: "alice", password: "secret" });
    setCustomerId(10);

    resolveStaleMe(answer({ detail: "Sign in to continue." }, 401));
    const staleFailure = await failureOf(staleRequest);

    expect(staleFailure.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
    expect(getCustomerId()).toBe(10);

    const currentFailure = await failureOf(_call(ACTION));
    expect(currentFailure.status).toBe(401);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(getCustomerId()).toBeNull();
  });
});

describe("_call", () => {
  it("returns the unwrapped result of a successful envelope", async () => {
    stubFetch(answer({ ok: true, action: ACTION, isError: false, result: { items: [] } }));
    expect(await _call(ACTION)).toEqual({ items: [] });
  });

  it("posts action and arguments as JSON with credentials and CSRF header even for read actions", async () => {
    stubCookies("csrftoken=read-csrf");
    setCustomerId(12);
    const fetchMock = stubFetch(answer({ ok: true, action: ACTION, isError: false, result: {} }));

    await _call(ACTION, { limit: 20, offset: 0 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/call");
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("same-origin");
    expect(headerRecord(init)).toEqual({
      "content-type": "application/json",
      "x-customer-id": "12",
      "x-csrftoken": "read-csrf",
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      action: ACTION,
      arguments: { limit: 20, offset: 0 },
    });
  });

  it("sends an empty arguments object when none are given", async () => {
    const fetchMock = stubFetch(answer({ ok: true, action: ACTION, isError: false, result: {} }));
    await _call(ACTION);
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init?.body as string)).toEqual({ action: ACTION, arguments: {} });
  });

  it("throws ApiError with code, message and status 200 when isError is true", async () => {
    stubFetch(
      answer({
        ok: false,
        action: ACTION,
        isError: true,
        result: { error: "not_found", message: "No such item." },
      }),
    );

    const failure = await failureOf(_call(ACTION));
    expect([failure.code, failure.message, failure.status]).toEqual(["not_found", "No such item.", 200]);
    expect(failure.fields).toBeUndefined();
  });

  it("preserves fields on ApiError when isError carries validation errors", async () => {
    stubFetch(
      answer({
        ok: false,
        action: ACTION,
        isError: true,
        result: {
          error: "invalid_arguments",
          fields: {
            limit: ["Enter a number from 1 to 100."],
            "filter.status": ["Unsupported status."],
          },
        },
      }),
    );

    const failure = await failureOf(_call(ACTION));
    expect(failure.code).toBe("invalid_arguments");
    expect(failure.status).toBe(200);
    expect(failure.fields).toEqual({
      limit: ["Enter a number from 1 to 100."],
      "filter.status": ["Unsupported status."],
    });
  });

  it("throws a coded error for a 4xx refusal carrying detail", async () => {
    stubFetch(answer({ detail: "You do not have access to this customer." }, 403));
    const failure = await failureOf(_call(ACTION));
    expect([failure.code, failure.status, failure.message]).toEqual([
      "forbidden",
      403,
      "You do not have access to this customer.",
    ]);
  });

  it.each([
    [400, "bad_request"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "http_error"],
    [500, "server_error"],
  ])("maps HTTP %i to %s", async (status, code) => {
    stubFetch(answer({ detail: "x" }, status));
    expect((await failureOf(_call(ACTION))).code).toBe(code);
  });

  it("codes a non-JSON refusal by its status alone", async () => {
    stubFetch(answer("<html>oops</html>", 502));
    const failure = await failureOf(_call(ACTION));
    expect([failure.code, failure.status]).toEqual(["server_error", 502]);
  });

  it("throws bad_response for a 200 response that is not JSON", async () => {
    stubFetch(answer("<html>oops</html>"));
    expect((await failureOf(_call(ACTION))).code).toBe("bad_response");
  });

  it("throws bad_response for a 200 response that is not an envelope", async () => {
    stubFetch(answer({ hello: "world" }));
    expect((await failureOf(_call(ACTION))).code).toBe("bad_response");
  });

  it("throws bad_response when isError is true without a string error code", async () => {
    stubFetch(answer({ ok: false, action: ACTION, isError: true, result: { message: "boom" } }));
    expect((await failureOf(_call(ACTION))).code).toBe("bad_response");
  });

  it("throws network when fetch rejects with a connection error", async () => {
    stubFetch(new TypeError("fetch failed"));
    expect((await failureOf(_call(ACTION))).code).toBe("network");
  });

  it("throws aborted when fetch rejects with AbortError", async () => {
    const aborted = new Error("aborted");
    aborted.name = "AbortError";
    stubFetch(aborted);
    expect((await failureOf(_call(ACTION))).code).toBe("aborted");
  });

  it("forwards the abort signal to fetch", async () => {
    const fetchMock = stubFetch(answer({ ok: true, action: ACTION, isError: false, result: {} }));
    const controller = new AbortController();
    await _call(ACTION, {}, controller.signal);
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.signal).toBe(controller.signal);
  });
});

describe("auth routes", () => {
  it("getMe fetches /api/v1/me without CSRF header and returns the payload", async () => {
    stubCookies("csrftoken=csrf-1");
    const me = {
      user: { id: 1, username: "alice", email: "alice@example.com" },
      customers: [{ id: 10, name: "Acme", can_write: true }],
    };
    const fetchMock = stubFetch(answer(me));

    expect(await getMe()).toEqual(me);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/me");
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("x-csrftoken")).toBeNull();
  });

  it("getMe throws unauthorized on 401", async () => {
    stubFetch(answer({ detail: "Sign in to continue." }, 401));
    expect((await failureOf(getMe())).code).toBe("unauthorized");
  });

  it("login posts credentials to /api/v1/login with CSRF header and returns MeResponse", async () => {
    stubCookies("csrftoken=csrf-login");
    const me = {
      user: { id: 1, username: "alice", email: "alice@example.com" },
      customers: [{ id: 10, name: "Acme", can_write: true }],
    };
    const fetchMock = stubFetch(answer(me));

    const response = await login({ username: "alice", password: "secret" });
    expect(response).toEqual(me);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/login");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("x-csrftoken")).toBe("csrf-login");
    expect(JSON.parse(init?.body as string)).toEqual({ username: "alice", password: "secret" });
  });

  it("logout posts to /api/v1/logout with CSRF header", async () => {
    stubCookies("csrftoken=csrf-logout");
    const fetchMock = stubFetch(answer(null, 204));

    await logout();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/logout");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("x-csrftoken")).toBe("csrf-logout");
  });
});

describe("listItems", () => {
  const sampleResult = {
    items: [
      {
        id: 1001,
        code: "STUB-1001",
        name: "Stub Item 1001",
        status: "active" as const,
        created_at: "2026-10-12T10:00:00+00:00",
      },
      {
        id: 1002,
        code: "STUB-1002",
        name: "Stub Item 1002",
        status: "archived" as const,
        created_at: "2026-10-11T10:00:00+00:00",
      },
    ],
    limit: 10,
    offset: 0,
    total: 12,
  };

  function envelopeOf(result: unknown, isError = false) {
    return answer({ ok: !isError, action: "list_items", isError, result });
  }

  it("posts list_items with limit, offset, CSRF header, and account header, then unwraps the result", async () => {
    stubCookies("csrftoken=read-post-csrf");
    setCustomerId(7);
    const fetchMock = stubFetch(envelopeOf(sampleResult));

    const result = await listItems({ limit: 10, offset: 20 });

    expect(result).toEqual(sampleResult);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/call");
    expect(init?.method).toBe("POST");
    expect(headerRecord(init)).toEqual({
      "content-type": "application/json",
      "x-customer-id": "7",
      "x-csrftoken": "read-post-csrf",
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      action: "list_items",
      arguments: { limit: 10, offset: 20 },
    });
  });

  it("sends empty arguments when limit and offset are omitted", async () => {
    const fetchMock = stubFetch(envelopeOf(sampleResult));

    await listItems();

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init?.body as string)).toEqual({
      action: "list_items",
      arguments: {},
    });
  });

  it("preserves validation fields when list_items returns invalid_arguments", async () => {
    stubFetch(
      envelopeOf(
        {
          error: "invalid_arguments",
          fields: { limit: ["Enter a whole number from 1 to 100."] },
        },
        true,
      ),
    );

    const failure = await failureOf(listItems({ limit: 0 }));
    expect(failure.code).toBe("invalid_arguments");
    expect(failure.fields).toEqual({ limit: ["Enter a whole number from 1 to 100."] });
  });

  it("forwards the abort signal to fetch", async () => {
    const fetchMock = stubFetch(envelopeOf(sampleResult));
    const controller = new AbortController();

    await listItems({ limit: 10, offset: 0 }, controller.signal);

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.signal).toBe(controller.signal);
  });
});

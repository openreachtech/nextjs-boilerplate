import type { Page, Route } from "@playwright/test";

import type { CustomerAccess, ItemSummary, ListItemsResult, MeResponse, MeUser } from "../../src/lib/api";

export type ListItemsFailureMode = "server_error" | "unknown_action" | "unauthorized" | false;

export type Scenario = {
  signedIn?: boolean;
  user?: MeUser;
  customers?: CustomerAccess[];
  itemCount?: number;
  failingMe?: boolean;
  failingListItems?: ListItemsFailureMode;
  failingLogout?: boolean;
  waitBeforeLogin?: Promise<void>;
  waitBeforeLogout?: Promise<void>;
};

export type RecordedCall = {
  path: string;
  method: string;
  operation: string | null;
  arguments: Record<string, unknown> | null;
  headers: Record<string, string>;
};

function callSignature(call: RecordedCall): string {
  return JSON.stringify([call.method, call.path, call.operation, call.arguments]);
}

export function collapseConsecutiveDuplicates(calls: readonly RecordedCall[]): RecordedCall[] {
  const collapsed: RecordedCall[] = [];
  let previous: string | null = null;
  for (const call of calls) {
    const signature = callSignature(call);
    if (signature !== previous) {
      collapsed.push(call);
      previous = signature;
    }
  }
  return collapsed;
}

export function csrfTokenForVersion(version: number): string {
  return `mock-csrf-token-${version}`;
}

export const INITIAL_CSRF_TOKEN = csrfTokenForVersion(0);

const CSRF_HEADER = "x-csrftoken";
const CUSTOMER_HEADER = "x-customer-id";

const DEFAULT_CUSTOMERS: CustomerAccess[] = [
  { id: 1, name: "Acme", can_write: true },
  { id: 2, name: "Beta", can_write: false },
];

const DEFAULT_ITEM_COUNT = 12;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_OFFSET = 1_000_000;

const VALID_USERNAME = "alice";
const VALID_PASSWORD = "correct-password";

function csrfCookieHeaders(token: string): Record<string, string> {
  return { "set-cookie": `csrftoken=${token}; Path=/; SameSite=Lax` };
}

function refuse(
  route: Route,
  status: number,
  detail: string,
  extraHeaders: Record<string, string> = {},
  fields?: Record<string, string[]>,
) {
  const body = fields ? { detail, fields } : { detail };
  return route.fulfill({ status, headers: extraHeaders, json: body });
}

function buildItems(count: number): ItemSummary[] {
  return Array.from({ length: count }, (_, index) => {
    const number = 1001 + index;
    const day = String(Math.max(1, 28 - (index % 28))).padStart(2, "0");
    return {
      id: number,
      code: `STUB-${number}`,
      name: `Stub Item ${number}`,
      status: index % 3 === 1 ? "archived" : "active",
      created_at: `2026-10-${day}T10:00:00+00:00`,
    };
  });
}

function isWholeNumberInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export async function installMock(page: Page, scenario: Scenario = {}) {
  let isSignedIn = scenario.signedIn ?? true;
  let csrfVersion = 0;
  let currentCsrfToken = csrfTokenForVersion(csrfVersion);
  let failingMe = scenario.failingMe ?? false;
  let failingListItems: ListItemsFailureMode = scenario.failingListItems ?? false;
  let holdNextMe = false;
  let releaseHeldMe: (() => void) | null = null;

  let currentUser: MeUser = scenario.user ?? {
    id: 1,
    username: VALID_USERNAME,
    email: "alice@example.com",
  };
  let customers = scenario.customers ?? DEFAULT_CUSTOMERS;
  const items = buildItems(scenario.itemCount ?? DEFAULT_ITEM_COUNT);
  const calls: RecordedCall[] = [];

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const rawBody = method === "POST" ? request.postData() : null;
    const body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : null;

    calls.push({
      path,
      method,
      operation: typeof body?.action === "string" ? body.action : null,
      arguments: (body?.arguments as Record<string, unknown> | undefined) ?? null,
      headers: request.headers(),
    });

    if (path === "/api/v1/me" && method === "GET") {
      if (holdNextMe) {
        holdNextMe = false;
        const wasSignedIn = isSignedIn;
        const answer: MeResponse = { user: currentUser, customers };
        await new Promise<void>((resolve) => {
          releaseHeldMe = resolve;
        });
        if (!wasSignedIn) {
          return refuse(route, 401, "Sign in to continue.");
        }
        return route.fulfill({ status: 200, headers: csrfCookieHeaders(currentCsrfToken), json: answer });
      }
      if (failingMe) {
        return refuse(route, 500, "Internal server error.", csrfCookieHeaders(currentCsrfToken));
      }
      if (!isSignedIn) {
        return refuse(route, 401, "Sign in to continue.", csrfCookieHeaders(currentCsrfToken));
      }
      const me: MeResponse = { user: currentUser, customers };
      return route.fulfill({ status: 200, headers: csrfCookieHeaders(currentCsrfToken), json: me });
    }

    if (path === "/api/v1/login" && method === "POST") {
      await scenario.waitBeforeLogin;
      if (request.headers()[CSRF_HEADER] !== currentCsrfToken) {
        return refuse(route, 403, "CSRF verification failed.");
      }
      const username = typeof body?.username === "string" ? body.username.trim() : "";
      const password = typeof body?.password === "string" ? body.password : "";
      const fields: Record<string, string[]> = {};
      if (!username) fields.username = ["This field may not be blank."];
      if (!password) fields.password = ["This field may not be blank."];
      if (Object.keys(fields).length > 0) {
        return refuse(route, 400, "Invalid credentials payload.", {}, fields);
      }
      if (username !== VALID_USERNAME || password !== VALID_PASSWORD) {
        return refuse(route, 401, "Invalid username or password.");
      }
      isSignedIn = true;
      csrfVersion += 1;
      currentCsrfToken = csrfTokenForVersion(csrfVersion);
      const me: MeResponse = { user: currentUser, customers };
      return route.fulfill({ status: 200, headers: csrfCookieHeaders(currentCsrfToken), json: me });
    }

    if (path === "/api/v1/logout" && method === "POST") {
      await scenario.waitBeforeLogout;
      if (request.headers()[CSRF_HEADER] !== currentCsrfToken) {
        return refuse(route, 403, "CSRF verification failed.");
      }
      if (!isSignedIn) {
        return refuse(route, 401, "Sign in to continue.");
      }
      if (scenario.failingLogout) {
        return refuse(route, 500, "Internal server error.");
      }
      isSignedIn = false;
      return route.fulfill({ status: 200, json: { ok: true } });
    }

    if (path === "/api/v1/call" && method === "POST") {
      if (request.headers()[CSRF_HEADER] !== currentCsrfToken) {
        return refuse(route, 403, "CSRF verification failed.");
      }
      if (!isSignedIn) {
        return refuse(route, 401, "Sign in to continue.");
      }
      const customerHeader = request.headers()[CUSTOMER_HEADER];
      if (!customerHeader || !/^\d+$/.test(customerHeader)) {
        return refuse(route, 400, "The X-Customer-Id header is required.");
      }
      const customerId = Number(customerHeader);
      if (!customers.some((customer) => customer.id === customerId)) {
        return refuse(route, 403, "You do not have access to this customer.");
      }
      const action = typeof body?.action === "string" ? body.action : "";
      const actionArguments = (body?.arguments as Record<string, unknown> | undefined) ?? {};

      if (action === "list_items") {
        if (failingListItems === "unauthorized") {
          isSignedIn = false;
          return refuse(route, 401, "Sign in to continue.");
        }
        if (failingListItems === "unknown_action") {
          return refuse(route, 400, "unknown action: list_items");
        }
        if (failingListItems === "server_error") {
          return refuse(route, 500, "Internal server error.");
        }
        const limit = "limit" in actionArguments ? actionArguments.limit : DEFAULT_LIMIT;
        const offset = "offset" in actionArguments ? actionArguments.offset : 0;
        const fields: Record<string, string[]> = {};
        if (!isWholeNumberInRange(limit, 1, MAX_LIMIT)) {
          fields.limit = ["Enter a whole number from 1 to 100."];
        }
        if (!isWholeNumberInRange(offset, 0, MAX_OFFSET)) {
          fields.offset = ["Enter a whole number from 0 to 1000000."];
        }
        if (Object.keys(fields).length > 0) {
          return route.fulfill({
            status: 200,
            json: { ok: false, action: "list_items", isError: true, result: { error: "invalid_arguments", fields } },
          });
        }
        const result: ListItemsResult = {
          items: items.slice(offset as number, (offset as number) + (limit as number)),
          limit: limit as number,
          offset: offset as number,
          total: items.length,
        };
        return route.fulfill({
          status: 200,
          json: { ok: true, action: "list_items", isError: false, result },
        });
      }

      return refuse(route, 400, `unknown action: ${action}`);
    }

    return refuse(route, 404, `No mock handler for ${method} ${path}.`);
  });

  return {
    calls,
    setFailingMe(value: boolean) {
      failingMe = value;
    },
    setFailingListItems(value: ListItemsFailureMode) {
      failingListItems = value;
    },
    setCurrentUser(user: MeUser, nextCustomers?: CustomerAccess[]) {
      currentUser = user;
      if (nextCustomers !== undefined) {
        customers = nextCustomers;
      }
    },
    endSession() {
      isSignedIn = false;
    },
    holdNextMeRequest() {
      holdNextMe = true;
    },
    releaseNextMeRequest() {
      releaseHeldMe?.();
      releaseHeldMe = null;
    },
  };
}

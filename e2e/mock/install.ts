import type { Page, Route } from "@playwright/test";

import type { CustomerAccess, MeResponse } from "../../src/lib/api";

export type Scenario = {
  signedIn?: boolean;
  customers?: CustomerAccess[];
  failingMe?: boolean;
  failingLogout?: boolean;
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

const CSRF_TOKEN = "mock-csrf-token";
const CSRF_HEADER = "x-csrftoken";
const CUSTOMER_HEADER = "x-customer-id";

const DEFAULT_CUSTOMERS: CustomerAccess[] = [
  { id: 1, name: "Acme", can_write: true },
  { id: 2, name: "Beta", can_write: false },
];

const VALID_USERNAME = "alice";
const VALID_PASSWORD = "correct-password";

function csrfCookieHeaders(): Record<string, string> {
  return { "set-cookie": `csrftoken=${CSRF_TOKEN}; Path=/; SameSite=Lax` };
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

export async function installMock(page: Page, scenario: Scenario = {}) {
  let isSignedIn = scenario.signedIn ?? true;
  let failingMe = scenario.failingMe ?? false;

  const user = { id: 1, username: VALID_USERNAME, email: "alice@example.com" };
  const customers = scenario.customers ?? DEFAULT_CUSTOMERS;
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
      if (failingMe) {
        return refuse(route, 500, "Internal server error.", csrfCookieHeaders());
      }
      if (!isSignedIn) {
        return refuse(route, 401, "Sign in to continue.", csrfCookieHeaders());
      }
      const me: MeResponse = { user, customers };
      return route.fulfill({ status: 200, headers: csrfCookieHeaders(), json: me });
    }

    if (path === "/api/v1/login" && method === "POST") {
      if (request.headers()[CSRF_HEADER] !== CSRF_TOKEN) {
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
      const me: MeResponse = { user, customers };
      return route.fulfill({ status: 200, headers: csrfCookieHeaders(), json: me });
    }

    if (path === "/api/v1/logout" && method === "POST") {
      if (request.headers()[CSRF_HEADER] !== CSRF_TOKEN) {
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
      if (request.headers()[CSRF_HEADER] !== CSRF_TOKEN) {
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
      return refuse(route, 400, `unknown action: ${action}`);
    }

    return refuse(route, 404, `No mock handler for ${method} ${path}.`);
  });

  return {
    calls,
    setFailingMe(value: boolean) {
      failingMe = value;
    },
  };
}

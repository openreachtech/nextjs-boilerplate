export type FieldErrors = Record<string, string[]>;

export type MeUser = {
  id: number;
  username: string;
  email: string;
};

export type CustomerAccess = {
  id: number;
  name: string;
  can_write: boolean;
};

export type MeResponse = {
  user: MeUser;
  customers: CustomerAccess[];
};

export type LoginCredentials = {
  username: string;
  password: string;
};

export type ItemStatus = "active" | "archived";

export type ItemSummary = {
  id: number;
  code: string;
  name: string;
  status: ItemStatus;
  created_at: string;
};

export type ListItemsArguments = {
  limit?: number;
  offset?: number;
};

export type ListItemsResult = {
  items: ItemSummary[];
  limit: number;
  offset: number;
  total: number;
};

export type HttpMethod = "GET" | "HEAD" | "OPTIONS" | "POST" | "PUT" | "PATCH" | "DELETE";

export type ApiRequestOptions = {
  method?: HttpMethod;
  body?: unknown;
  signal?: AbortSignal;
  headers?: HeadersInit;
};

export type UnauthorizedHandler = () => void;

export class ApiError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly fields?: FieldErrors;

  constructor(code: string, message: string, status?: number, fields?: FieldErrors) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

export const API_BASE = "";

export const CUSTOMER_HEADER = "X-Customer-Id";

export const CSRF_COOKIE_NAME = "csrftoken";

export const CSRF_HEADER = "X-CSRFToken";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

let currentCustomerId: number | null = null;
let unauthorizedHandler: UnauthorizedHandler | null = null;
let sessionGeneration = 0;

export function setCustomerId(customerId: number | null): void {
  currentCustomerId = customerId;
}

export function getCustomerId(): number | null {
  return currentCustomerId;
}

export function getSessionGeneration(): number {
  return sessionGeneration;
}

export function advanceSessionGeneration(): number {
  sessionGeneration += 1;
  return sessionGeneration;
}

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export function readCsrfToken(cookieSource?: string): string | null {
  const raw = cookieSource ?? (typeof document === "undefined" ? "" : document.cookie);
  if (!raw) return null;

  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;

    const name = trimmed.slice(0, separator).trim();
    if (name !== CSRF_COOKIE_NAME) continue;

    const value = trimmed.slice(separator + 1).trim();
    if (!value) return null;

    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }

  return null;
}

function codeOfStatus(status: number): string {
  if (status === 400) return "bad_request";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  return status >= 500 ? "server_error" : "http_error";
}

function stringPropertyOf(body: unknown, key: string): string | null {
  if (typeof body !== "object" || body === null || !(key in body)) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function fieldsOf(body: unknown): FieldErrors | undefined {
  if (typeof body !== "object" || body === null || !("fields" in body)) return undefined;
  const raw = (body as { fields: unknown }).fields;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;

  const result: FieldErrors = {};
  let count = 0;

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(value)) continue;
    const messages = value.filter((item): item is string => typeof item === "string");
    if (messages.length > 0) {
      result[key] = messages;
      count += 1;
    }
  }

  return count > 0 ? result : undefined;
}

export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const requestGeneration = sessionGeneration;
  const method = (options.method ?? "GET").toUpperCase() as HttpMethod;
  const headers = new Headers(options.headers);
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;

  if (options.body !== undefined && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (currentCustomerId !== null) {
    headers.set(CUSTOMER_HEADER, String(currentCustomerId));
  }
  if (!SAFE_METHODS.has(method)) {
    const csrfToken = readCsrfToken();
    if (csrfToken !== null) {
      headers.set(CSRF_HEADER, csrfToken);
    }
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: "same-origin",
      body: options.body === undefined ? undefined : isFormData ? (options.body as FormData) : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new ApiError("aborted", "The request was aborted.");
    }
    throw new ApiError("network", "The server could not be reached.");
  }

  const hasNoBody = method === "HEAD" || response.status === 204;
  if (hasNoBody && response.ok) {
    return undefined as T;
  }

  let parsed: unknown = null;
  if (!hasNoBody) {
    try {
      parsed = await response.json();
    } catch {
      if (response.ok) {
        throw new ApiError("bad_response", "The server answered with a body that is not JSON.", response.status);
      }
    }
  }

  if (!response.ok) {
    if (response.status === 401 && path !== "/api/v1/login" && requestGeneration === sessionGeneration) {
      setCustomerId(null);
      unauthorizedHandler?.();
    }
    const fallback = `The server answered ${response.status}.`;
    const code = stringPropertyOf(parsed, "code") ?? codeOfStatus(response.status);
    const detail = stringPropertyOf(parsed, "detail") ?? fallback;
    throw new ApiError(code, detail, response.status, fieldsOf(parsed));
  }

  return parsed as T;
}

type ActionEnvelope = {
  action: string;
  isError: boolean;
  result: unknown;
};

type ActionFailure = {
  error: string;
  message?: string;
  fields?: unknown;
};

function isEnvelope(value: unknown): value is ActionEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { action?: unknown }).action === "string" &&
    typeof (value as { isError?: unknown }).isError === "boolean" &&
    "result" in value
  );
}

function isFailure(value: unknown): value is ActionFailure {
  return typeof value === "object" && value !== null && typeof (value as ActionFailure).error === "string";
}

export async function _call<T>(
  action: string,
  actionArguments: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<T> {
  const envelope = await apiFetch<unknown>("/api/v1/call", {
    method: "POST",
    body: { action, arguments: actionArguments },
    signal,
  });

  if (!isEnvelope(envelope)) {
    throw new ApiError("bad_response", "The server answered in a shape the client does not know.", 200);
  }
  if (envelope.isError) {
    if (!isFailure(envelope.result)) {
      throw new ApiError("bad_response", "The server reported a failure without a code.", 200);
    }
    throw new ApiError(
      envelope.result.error,
      typeof envelope.result.message === "string" ? envelope.result.message : "",
      200,
      fieldsOf(envelope.result),
    );
  }

  return envelope.result as T;
}

/** Reads the signed-in user and the customer accounts they may use. Query, no account header required (contract: GET /api/v1/me). */
export function getMe(signal?: AbortSignal): Promise<MeResponse> {
  return apiFetch<MeResponse>("/api/v1/me", { method: "GET", signal });
}

/** Signs in with credentials to establish a session cookie. Mutation, public (contract: POST /api/v1/login). */
export async function login(credentials: LoginCredentials, signal?: AbortSignal): Promise<MeResponse> {
  const me = await apiFetch<MeResponse>("/api/v1/login", { method: "POST", body: credentials, signal });
  advanceSessionGeneration();
  return me;
}

/** Signs out and clears the active session on the server. Mutation, requires sign-in (contract: POST /api/v1/logout). */
export async function logout(signal?: AbortSignal): Promise<void> {
  await apiFetch<unknown>("/api/v1/logout", { method: "POST", signal });
}

/** Lists one page of the selected account's items. Query, needs read permission (contract: list_items). */
export function listItems(
  listItemsArguments: ListItemsArguments = {},
  signal?: AbortSignal,
): Promise<ListItemsResult> {
  return _call<ListItemsResult>("list_items", listItemsArguments, signal);
}

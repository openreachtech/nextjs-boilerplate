import { ApiError } from "@/lib/api";

const GENERIC = "Something went wrong. Try again later, and quote the code under Details if it keeps happening.";

const SENTENCE_OF_CODE: Record<string, string> = {
  network: "The server could not be reached. Check your connection and try again.",
  aborted: "Stopped.",
  unauthorized: "You are not signed in. Sign in to continue.",
  forbidden: "You are not allowed to do this. Ask an administrator for access.",
  bad_request: "The request was not accepted. Reload the page and try again.",
  invalid_arguments: "Some values were not accepted. Check them and try again.",
  unknown_action: "This operation is not available on this server.",
  server_error: "The server had a problem. Try again later.",
  http_error: GENERIC,
  bad_response: GENERIC,
};

export const KNOWN_CODES: readonly string[] = Object.keys(SENTENCE_OF_CODE);

const DETAIL_LIMIT = 500;

const MACHINE_IDENTIFIER = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;

const UNSAFE_TEXT = /[{}]|https?:|\bError\b|\bHTTP\s+\d{3}\b|\bundefined\b/;

function isSafeSentence(message: string): boolean {
  const trimmed = message.trim();
  return trimmed !== "" && !MACHINE_IDENTIFIER.test(trimmed) && !UNSAFE_TEXT.test(trimmed);
}

export function isAborted(error: unknown): boolean {
  return error instanceof ApiError && error.code === "aborted";
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.code === "unauthorized");
}

export function isUnsupportedAction(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return (
    error.code === "unknown_action" ||
    (error.status === 400 && error.message.toLowerCase().startsWith("unknown action"))
  );
}

export function isNonRetryableActionRefusal(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === "unknown_action" || error.code === "bad_request" || error.status === 400)
  );
}

export function isPermissionError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "forbidden" || error.code === "unauthorized");
}

export function isAccountRefusal(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "forbidden" || error.code === "bad_request");
}

export function isRejectedArguments(error: unknown): boolean {
  return error instanceof ApiError && error.code === "invalid_arguments";
}

export function userMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return GENERIC;
  const sentence = SENTENCE_OF_CODE[error.code];
  if (sentence !== undefined) return sentence;
  return isSafeSentence(error.message) ? error.message.trim() : GENERIC;
}

export function loginErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return GENERIC;
  if (error.status === 403) {
    return "Reload the page and try again.";
  }
  const isCredentialRefusal = error.status === 400 || error.status === 401;
  if (isCredentialRefusal && isSafeSentence(error.message)) {
    return error.message.trim();
  }
  if (error.code === "unauthorized") {
    return "The username or password was not accepted. Check both and try again.";
  }
  return userMessage(error);
}

export function permissionMessage(
  scopeName: string,
  options: { hadAccess?: boolean; withdrawn?: boolean } = {},
): string {
  if (options.withdrawn) {
    return "You no longer have access to this account. Reload the page.";
  }
  const base = `This action needs write permission on ${scopeName}. Ask an administrator if you need it.`;
  return options.hadAccess ? `${base} Your permission may have changed. Reload the page.` : base;
}

export function technicalDetail(error: unknown): string {
  const detail = error instanceof ApiError ? `${error.code}: ${error.message}` : String(error);
  return detail.slice(0, DETAIL_LIMIT);
}

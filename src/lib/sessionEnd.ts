const SESSION_EXPECTED_KEY = "sessionExpected";

let isSigningOut = false;

function rememberSession(): void {
  try {
    window.sessionStorage.setItem(SESSION_EXPECTED_KEY, "1");
  } catch {
    // noop
  }
}

function forgetSession(): boolean {
  try {
    const isExpected = window.sessionStorage.getItem(SESSION_EXPECTED_KEY) !== null;
    window.sessionStorage.removeItem(SESSION_EXPECTED_KEY);
    return isExpected;
  } catch {
    return false;
  }
}

/** States that this tab holds a session. A read that answers during a sign-out does not count. */
export function expectSession(): void {
  if (isSigningOut) return;
  rememberSession();
}

/** States that the person pressed "Sign out", so the end of the session is their own. */
export function startSignOut(): void {
  isSigningOut = true;
  forgetSession();
}

/** States that the sign-out failed and the session goes on. */
export function cancelSignOut(): void {
  isSigningOut = false;
  rememberSession();
}

/** Tells a session that ended by itself from a first visit and a sign-out, then forgets it. */
export function takeSessionEnded(): boolean {
  isSigningOut = false;
  return forgetSession();
}

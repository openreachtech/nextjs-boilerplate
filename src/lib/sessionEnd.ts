let isSessionExpected = false;

/** States whether the person still counts on a session: true once signed in, false from the press on "Sign out". */
export function expectSession(isExpected: boolean): void {
  isSessionExpected = isExpected;
}

/** Tells a session that ended by itself from a first visit and a sign-out, then forgets it. */
export function takeSessionEnded(): boolean {
  const hasSessionEnded = isSessionExpected;
  isSessionExpected = false;
  return hasSessionEnded;
}

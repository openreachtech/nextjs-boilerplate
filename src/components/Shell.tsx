"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import Button from "@/components/Button";
import LoadingRegion from "@/components/LoadingRegion";
import Notice from "@/components/Notice";
import { SessionContext } from "@/hooks/useSession";
import {
  advanceSessionGeneration,
  getMe,
  getSessionGeneration,
  logout,
  setCustomerId,
  setUnauthorizedHandler,
  type MeResponse,
} from "@/lib/api";
import { isUnauthorized, userMessage } from "@/lib/errorMessage";
import { isActivePath } from "@/lib/navigation";
import { describeAccess, sessionOf, type Session, type SessionData } from "@/lib/session";
import { cancelSignOut, expectSession, startSignOut, takeSessionEnded } from "@/lib/sessionEnd";
import { clearAllSelectedCustomers, readSelectedCustomerId, writeSelectedCustomerId } from "@/lib/storage";
import SignIn from "@/screens/signIn/SignIn";

export const NAV_ITEMS = [{ href: "/", label: "Home" }] as const;

type ShellState =
  | { status: "loading" }
  | { status: "unauthenticated"; hasSessionEnded: boolean }
  | { status: "error"; message: string }
  | { status: "ready"; data: SessionData };

function resolveReadyState(me: MeResponse): { status: "ready"; data: SessionData } {
  const preferredId = readSelectedCustomerId(me.user.id);
  const data = sessionOf(me, preferredId);
  setCustomerId(data.selectedCustomer?.id ?? null);
  return { status: "ready", data };
}

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = useState<ShellState>({ status: "loading" });
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [isReadOnlyHintOpen, setIsReadOnlyHintOpen] = useState(false);

  const currentUserId = state.status === "ready" ? state.data.user.id : null;

  const enterSession = useCallback((me: MeResponse) => {
    expectSession();
    setState(resolveReadyState(me));
  }, []);

  const clearSessionToSignIn = useCallback(() => {
    const hasSessionEnded = takeSessionEnded();
    advanceSessionGeneration();
    clearAllSelectedCustomers();
    setCustomerId(null);
    setSignOutError(null);
    setIsSigningOut(false);
    setState((current) =>
      current.status === "unauthenticated" ? current : { status: "unauthenticated", hasSessionEnded },
    );
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSessionToSignIn);
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [clearSessionToSignIn]);

  useEffect(() => {
    let alive = true;
    const generation = getSessionGeneration();
    getMe()
      .then((me) => {
        if (!alive || getSessionGeneration() !== generation) return;
        enterSession(me);
      })
      .catch((error: unknown) => {
        if (!alive || getSessionGeneration() !== generation) return;
        if (isUnauthorized(error)) {
          clearSessionToSignIn();
          return;
        }
        setCustomerId(null);
        setState({ status: "error", message: userMessage(error) });
      });
    return () => {
      alive = false;
    };
  }, [clearSessionToSignIn, enterSession]);

  useEffect(() => {
    let alive = true;
    let latestSeq = 0;

    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      latestSeq += 1;
      const seq = latestSeq;
      const generation = getSessionGeneration();
      getMe()
        .then((me) => {
          if (!alive || seq !== latestSeq || getSessionGeneration() !== generation) return;
          setSignOutError(null);
          enterSession(me);
        })
        .catch((error: unknown) => {
          if (!alive || seq !== latestSeq || getSessionGeneration() !== generation) return;
          if (isUnauthorized(error)) {
            clearSessionToSignIn();
            return;
          }
          setCustomerId(null);
          setState({ status: "error", message: userMessage(error) });
        });
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [clearSessionToSignIn, enterSession]);

  const refreshSession = useCallback(async () => {
    setState({ status: "loading" });
    setSignOutError(null);
    const generation = getSessionGeneration();
    try {
      const me = await getMe();
      if (getSessionGeneration() !== generation) return;
      enterSession(me);
    } catch (error: unknown) {
      if (getSessionGeneration() !== generation) return;
      if (isUnauthorized(error)) {
        clearSessionToSignIn();
        return;
      }
      setCustomerId(null);
      setState({ status: "error", message: userMessage(error) });
    }
  }, [clearSessionToSignIn, enterSession]);

  const handleSignedIn = useCallback((me: MeResponse) => {
    setSignOutError(null);
    enterSession(me);
  }, [enterSession]);

  const selectCustomer = useCallback(
    (customerId: number) => {
      if (currentUserId === null) return;
      writeSelectedCustomerId(currentUserId, customerId);
      setCustomerId(customerId);
      window.location.reload();
    },
    [currentUserId],
  );

  const signOut = useCallback(async () => {
    startSignOut();
    setIsSigningOut(true);
    setSignOutError(null);
    const generation = getSessionGeneration();
    try {
      await logout();
      advanceSessionGeneration();
      clearAllSelectedCustomers();
      setCustomerId(null);
      window.location.reload();
    } catch (error: unknown) {
      if (getSessionGeneration() !== generation) return;
      if (isUnauthorized(error)) {
        clearSessionToSignIn();
        return;
      }
      cancelSignOut();
      setSignOutError(userMessage(error));
      setIsSigningOut(false);
    }
  }, [clearSessionToSignIn]);

  const session = useMemo<Session | null>(() => {
    if (state.status !== "ready") return null;
    return {
      ...state.data,
      selectCustomer,
      signOut,
    };
  }, [state, selectCustomer, signOut]);

  const isReady = session !== null;
  const hasCustomers = isReady && session.customers.length > 0;
  const isReadOnly = isReady && session.selectedCustomer !== null && !session.canWrite;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-6">
            <strong className="text-base font-semibold text-foreground">App</strong>
            <nav aria-label="Main" className="flex items-center gap-4 text-sm">
              {NAV_ITEMS.map((item) => {
                const isActive = isActivePath(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={
                      isActive
                        ? "font-semibold text-primary underline underline-offset-4"
                        : "text-neutral-600 hover:text-foreground dark:text-neutral-300"
                    }
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          {isReady && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {hasCustomers && (
                <div className="flex items-center gap-2">
                  <label htmlFor="customer-picker" className="text-muted">
                    Account
                  </label>
                  <select
                    id="customer-picker"
                    value={session.selectedCustomer?.id ?? ""}
                    onChange={(event) => selectCustomer(Number(event.target.value))}
                    className="min-h-8 rounded-md border border-neutral-500 bg-white px-2.5 py-1 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:bg-neutral-950"
                  >
                    {session.customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {describeAccess(customer)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {isReadOnly && (
                <div
                  className="relative"
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) {
                      setIsReadOnlyHintOpen(false);
                    }
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={isReadOnlyHintOpen}
                    aria-controls="readonly-badge-hint"
                    onClick={() => setIsReadOnlyHintOpen((open) => !open)}
                    onKeyUp={(event) => {
                      if (event.key === "Tab") setIsReadOnlyHintOpen(true);
                      if (event.key === "Escape") setIsReadOnlyHintOpen(false);
                    }}
                    className="rounded border border-info-border bg-info-surface px-2 py-0.5 text-xs font-medium text-info focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    Read only
                  </button>
                  {isReadOnlyHintOpen && (
                    <p
                      id="readonly-badge-hint"
                      role="note"
                      className="absolute right-0 z-10 mt-1 w-64 rounded-lg border border-info-border bg-white p-2.5 text-xs text-foreground shadow-sm dark:bg-neutral-900"
                    >
                      You can view this account. Creating or changing records needs write permission.
                    </p>
                  )}
                </div>
              )}

              <span className="text-neutral-600 dark:text-neutral-300">{session.userName}</span>
              <Button size="sm" variant="secondary" busy={isSigningOut} busyLabel="Signing out..." onClick={() => void signOut()}>
                Sign out
              </Button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-6">
        {state.status === "loading" && <LoadingRegion label="Loading session..." />}
        {state.status === "unauthenticated" && <SignIn hasSessionEnded={state.hasSessionEnded} onSignedIn={handleSignedIn} />}
        {state.status === "error" && (
          <Notice
            tone="error"
            action={
              <Button size="sm" onClick={() => void refreshSession()}>
                Try again
              </Button>
            }
          >
            {state.message}
          </Notice>
        )}
        {isReady && (
          <SessionContext value={session}>
            <div className="flex flex-col gap-4">
              {signOutError !== null && <Notice tone="error">{signOutError}</Notice>}
              {children}
            </div>
          </SessionContext>
        )}
      </main>
    </div>
  );
}

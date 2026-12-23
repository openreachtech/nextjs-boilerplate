"use client";

import { useState, type FormEvent } from "react";

import Button from "@/components/Button";
import Notice from "@/components/Notice";
import { ApiError, login, type FieldErrors, type MeResponse } from "@/lib/api";
import { loginErrorMessage } from "@/lib/errorMessage";

type Props = {
  hasSessionEnded: boolean;
  onSignedIn: (me: MeResponse) => void;
};

const INPUT_CLASS =
  "w-full rounded-md border border-neutral-500 bg-white px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:bg-neutral-950";

export default function SignIn({ hasSessionEnded, onSignedIn }: Props) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const usernameError = fieldErrors.username?.[0];
  const passwordError = fieldErrors.password?.[0];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);
    setFieldErrors({});

    try {
      const me = await login({ username, password });
      onSignedIn(me);
    } catch (error: unknown) {
      setErrorMessage(loginErrorMessage(error));
      if (error instanceof ApiError && error.fields !== undefined) {
        setFieldErrors(error.fields);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="mx-auto mt-8 max-w-sm rounded-lg border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
      <h1 className="m-0 text-xl font-semibold text-foreground">Sign in</h1>
      <form className="mt-4 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        {hasSessionEnded && <Notice tone="warning">Your session ended. Sign in again to continue.</Notice>}
        {errorMessage !== null && <Notice tone="error">{errorMessage}</Notice>}

        <div className="flex flex-col gap-1">
          <label htmlFor="signin-username" className="text-sm font-medium text-foreground">
            Username
          </label>
          <input
            id="signin-username"
            name="username"
            type="text"
            autoComplete="username"
            required
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            aria-invalid={usernameError !== undefined}
            aria-describedby={usernameError !== undefined ? "signin-username-error" : undefined}
            className={INPUT_CLASS}
          />
          {usernameError !== undefined && (
            <p id="signin-username-error" className="m-0 text-xs text-danger">
              {usernameError}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="signin-password" className="text-sm font-medium text-foreground">
            Password
          </label>
          <input
            id="signin-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={passwordError !== undefined}
            aria-describedby={passwordError !== undefined ? "signin-password-error" : undefined}
            className={INPUT_CLASS}
          />
          {passwordError !== undefined && (
            <p id="signin-password-error" className="m-0 text-xs text-danger">
              {passwordError}
            </p>
          )}
        </div>

        <Button type="submit" variant="primary" busy={isSubmitting} busyLabel="Signing in...">
          Sign in
        </Button>
      </form>
    </section>
  );
}

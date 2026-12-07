"use client";

import { technicalDetail, userMessage } from "@/lib/errorMessage";

import "./globals.css";

type Props = {
  error: unknown;
  retry: () => void;
};

export default function GlobalError({ error, retry }: Props) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background p-6 text-foreground antialiased">
        <section
          role="alert"
          className="mx-auto flex max-w-xl flex-col gap-4 rounded-lg border border-danger-border bg-danger-surface p-6"
        >
          <h1 className="m-0 text-xl font-semibold text-danger">Something went wrong</h1>
          <p className="m-0 text-sm text-foreground">{userMessage(error)}</p>
          <div>
            <button
              type="button"
              onClick={() => retry()}
              className="inline-flex min-h-9 items-center justify-center rounded-md border border-primary-fill bg-primary-fill px-4 text-sm font-medium text-primary-foreground"
            >
              Try again
            </button>
          </div>
          <details className="text-xs text-muted">
            <summary className="cursor-pointer font-medium">Details</summary>
            <pre className="mt-2 overflow-x-auto rounded border border-neutral-200 bg-white p-3 text-foreground dark:border-neutral-800 dark:bg-neutral-900">
              {technicalDetail(error)}
            </pre>
          </details>
        </section>
      </body>
    </html>
  );
}

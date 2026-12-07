"use client";

import Button from "@/components/Button";
import { technicalDetail, userMessage } from "@/lib/errorMessage";

type Props = {
  error: unknown;
  retry: () => void;
};

export default function RouteError({ error, retry }: Props) {
  return (
    <section
      role="alert"
      className="flex flex-col gap-4 rounded-lg border border-danger-border bg-danger-surface p-6"
    >
      <h1 className="m-0 text-xl font-semibold text-danger">Something went wrong</h1>
      <p className="m-0 text-sm text-foreground">{userMessage(error)}</p>
      <div>
        <Button variant="primary" onClick={() => retry()}>
          Try again
        </Button>
      </div>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer font-medium">Details</summary>
        <pre className="mt-2 overflow-x-auto rounded border border-neutral-200 bg-white p-3 text-foreground dark:border-neutral-800 dark:bg-neutral-900">
          {technicalDetail(error)}
        </pre>
      </details>
    </section>
  );
}

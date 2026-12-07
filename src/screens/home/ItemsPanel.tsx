"use client";

import { useEffect, useState } from "react";

import Button from "@/components/Button";
import EmptyState from "@/components/EmptyState";
import LoadingRegion from "@/components/LoadingRegion";
import Notice from "@/components/Notice";
import { listItems, type ListItemsResult } from "@/lib/api";
import { isAborted, userMessage } from "@/lib/errorMessage";
import { formatCreatedAt, itemStatusLabel } from "@/lib/itemFormat";
import { ITEMS_PAGE_SIZE, pageState } from "@/lib/pagination";

type Props = {
  customerId: number;
};

const STATUS_BADGE_CLASSES = {
  active: "border-success-border bg-success-surface text-success",
  archived: "border-neutral-300 bg-neutral-100 text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
} as const;

export default function ItemsPanel({ customerId }: Props) {
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; result: ListItemsResult } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);

  const requestKey = `${customerId}:${offset}:${attempt}`;

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();

    listItems({ limit: ITEMS_PAGE_SIZE, offset }, controller.signal)
      .then((result) => {
        if (!alive) return;
        setFailed(null);
        setLoaded({ key: requestKey, result });
      })
      .catch((error: unknown) => {
        if (!alive || isAborted(error)) return;
        setFailed({ key: requestKey, message: userMessage(error) });
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [offset, requestKey]);

  const result = loaded?.key === requestKey ? loaded.result : null;
  const errorMessage = failed?.key === requestKey ? failed.message : null;
  const isLoading = result === null && errorMessage === null;
  const isEmpty = result !== null && result.items.length === 0;
  const paging = result !== null ? pageState(result.offset, result.limit, result.total, result.items.length) : null;

  function handleRetry() {
    setAttempt((current) => current + 1);
  }

  return (
    <section
      aria-labelledby="items-heading"
      className="flex flex-col gap-4 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="items-heading" className="m-0 text-base font-semibold text-foreground">
          Items
        </h2>
        {paging !== null && result !== null && result.total > 0 && (
          <p className="m-0 text-xs text-muted tabular-nums">
            Showing {paging.startItem} to {paging.endItem} of {result.total}
          </p>
        )}
      </div>

      {isLoading && <LoadingRegion label="Loading items..." />}

      {errorMessage !== null && (
        <Notice
          tone="error"
          action={
            <Button size="sm" onClick={handleRetry}>
              Try again
            </Button>
          }
        >
          {errorMessage}
        </Notice>
      )}

      {isEmpty && (
        <EmptyState title="No items yet">No items are recorded for this account.</EmptyState>
      )}

      {result !== null && paging !== null && !isEmpty && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 text-xs font-medium text-muted dark:border-neutral-800">
                  <th scope="col" className="py-2 pr-4">
                    Code
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Name
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Status
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Created
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((item) => (
                  <tr
                    key={item.id}
                    className="border-b border-neutral-200 last:border-b-0 dark:border-neutral-800"
                  >
                    <td className="py-2.5 pr-4 font-mono text-xs text-foreground">{item.code}</td>
                    <td className="py-2.5 pr-4 text-foreground">{item.name}</td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`inline-block rounded border px-2 py-0.5 text-xs font-medium ${STATUS_BADGE_CLASSES[item.status]}`}
                      >
                        {itemStatusLabel(item.status)}
                      </span>
                    </td>
                    <td className="py-2.5 text-right text-xs text-muted tabular-nums">
                      {formatCreatedAt(item.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-3 dark:border-neutral-800">
            <p className="m-0 text-xs text-muted tabular-nums">
              Page {paging.currentPage} of {paging.pageCount}
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={!paging.hasPrevious}
                onClick={() => setOffset(paging.previousOffset)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!paging.hasNext}
                onClick={() => setOffset(paging.nextOffset)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

"use client";

import Button from "@/components/Button";
import EmptyState from "@/components/EmptyState";
import { useCan } from "@/hooks/useCan";
import { useSession } from "@/hooks/useSession";
import { describeAccess } from "@/lib/session";

import ItemsPanel from "./ItemsPanel";

export default function Home() {
  const { user, userName, customers, selectedCustomer, canWrite, selectCustomer } = useSession();
  const canListItems = useCan("list_items");
  const hasCustomers = customers.length > 0;
  const accessLabel = canWrite ? "Write access" : "Read only";

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold text-foreground">Home</h1>
        <p className="m-0 text-sm text-muted">
          Signed in as <strong className="font-medium text-foreground">{userName}</strong>
        </p>
      </div>

      {!hasCustomers ? (
        <EmptyState title="No customer account assigned">
          Ask an administrator to grant you access to a customer account.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-col gap-4 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="m-0 text-xs font-medium text-muted">Active account</p>
                <p className="m-0 text-base font-semibold text-foreground">{selectedCustomer?.name}</p>
              </div>
              <span
                className={
                  canWrite
                    ? "rounded border border-success-border bg-success-surface px-2 py-0.5 text-xs font-medium text-success"
                    : "rounded border border-info-border bg-info-surface px-2 py-0.5 text-xs font-medium text-info"
                }
              >
                {accessLabel}
              </span>
            </div>

            <ul aria-label="Customer accounts" className="m-0 flex list-none flex-col gap-2 p-0">
              {customers.map((customer) => {
                const isSelected = selectedCustomer?.id === customer.id;
                return (
                  <li
                    key={customer.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-200 px-3 py-2 text-sm dark:border-neutral-800"
                  >
                    <span className="text-foreground">{describeAccess(customer)}</span>
                    {isSelected ? (
                      <span className="text-xs font-medium text-primary">Selected</span>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => selectCustomer(customer.id)}>
                        Switch
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {selectedCustomer !== null && canListItems && (
            <ItemsPanel key={`${user.id}:${selectedCustomer.id}`} userId={user.id} customerId={selectedCustomer.id} />
          )}
        </>
      )}
    </section>
  );
}

import Link from "next/link";

export default function NotFound() {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
      <h1 className="m-0 text-xl font-semibold text-foreground">Page not found</h1>
      <p className="m-0 text-sm text-muted">The page you requested does not exist.</p>
      <div>
        <Link href="/" className="text-sm font-medium text-primary underline underline-offset-4">
          Back to Home
        </Link>
      </div>
    </section>
  );
}

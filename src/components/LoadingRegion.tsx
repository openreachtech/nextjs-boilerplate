type Props = {
  label: string;
};

export default function LoadingRegion({ label }: Props) {
  return (
    <div className="flex min-h-48 flex-col justify-center gap-3" aria-busy="true">
      <p className="m-0 text-sm text-muted" role="status">
        {label}
      </p>
      <div className="h-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800" aria-hidden="true">
        <div className="h-full w-2/5 bg-primary-fill animate-loading-slide" />
      </div>
    </div>
  );
}

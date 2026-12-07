import type { ReactNode } from "react";

type Props = {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
};

export default function EmptyState({ title, children, action }: Props) {
  const hasDescription = children !== undefined;
  const hasAction = action !== undefined;

  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-neutral-500 bg-white px-4 py-8 text-center dark:bg-neutral-900">
      <p className="m-0 font-semibold text-foreground">{title}</p>
      {hasDescription && <div className="text-sm text-muted">{children}</div>}
      {hasAction && <div className="mt-2">{action}</div>}
    </div>
  );
}

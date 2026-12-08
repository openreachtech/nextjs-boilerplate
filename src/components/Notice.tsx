import type { ReactNode } from "react";

export type NoticeTone = "error" | "info" | "warning" | "success";

type Props = {
  tone: NoticeTone;
  children: ReactNode;
  action?: ReactNode;
};

const ROLES: Record<NoticeTone, "alert" | "status" | "note"> = {
  error: "alert",
  warning: "status",
  success: "status",
  info: "note",
};

const TONE_CLASSES: Record<NoticeTone, string> = {
  error: "border-danger-border bg-danger-surface text-danger",
  info: "border-info-border bg-info-surface text-info",
  warning: "border-warning-border bg-warning-surface text-warning",
  success: "border-success-border bg-success-surface text-success",
};

const LABELS: Record<NoticeTone, string> = {
  error: "Error",
  info: "Note",
  warning: "Warning",
  success: "Done",
};

export default function Notice({ tone, children, action }: Props) {
  const hasAction = action !== undefined;

  return (
    <div
      role={ROLES[tone]}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${TONE_CLASSES[tone]}`}
    >
      <p className="m-0">
        <strong className="font-semibold">{LABELS[tone]}</strong>{" "}
        <span className="text-foreground">{children}</span>
      </p>
      {hasAction && <div>{action}</div>}
    </div>
  );
}

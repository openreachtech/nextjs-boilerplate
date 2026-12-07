import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger";
export type ButtonSize = "sm" | "md";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  busy?: boolean;
  busyLabel?: string;
};

const BASE_CLASS =
  "inline-flex items-center justify-center rounded-md border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "border-primary-fill bg-primary-fill text-primary-foreground hover:opacity-90",
  secondary:
    "border-neutral-500 bg-white text-foreground hover:bg-neutral-100 dark:bg-neutral-900 dark:hover:bg-neutral-800",
  danger: "border-danger-fill bg-danger-fill text-danger-foreground hover:opacity-90",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-8 px-3 text-sm",
  md: "min-h-9 px-4 text-sm",
};

export default function Button({
  variant = "secondary",
  size = "md",
  busy = false,
  busyLabel,
  disabled = false,
  type = "button",
  children,
  ...rest
}: Props) {
  const isDisabled = disabled || busy;
  const label = busy && busyLabel !== undefined ? busyLabel : children;

  return (
    <button
      {...rest}
      type={type}
      disabled={isDisabled}
      aria-busy={busy}
      className={`${BASE_CLASS} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]}`}
    >
      {label}
    </button>
  );
}

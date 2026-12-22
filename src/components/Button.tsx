"use client";

import type { ButtonHTMLAttributes, MouseEvent } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger";
export type ButtonSize = "sm" | "md";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  busy?: boolean;
  busyLabel?: string;
};

const BASE_CLASS =
  "inline-flex items-center justify-center rounded-md border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "border-primary-fill bg-primary-fill text-primary-foreground enabled:not-aria-disabled:hover:border-primary-fill-hover enabled:not-aria-disabled:hover:bg-primary-fill-hover",
  secondary:
    "border-neutral-500 bg-white text-foreground hover:bg-neutral-100 dark:bg-neutral-900 dark:hover:bg-neutral-800",
  danger: "border-danger-fill bg-danger-fill text-danger-foreground enabled:not-aria-disabled:hover:border-danger-fill-hover enabled:not-aria-disabled:hover:bg-danger-fill-hover",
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
  onClick,
  ...rest
}: Props) {
  const isBlocked = disabled || busy;
  const label = busy && busyLabel !== undefined ? busyLabel : children;

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (busy) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }

  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      aria-disabled={isBlocked || undefined}
      aria-busy={busy || undefined}
      onClick={handleClick}
      className={`${BASE_CLASS} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]}`}
    >
      {label}
    </button>
  );
}

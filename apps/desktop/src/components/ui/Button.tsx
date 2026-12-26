import type { ButtonHTMLAttributes, ReactNode } from "react";

import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "secondary" | "neutral" | "destructive";
export type ButtonSize = "sm" | "md";

function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Translated loading text shown instead of children while loading. */
  loadingLabel?: ReactNode;
  fullWidth?: boolean;
}

/**
 * Semantic button with token-based variants, visible focus and disabled and
 * loading states. Text is supplied by the caller, so all labels can come from
 * the existing translation system.
 */
export default function Button({
  variant = "primary",
  size = "md",
  loading = false,
  loadingLabel,
  fullWidth = false,
  disabled = false,
  className,
  children,
  type = "button",
  "aria-busy": ariaBusy,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      {...rest}
      type={type}
      className={cx(
        styles.button,
        styles[variant],
        size === "sm" ? styles.sm : styles.md,
        fullWidth && styles.fullWidth,
        loading && styles.loading,
        className,
      )}
      disabled={isDisabled}
      aria-busy={loading ? true : ariaBusy}
      data-loading={loading ? "true" : undefined}
    >
      {loading && <span className={styles.spinner} aria-hidden="true" />}
      {loading && loadingLabel !== undefined ? loadingLabel : children}
    </button>
  );
}

export interface IconButtonProps
  extends Omit<ButtonProps, "children" | "loadingLabel"> {
  /** Required accessible name for the icon-only button. */
  label: string;
  children: ReactNode;
}

/**
 * Icon-only button. The label is mandatory and becomes the accessible name;
 * the icon itself is decorative and hidden from assistive technology.
 */
export function IconButton({
  label,
  children,
  variant = "neutral",
  size = "md",
  className,
  ...rest
}: IconButtonProps) {
  return (
    <Button
      {...rest}
      variant={variant}
      size={size}
      aria-label={label}
      className={cx(styles.iconButton, className)}
    >
      <span className={styles.icon} aria-hidden="true">
        {children}
      </span>
    </Button>
  );
}

import type { HTMLAttributes, ReactNode } from "react";

import styles from "./Card.module.css";

export type CardVariant = "default" | "subtle" | "inset";
export type CardPadding = "none" | "sm" | "md" | "lg";
export type CardHeadingLevel = 2 | 3 | 4;
export type CardElement = "div" | "section" | "article" | "aside";

function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: CardElement;
  variant?: CardVariant;
  padding?: CardPadding;
  children?: ReactNode;
}

/**
 * Reusable surface card. It uses token-based borders, backgrounds, spacing and
 * radius, and keeps content flow-based so translated text never clips.
 */
export function Card({
  as: Component = "div",
  variant = "default",
  padding = "md",
  className,
  children,
  ...rest
}: CardProps) {
  return (
    <Component
      {...rest}
      className={cx(
        styles.card,
        variant === "default"
          ? styles.default
          : variant === "subtle"
            ? styles.subtle
            : styles.inset,
        padding === "none"
          ? styles.paddingNone
          : padding === "sm"
            ? styles.paddingSm
            : padding === "lg"
              ? styles.paddingLg
              : styles.paddingMd,
        className,
      )}
    >
      {children}
    </Component>
  );
}

export interface CardHeaderProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  kicker?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  headingLevel?: CardHeadingLevel;
  headingId?: string;
}

export function CardHeader({
  kicker,
  title,
  description,
  actions,
  headingLevel = 3,
  headingId,
  className,
  ...rest
}: CardHeaderProps) {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";

  return (
    <div {...rest} className={cx(styles.header, className)}>
      <div className={styles.headerText}>
        {kicker !== undefined && <p className={styles.kicker}>{kicker}</p>}
        <Heading id={headingId} className={styles.title}>
          {title}
        </Heading>
        {description !== undefined && (
          <p className={styles.description}>{description}</p>
        )}
      </div>
      {actions !== undefined && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}

export interface CardContentProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

export function CardContent({ className, children, ...rest }: CardContentProps) {
  return (
    <div {...rest} className={cx(styles.content, className)}>
      {children}
    </div>
  );
}

export interface CardFooterProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

export function CardFooter({ className, children, ...rest }: CardFooterProps) {
  return (
    <div {...rest} className={cx(styles.footer, className)}>
      {children}
    </div>
  );
}

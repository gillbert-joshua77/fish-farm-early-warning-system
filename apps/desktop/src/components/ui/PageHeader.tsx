import type { HTMLAttributes, ReactNode } from "react";

import styles from "./PageHeader.module.css";

export type PageHeadingLevel = 1 | 2;
export type SectionHeadingLevel = 2 | 3 | 4;

function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export interface PageHeaderProps
  extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  headingLevel?: PageHeadingLevel;
  headingId?: string;
}

/**
 * Page title block with optional eyebrow, description and action area.
 * Text and actions are caller-supplied translated content.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  headingLevel = 1,
  headingId,
  className,
  ...rest
}: PageHeaderProps) {
  const Heading = `h${headingLevel}` as "h1" | "h2";

  return (
    <header {...rest} className={cx(styles.pageHeader, className)}>
      <div className={styles.text}>
        {eyebrow !== undefined && <p className={styles.eyebrow}>{eyebrow}</p>}
        <Heading id={headingId} className={styles.pageTitle}>
          {title}
        </Heading>
        {description !== undefined && (
          <p className={styles.description}>{description}</p>
        )}
      </div>
      {actions !== undefined && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}

export interface SectionHeaderProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  kicker?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  headingLevel?: SectionHeadingLevel;
  headingId?: string;
}

/**
 * Section title block for use inside cards or page sections. It does not
 * create navigation, a shell or layout around its content.
 */
export function SectionHeader({
  kicker,
  title,
  description,
  actions,
  headingLevel = 3,
  headingId,
  className,
  ...rest
}: SectionHeaderProps) {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";

  return (
    <div {...rest} className={cx(styles.sectionHeader, className)}>
      <div className={styles.text}>
        {kicker !== undefined && <p className={styles.kicker}>{kicker}</p>}
        <Heading id={headingId} className={styles.sectionTitle}>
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

import type { HTMLAttributes, ReactNode } from "react";

import styles from "./StateMessage.module.css";

function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export interface StateMessageProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  /** Required translated title or message text. */
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}

interface StateBodyProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}

function StateBody({ title, description, action }: StateBodyProps) {
  return (
    <div className={styles.body}>
      <p className={styles.title}>{title}</p>
      {description !== undefined && (
        <p className={styles.description}>{description}</p>
      )}
      {action !== undefined && <div className={styles.action}>{action}</div>}
    </div>
  );
}

/**
 * Loading presentation. It announces a pending state and never claims that
 * data is loaded, live, normal or safe.
 */
export function LoadingState({
  title,
  description,
  action,
  className,
  ...rest
}: StateMessageProps) {
  return (
    <div
      {...rest}
      className={cx(styles.state, styles.loading, className)}
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-state="loading"
    >
      <span className={styles.spinner} aria-hidden="true" />
      <StateBody title={title} description={description} action={action} />
    </div>
  );
}

/**
 * Empty-data presentation. It describes absence of data without suggesting
 * that missing data is normal, safe or successfully loaded.
 */
export function EmptyState({
  title,
  description,
  action,
  className,
  ...rest
}: StateMessageProps) {
  return (
    <div
      {...rest}
      className={cx(styles.state, styles.empty, className)}
      data-state="empty"
    >
      <span className={styles.marker} aria-hidden="true">
        ○
      </span>
      <StateBody title={title} description={description} action={action} />
    </div>
  );
}

/**
 * Error or unavailable presentation. It uses the alert role so assistive
 * technology announces the failure.
 */
export function ErrorState({
  title,
  description,
  action,
  className,
  ...rest
}: StateMessageProps) {
  return (
    <div
      {...rest}
      className={cx(styles.state, styles.error, className)}
      role="alert"
      data-state="error"
    >
      <span className={styles.marker} aria-hidden="true">
        !
      </span>
      <StateBody title={title} description={description} action={action} />
    </div>
  );
}

/**
 * Neutral informational presentation. It does not imply loading, success,
 * availability of data or a biological status.
 */
export function InfoState({
  title,
  description,
  action,
  className,
  ...rest
}: StateMessageProps) {
  return (
    <div
      {...rest}
      className={cx(styles.state, styles.info, className)}
      role="note"
      data-state="info"
    >
      <span className={styles.marker} aria-hidden="true">
        i
      </span>
      <StateBody title={title} description={description} action={action} />
    </div>
  );
}

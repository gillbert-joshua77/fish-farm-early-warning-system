import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, PageHeader } from "../ui";
import styles from "./PageScaffold.module.css";

export function PageScaffold({
  eyebrow,
  title,
  description,
  children,
  testId,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  testId: string;
}) {
  return (
    <div className={styles.page} data-testid={testId}>
      <PageHeader eyebrow={eyebrow} title={title} description={description} />
      <div className={styles.body}>{children}</div>
    </div>
  );
}

export function PlaceholderPanel({
  title,
  body,
  tone = "info",
  testId,
  children,
}: {
  title: ReactNode;
  body: ReactNode;
  tone?: "info" | "empty";
  testId: string;
  children?: ReactNode;
}) {
  return (
    <Card variant="subtle" className={styles.panel} data-testid={testId}>
      <CardHeader title={title} />
      <CardContent>
        <p className={tone === "empty" ? styles.emptyBody : styles.infoBody}>{body}</p>
        {children}
      </CardContent>
    </Card>
  );
}

export function RuleList({ items, testId }: { items: ReactNode[]; testId: string }) {
  return (
    <ul className={styles.ruleList} data-testid={testId}>
      {items.map((item, index) => (
        <li key={index} className={styles.ruleItem}>
          {item}
        </li>
      ))}
    </ul>
  );
}

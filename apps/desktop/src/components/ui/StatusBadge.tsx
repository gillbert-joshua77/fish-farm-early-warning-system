import type { HTMLAttributes } from "react";

import styles from "./StatusBadge.module.css";

export type StatusTone =
  | "normal"
  | "warning"
  | "critical"
  | "missing"
  | "unreliable"
  | "unconfigured"
  | "pass"
  | "fail"
  | "noFlag"
  | "unknown";

export interface StatusPresentation {
  tone: StatusTone;
  glyph: string;
}

/**
 * Exact raw status codes used by the FINORA contracts. Unknown values never
 * map to NORMAL or PASS; they stay visible and use the neutral unknown tone.
 */
const STATUS_PRESENTATIONS: Record<string, StatusPresentation> = {
  NORMAL: { tone: "normal", glyph: "●" },
  WARNING: { tone: "warning", glyph: "▲" },
  CRITICAL: { tone: "critical", glyph: "◆" },
  MISSING_DATA: { tone: "missing", glyph: "○" },
  UNRELIABLE_DATA: { tone: "unreliable", glyph: "?" },
  THRESHOLD_NOT_CONFIGURED: { tone: "unconfigured", glyph: "—" },
  PASS: { tone: "pass", glyph: "✓" },
  FAIL: { tone: "fail", glyph: "✕" },
  NO_FLAG_RECORDED: { tone: "noFlag", glyph: "◐" },
  MISSING: { tone: "missing", glyph: "○" },
};

const UNKNOWN_PRESENTATION: StatusPresentation = {
  tone: "unknown",
  glyph: "?",
};

/**
 * Resolve the display tone for an exact raw status string. The lookup is
 * exact and case-sensitive; no value is converted or normalised.
 */
export function getStatusPresentation(status: string): StatusPresentation {
  return Object.prototype.hasOwnProperty.call(STATUS_PRESENTATIONS, status)
    ? STATUS_PRESENTATIONS[status]
    : UNKNOWN_PRESENTATION;
}

function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export interface StatusBadgeProps
  extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  /** Raw status code. It is rendered unchanged as visible evidence text. */
  status: string;
  /**
   * Optional translated elaboration for assistive technology. It is appended
   * as visually hidden text and never replaces the raw status code.
   */
  accessibleDescription?: string;
  appearance?: "badge" | "inline";
  size?: "sm" | "md";
}

/**
 * Status badge or inline indicator. Meaning is never carried by colour alone:
 * each value has a visible text label and a decorative glyph, and unknown
 * status strings remain unchanged.
 */
export default function StatusBadge({
  status,
  accessibleDescription,
  appearance = "badge",
  size = "md",
  className,
  ...rest
}: StatusBadgeProps) {
  const presentation = getStatusPresentation(status);

  return (
    <span
      {...rest}
      className={cx(
        styles.status,
        appearance === "inline" ? styles.inline : styles.badge,
        size === "sm" ? styles.sm : styles.md,
        styles[presentation.tone],
        className,
      )}
      data-status={status}
      data-tone={presentation.tone}
    >
      <span className={styles.marker} aria-hidden="true">
        {presentation.glyph}
      </span>
      <span className={styles.label}>{status}</span>
      {accessibleDescription !== undefined &&
        accessibleDescription.length > 0 && (
          <span className={styles.visuallyHidden}>
            {" "}
            — {accessibleDescription}
          </span>
        )}
    </span>
  );
}

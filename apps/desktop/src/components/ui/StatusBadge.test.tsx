import type { ReactNode } from "react";
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../../i18n/I18nProvider";
import { translate } from "../../i18n";
import StatusBadge, {
  getStatusPresentation,
  type StatusTone,
} from "./StatusBadge";

function renderToStaticMarkup(node: ReactNode): string {
  return renderRaw(<I18nProvider storage={null}>{node}</I18nProvider>);
}

const KNOWN_STATUSES: ReadonlyArray<[string, StatusTone]> = [
  ["NORMAL", "normal"],
  ["WARNING", "warning"],
  ["CRITICAL", "critical"],
  ["MISSING_DATA", "missing"],
  ["UNRELIABLE_DATA", "unreliable"],
  ["THRESHOLD_NOT_CONFIGURED", "unconfigured"],
  ["PASS", "pass"],
  ["FAIL", "fail"],
  ["NO_FLAG_RECORDED", "noFlag"],
  ["MISSING", "missing"],
];

describe("StatusBadge", () => {
  it("renders every known status label unchanged with its own tone and marker", () => {
    for (const [status, tone] of KNOWN_STATUSES) {
      const html = renderToStaticMarkup(
        <StatusBadge status={status} data-testid="badge" />,
      );

      expect(html).toContain(`data-status="${status}"`);
      expect(html).toContain(`data-tone="${tone}"`);
      expect(html).toContain(`>${status}</span>`);
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain(tone);
      expect(html).not.toContain("style=");
    }
  });

  it("preserves unknown status values without converting them to NORMAL or PASS", () => {
    const unknownStatuses = [
      "NEW_STATUS",
      "pass",
      "no_flag_recorded",
      " NORMAL ",
      "toString",
      "__proto__",
      "UNKNOWN",
    ];

    for (const status of unknownStatuses) {
      const html = renderToStaticMarkup(
        <StatusBadge status={status} data-testid="unknown-badge" />,
      );

      expect(html).toContain(`data-status="${status}"`);
      expect(html).toContain('data-tone="unknown"');
      expect(html).toContain(`>${status}</span>`);
      expect(html).not.toContain(">NORMAL</span>");
      expect(html).not.toContain(">PASS</span>");
      expect(getStatusPresentation(status)).toEqual({
        tone: "unknown",
        glyph: "?",
      });
    }
  });

  it("keeps NO_FLAG_RECORDED distinct from PASS", () => {
    const html = renderToStaticMarkup(<StatusBadge status="NO_FLAG_RECORDED" />);

    expect(html).toContain(">NO_FLAG_RECORDED</span>");
    expect(html).toContain('data-tone="noFlag"');
    expect(html).not.toContain(">PASS</span>");
  });

  it("never presents UNRELIABLE_DATA or THRESHOLD_NOT_CONFIGURED as normal or safe", () => {
    const unreliable = renderToStaticMarkup(
      <StatusBadge status="UNRELIABLE_DATA" />,
    );
    const unconfigured = renderToStaticMarkup(
      <StatusBadge status="THRESHOLD_NOT_CONFIGURED" />,
    );

    expect(unreliable).toContain('data-tone="unreliable"');
    expect(unreliable).not.toContain(">NORMAL</span>");
    expect(unconfigured).toContain('data-tone="unconfigured"');
    expect(unconfigured).not.toContain(">NORMAL</span>");
    expect(unconfigured.toLowerCase()).not.toContain(">safe<");
  });

  it("adds a translated accessible description without replacing the raw code", () => {
    const description = translate("gu", "alert.thresholdDisclaimer");
    const html = renderToStaticMarkup(
      <StatusBadge
        status="THRESHOLD_NOT_CONFIGURED"
        accessibleDescription={description}
      />,
    );

    expect(html).toContain(">THRESHOLD_NOT_CONFIGURED</span>");
    expect(html).toContain(description);
    expect(getStatusPresentation("THRESHOLD_NOT_CONFIGURED").tone).toBe(
      "unconfigured",
    );
  });

  it("supports inline and small appearances", () => {
    const html = renderToStaticMarkup(
      <StatusBadge status="WARNING" appearance="inline" size="sm" />,
    );

    expect(html).toContain("inline");
    expect(html).toContain("sm");
    expect(html).toContain('data-tone="warning"');
  });
});

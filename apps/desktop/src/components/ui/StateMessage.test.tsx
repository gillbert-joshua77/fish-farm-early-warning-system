import type { ReactNode } from "react";
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../../i18n/I18nProvider";
import { translate } from "../../i18n";
import {
  EmptyState,
  ErrorState,
  InfoState,
  LoadingState,
} from "./StateMessage";

function renderToStaticMarkup(node: ReactNode): string {
  return renderRaw(<I18nProvider storage={null}>{node}</I18nProvider>);
}

const FORBIDDEN_DEFAULT_CLAIMS = [
  "connected",
  "live monitoring",
  "normal",
  "safe",
  "successfully loaded",
];

describe("state presentation components", () => {
  it("renders the loading state with status semantics, busy flag and spinner", () => {
    const html = renderToStaticMarkup(
      <LoadingState
        title="Loading historical readings…"
        description="Please wait."
        action={<button type="button">Cancel</button>}
      />,
    );

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('data-state="loading"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Loading historical readings…");
    expect(html).toContain("Please wait.");
    expect(html).toContain(">Cancel</button>");
    expect(html).not.toContain("style=");
  });

  it("renders the empty state without live or loaded semantics", () => {
    const html = renderToStaticMarkup(
      <EmptyState title="No historical readings loaded." />,
    );

    expect(html).toContain('data-state="empty"');
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain("aria-busy");
    expect(html).toContain("No historical readings loaded.");
    expect(html).toContain('aria-hidden="true"');
  });

  it("renders the error state as an alert with action composition", () => {
    const html = renderToStaticMarkup(
      <ErrorState
        title="Request failed"
        description="Local API returned HTTP 503."
        action={<button type="button">Check again</button>}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('data-state="error"');
    expect(html).toContain("Request failed");
    expect(html).toContain("Local API returned HTTP 503.");
    expect(html).toContain(">Check again</button>");
  });

  it("renders neutral information with a note role", () => {
    const html = renderToStaticMarkup(
      <InfoState
        title="Historical replay only"
        description="This is not live monitoring."
      />,
    );

    expect(html).toContain('role="note"');
    expect(html).toContain('data-state="info"');
    expect(html).toContain("Historical replay only");
    expect(html).toContain("This is not live monitoring.");
    expect(html).not.toContain('role="alert"');
  });

  it("renders only caller-supplied wording and adds no hardcoded safety claims", () => {
    const states = [
      renderToStaticMarkup(<LoadingState title="Loading" />),
      renderToStaticMarkup(<EmptyState title="Empty" />),
      renderToStaticMarkup(<ErrorState title="Error" />),
      renderToStaticMarkup(<InfoState title="Info" />),
    ];

    for (const html of states) {
      const textOnly = html
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .toLowerCase();
      for (const claim of FORBIDDEN_DEFAULT_CLAIMS) {
        expect(textOnly).not.toContain(claim);
      }
      expect(html).not.toContain("style=");
    }
  });

  it("preserves long translated titles and descriptions in Gujarati and Tamil", () => {
    const guTitle = translate("gu", "wq.loading");
    const taDescription = translate("ta", "wq.empty");
    const html = renderToStaticMarkup(
      <LoadingState title={guTitle} description={taDescription} />,
    );

    expect(html).toContain(guTitle);
    expect(html).toContain(taDescription);
    expect(html).not.toContain("style=");
  });
});

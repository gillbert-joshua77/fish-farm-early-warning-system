import type { ReactNode } from "react";
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../../i18n/I18nProvider";
import { translate } from "../../i18n";
import { Card, CardContent, CardFooter, CardHeader } from "./Card";

function renderToStaticMarkup(node: ReactNode): string {
  return renderRaw(<I18nProvider storage={null}>{node}</I18nProvider>);
}

describe("Card", () => {
  it("renders a token-based container with configurable element, variant and padding", () => {
    const html = renderToStaticMarkup(
      <Card
        as="section"
        variant="subtle"
        padding="lg"
        aria-label="Test section"
        data-testid="card"
      >
        Content
      </Card>,
    );
    const tag = html.match(/<section[^>]*data-testid="card"[^>]*>/)?.[0] ?? "";

    expect(tag.startsWith("<section")).toBe(true);
    expect(tag).toContain('aria-label="Test section"');
    expect(tag).toContain("subtle");
    expect(tag).toContain("paddingLg");
    expect(html).toContain("Content");
    expect(html).not.toContain("style=");
  });

  it("supports the inset variant and no-padding mode", () => {
    const html = renderToStaticMarkup(
      <Card as="article" variant="inset" padding="none" data-testid="inset">
        Inset
      </Card>,
    );
    const tag = html.match(/<article[^>]*data-testid="inset"[^>]*>/)?.[0] ?? "";

    expect(tag.startsWith("<article")).toBe(true);
    expect(tag).toContain("inset");
    expect(tag).toContain("paddingNone");
  });

  it("composes header, content and footer with semantic heading levels", () => {
    const html = renderToStaticMarkup(
      <Card>
        <CardHeader
          kicker="Kicker"
          title="Card title"
          description="Card description"
          actions={<button type="button">Action</button>}
          headingLevel={2}
          headingId="card-heading"
        />
        <CardContent>
          <p>Body content</p>
        </CardContent>
        <CardFooter>
          <span>Footer content</span>
        </CardFooter>
      </Card>,
    );

    expect(html).toContain('id="card-heading"');
    expect(html).toMatch(/<h2[^>]*id="card-heading"[^>]*>Card title<\/h2>/);
    expect(html).toContain("Kicker");
    expect(html).toContain("Card description");
    expect(html).toContain("Body content");
    expect(html).toContain("Footer content");
    expect(html).not.toContain("style=");
  });

  it("preserves long Gujarati and Tamil translated content without truncation or mutation", () => {
    const guTitle = translate("gu", "alert.title");
    const taDescription = translate("ta", "alert.empty");
    const html = renderToStaticMarkup(
      <Card>
        <CardHeader title={guTitle} description={taDescription} />
      </Card>,
    );

    expect(html).toContain(guTitle);
    expect(html).toContain(taDescription);
    expect(html).not.toContain("…");
    expect(html).not.toContain("style=");
  });
});

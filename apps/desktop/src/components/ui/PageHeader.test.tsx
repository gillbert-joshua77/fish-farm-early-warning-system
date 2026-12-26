import type { ReactNode } from "react";
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../../i18n/I18nProvider";
import { translate } from "../../i18n";
import { PageHeader, SectionHeader } from "./PageHeader";

function renderToStaticMarkup(node: ReactNode): string {
  return renderRaw(<I18nProvider storage={null}>{node}</I18nProvider>);
}

describe("PageHeader", () => {
  it("renders a page title with eyebrow, description and action area", () => {
    const html = renderToStaticMarkup(
      <PageHeader
        eyebrow="Application foundation"
        title="Overview"
        description="Page description"
        actions={<button type="button">Refresh</button>}
      />,
    );

    expect(html).toMatch(/<header[^>]*>/);
    expect(html).toMatch(/<h1[^>]*>Overview<\/h1>/);
    expect(html).toContain("Application foundation");
    expect(html).toContain("Page description");
    expect(html).toContain(">Refresh</button>");
    expect(html).not.toContain("style=");
  });

  it("supports a level-two heading for pages inside an application shell", () => {
    const html = renderToStaticMarkup(
      <PageHeader title="Overview" headingLevel={2} headingId="page-title" />,
    );

    expect(html).toMatch(/<h2[^>]*id="page-title"[^>]*>Overview<\/h2>/);
    expect(html).not.toContain("<h1");
  });

  it("renders long Gujarati and Tamil header text without truncation", () => {
    const guTitle = translate("gu", "alert.title");
    const taDescription = translate("ta", "wq.empty");
    const html = renderToStaticMarkup(
      <PageHeader title={guTitle} description={taDescription} />,
    );

    expect(html).toContain(guTitle);
    expect(html).toContain(taDescription);
    expect(html).not.toContain("style=");
  });
});

describe("SectionHeader", () => {
  it("renders a section title with optional kicker, description and actions", () => {
    const html = renderToStaticMarkup(
      <SectionHeader
        kicker="Kicker"
        title="Section title"
        description="Section description"
        actions={<span>Action</span>}
      />,
    );

    expect(html).toMatch(/<h3[^>]*>Section title<\/h3>/);
    expect(html).toContain("Kicker");
    expect(html).toContain("Section description");
    expect(html).toContain(">Action</span>");
    expect(html).not.toContain("style=");
  });

  it("supports heading levels two and four with an optional id", () => {
    const levelTwo = renderToStaticMarkup(
      <SectionHeader title="Two" headingLevel={2} headingId="two" />,
    );
    const levelFour = renderToStaticMarkup(
      <SectionHeader title="Four" headingLevel={4} />,
    );

    expect(levelTwo).toMatch(/<h2[^>]*id="two"[^>]*>Two<\/h2>/);
    expect(levelFour).toMatch(/<h4[^>]*>Four<\/h4>/);
  });
});

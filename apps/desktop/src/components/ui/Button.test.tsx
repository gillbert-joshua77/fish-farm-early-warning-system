import type { ReactNode } from "react";
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../../i18n/I18nProvider";
import { translate } from "../../i18n";
import Button, { IconButton, type ButtonVariant } from "./Button";

function renderToStaticMarkup(node: ReactNode): string {
  return renderRaw(<I18nProvider storage={null}>{node}</I18nProvider>);
}

function tagForTestId(html: string, testId: string): string {
  const markerIndex = html.indexOf(`data-testid="${testId}"`);
  if (markerIndex === -1) {
    throw new Error(`Missing test id: ${testId}`);
  }
  const tagStart = html.lastIndexOf("<", markerIndex);
  const tagEnd = html.indexOf(">", markerIndex);
  return html.slice(tagStart, tagEnd + 1);
}

describe("Button", () => {
  it("renders a semantic button for every variant with token-based classes", () => {
    const variants: ButtonVariant[] = [
      "primary",
      "secondary",
      "neutral",
      "destructive",
    ];

    for (const variant of variants) {
      const html = renderToStaticMarkup(
        <Button variant={variant} data-testid={`button-${variant}`}>
          Label {variant}
        </Button>,
      );
      const tag = tagForTestId(html, `button-${variant}`);

      expect(tag.startsWith("<button")).toBe(true);
      expect(tag).toContain('type="button"');
      expect(tag).toContain(variant);
      expect(tag).not.toContain(" disabled");
      expect(tag).not.toContain("tabindex=");
      expect(html).not.toContain("style=");
    }
  });

  it("forwards native button attributes and an explicit submit type", () => {
    const html = renderToStaticMarkup(
      <Button
        type="submit"
        name="action"
        value="save"
        data-testid="submit-button"
        onClick={() => {}}
      >
        Save
      </Button>,
    );
    const tag = tagForTestId(html, "submit-button");

    expect(tag).toContain('type="submit"');
    expect(tag).toContain('name="action"');
    expect(tag).toContain('value="save"');
  });

  it("supports the disabled state without removing keyboard semantics", () => {
    const html = renderToStaticMarkup(
      <Button disabled data-testid="disabled-button">
        Disabled
      </Button>,
    );
    const tag = tagForTestId(html, "disabled-button");

    expect(tag.toLowerCase()).toContain("disabled");
    expect(tag.startsWith("<button")).toBe(true);
    expect(tag).not.toContain("tabindex=");
  });

  it("disables the button while loading and marks it busy", () => {
    const html = renderToStaticMarkup(
      <Button
        loading
        loadingLabel="Loading…"
        data-testid="loading-button"
      >
        Load
      </Button>,
    );
    const tag = tagForTestId(html, "loading-button");

    expect(tag.toLowerCase()).toContain("disabled");
    expect(tag).toContain('aria-busy="true"');
    expect(tag).toContain('data-loading="true"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Loading…");
    expect(html).not.toContain(">Load<");
  });

  it("keeps children when loading has no translated loading label", () => {
    const html = renderToStaticMarkup(
      <Button loading data-testid="loading-plain-button">
        Save
      </Button>,
    );
    const tag = tagForTestId(html, "loading-plain-button");

    expect(tag).toContain('aria-busy="true"');
    expect(html).toContain("Save");
    expect(html).toContain('aria-hidden="true"');
  });

  it("supports a small full-width presentation and caller classes", () => {
    const html = renderToStaticMarkup(
      <Button
        size="sm"
        fullWidth
        className="caller-class"
        data-testid="small-button"
      >
        Small
      </Button>,
    );
    const tag = tagForTestId(html, "small-button");

    expect(tag).toContain("sm");
    expect(tag).toContain("fullWidth");
    expect(tag).toContain("caller-class");
  });

  it("renders translated button text supplied through props", () => {
    const guLabel = translate("gu", "health.retry");
    const taLabel = translate("ta", "wq.load");
    const guHtml = renderToStaticMarkup(<Button>{guLabel}</Button>);
    const taHtml = renderToStaticMarkup(<Button>{taLabel}</Button>);

    expect(guHtml).toContain(guLabel);
    expect(taHtml).toContain(taLabel);
  });
});

describe("IconButton", () => {
  it("requires an accessible name and hides the decorative icon", () => {
    const html = renderToStaticMarkup(
      <IconButton label="Close panel" data-testid="icon-button">
        ✕
      </IconButton>,
    );
    const tag = tagForTestId(html, "icon-button");

    expect(tag.startsWith("<button")).toBe(true);
    expect(tag).toContain('type="button"');
    expect(tag).toContain('aria-label="Close panel"');
    expect(tag).not.toContain("tabindex=");
    expect(html).toContain('<span class="');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("✕");
  });

  it("supports disabled and loading states on icon buttons", () => {
    const disabledHtml = renderToStaticMarkup(
      <IconButton label="Delete" disabled data-testid="disabled-icon">
        ␡
      </IconButton>,
    );
    const loadingHtml = renderToStaticMarkup(
      <IconButton label="Refresh" loading data-testid="loading-icon">
        ↻
      </IconButton>,
    );

    expect(tagForTestId(disabledHtml, "disabled-icon").toLowerCase()).toContain(
      "disabled",
    );
    const loadingTag = tagForTestId(loadingHtml, "loading-icon");
    expect(loadingTag.toLowerCase()).toContain("disabled");
    expect(loadingTag).toContain('aria-busy="true"');
    expect(loadingTag).toContain('aria-label="Refresh"');
  });

  it("accepts a translated accessible name", () => {
    const label = translate("ta", "health.retry");
    const html = renderToStaticMarkup(
      <IconButton label={label} data-testid="translated-icon">
        ⟳
      </IconButton>,
    );

    expect(html).toContain(`aria-label="${label}"`);
  });
});

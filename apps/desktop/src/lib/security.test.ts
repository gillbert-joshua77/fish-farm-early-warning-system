import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  DEV_SERVER_ORIGIN,
  getContentSecurityPolicy,
  isSafeExternalUrl,
  isTrustedAppNavigation,
} from "../../electron/security";

describe("isSafeExternalUrl (E1)", () => {
  it("accepts https URLs", () => {
    expect(isSafeExternalUrl("https://example.com")).toBe(true);
    expect(isSafeExternalUrl("https://example.com/path?q=1#frag")).toBe(true);
  });

  it("rejects javascript, data, file and other unsafe schemes", () => {
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl("data:text/html,<h1>x</h1>")).toBe(false);
    expect(isSafeExternalUrl("file:///C:/Windows/system.ini")).toBe(false);
    expect(isSafeExternalUrl("http://example.com")).toBe(false);
    expect(isSafeExternalUrl("ftp://example.com/file")).toBe(false);
    expect(isSafeExternalUrl("vbscript:msgbox(1)")).toBe(false);
  });

  it("rejects malformed or empty URLs", () => {
    expect(isSafeExternalUrl("")).toBe(false);
    expect(isSafeExternalUrl("   ")).toBe(false);
    expect(isSafeExternalUrl("not a url")).toBe(false);
    expect(isSafeExternalUrl("://missing-scheme")).toBe(false);
  });
});

describe("isTrustedAppNavigation (E2)", () => {
  const devOptions = {
    isPackaged: false,
    devServerOrigin: DEV_SERVER_ORIGIN,
    appIndexPath: "C:/app/dist/index.html",
  };

  it("allows the Vite dev server origin in development", () => {
    expect(isTrustedAppNavigation("http://127.0.0.1:5173/", devOptions)).toBe(true);
    expect(
      isTrustedAppNavigation("http://127.0.0.1:5173/src/main.tsx", devOptions),
    ).toBe(true);
  });

  it("blocks untrusted origins in development", () => {
    expect(isTrustedAppNavigation("https://evil.example", devOptions)).toBe(false);
    expect(isTrustedAppNavigation("http://localhost:5173/", devOptions)).toBe(false);
    expect(isTrustedAppNavigation("http://127.0.0.1:3000/", devOptions)).toBe(false);
    expect(isTrustedAppNavigation("file:///C:/app/dist/index.html", devOptions)).toBe(false);
  });

  const packagedOptions = {
    isPackaged: true,
    devServerOrigin: DEV_SERVER_ORIGIN,
    appIndexPath: "C:\\Users\\User\\Desktop\\College\\TechExpo 2027\\apps\\desktop\\dist\\index.html",
  };

  it("allows the packaged app index file in production", () => {
    expect(
      isTrustedAppNavigation(
        "file:///C:/Users/User/Desktop/College/TechExpo%202027/apps/desktop/dist/index.html",
        packagedOptions,
      ),
    ).toBe(true);
  });

  it("rejects other file paths and non-file origins in production", () => {
    expect(
      isTrustedAppNavigation("file:///C:/Windows/system32/drivers/etc/hosts", packagedOptions),
    ).toBe(false);
    expect(isTrustedAppNavigation("https://evil.example", packagedOptions)).toBe(false);
    expect(isTrustedAppNavigation("http://127.0.0.1:5173/", packagedOptions)).toBe(false);
  });

  it("rejects remote-host file URLs even when pathname matches the app index", () => {
    // Authority/host must be empty for a trusted local file URL.
    expect(
      isTrustedAppNavigation(
        "file://evil.example/C:/Users/User/Desktop/College/TechExpo%202027/apps/desktop/dist/index.html",
        packagedOptions,
      ),
    ).toBe(false);
    expect(
      isTrustedAppNavigation(
        "file://127.0.0.1/C:/Users/User/Desktop/College/TechExpo%202027/apps/desktop/dist/index.html",
        packagedOptions,
      ),
    ).toBe(false);
  });

  it("rejects malformed percent-encoded file paths without throwing", () => {
    expect(() =>
      isTrustedAppNavigation(
        "file:///C:/Users/User/Desktop/College/TechExpo%202027/apps/desktop/dist/%E0%A4%A",
        packagedOptions,
      ),
    ).not.toThrow();
    expect(
      isTrustedAppNavigation(
        "file:///C:/Users/User/Desktop/College/TechExpo%202027/apps/desktop/dist/%E0%A4%A",
        packagedOptions,
      ),
    ).toBe(false);
  });

  it("rejects malformed navigation targets", () => {
    expect(isTrustedAppNavigation("", devOptions)).toBe(false);
    expect(isTrustedAppNavigation("not-a-url", devOptions)).toBe(false);
  });
});

describe("getContentSecurityPolicy (E3)", () => {
  it("production CSP is tight and has no unsafe-inline or localhost wildcard", () => {
    const csp = getContentSecurityPolicy({ isPackaged: true });
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).toContain("connect-src 'self' http://127.0.0.1:8000");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("127.0.0.1:*");
    expect(csp).not.toContain("ws://");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("development CSP allows only the scoped dev websocket and local API", () => {
    const csp = getContentSecurityPolicy({ isPackaged: false });
    expect(csp).toContain("connect-src 'self' http://127.0.0.1:8000 ws://127.0.0.1:5173");
    expect(csp).not.toContain("127.0.0.1:*");
    // Dev allows unsafe-inline scripts because Vite injects the React Refresh
    // preamble as an inline module script; nonce injection is not reliable because
    // Vite serves the HTML outside Electron's header/body control.
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    // Dev allows unsafe-inline for styles because Vite injects style tags during HMR.
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
  });

  it("keeps development and production CSP policies separate (dev-only exceptions)", () => {
    const dev = getContentSecurityPolicy({ isPackaged: false, delivery: "header" });
    const prod = getContentSecurityPolicy({ isPackaged: true, delivery: "meta" });

    // Production remains restrictive.
    expect(prod).toContain("script-src 'self'");
    expect(prod).toContain("style-src 'self'");
    expect(prod).not.toContain("unsafe-inline");
    expect(prod).not.toContain("ws://");
    expect(prod).not.toContain("127.0.0.1:*");
    expect(prod).toContain("connect-src 'self' http://127.0.0.1:8000");

    // Dev-only exceptions are present only in dev.
    expect(dev).toContain("script-src 'self' 'unsafe-inline'");
    expect(dev).toContain("style-src 'self' 'unsafe-inline'");
    expect(dev).toContain("ws://127.0.0.1:5173");
    // Both preserve the exact API restriction.
    expect(dev).toContain("http://127.0.0.1:8000");
    expect(prod).toContain("http://127.0.0.1:8000");
  });

  it("meta-delivered CSP omits frame-ancestors (not enforceable via meta)", () => {
    const metaCsp = getContentSecurityPolicy({ isPackaged: true, delivery: "meta" });
    const headerCsp = getContentSecurityPolicy({ isPackaged: true, delivery: "header" });
    expect(metaCsp).not.toContain("frame-ancestors");
    expect(headerCsp).toContain("frame-ancestors 'none'");
  });
});

describe("generated production dist/index.html CSP (E3 delivery)", () => {
  it("contains the restrictive production CSP meta tag", () => {
    const distIndexPath = path.resolve(__dirname, "../../dist/index.html");
    const html = readFileSync(distIndexPath, "utf8");

    const expectedCsp = getContentSecurityPolicy({ isPackaged: true, delivery: "meta" });
    const metaTag = `<meta http-equiv="Content-Security-Policy" content="${expectedCsp}" />`;
    expect(html).toContain(metaTag);

    // Explicit guards against regression to the old broad/unsafe policy.
    expect(html).not.toContain("unsafe-inline");
    expect(html).not.toContain("127.0.0.1:*");
    expect(html).not.toContain("ws://");
    expect(html).toContain("connect-src 'self' http://127.0.0.1:8000");
    expect(html).toContain("script-src 'self'");
    expect(html).toContain("style-src 'self'");
    expect(html).not.toContain("frame-ancestors");
  });
});
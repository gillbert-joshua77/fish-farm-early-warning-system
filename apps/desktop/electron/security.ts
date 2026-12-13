export const DEV_SERVER_URL = "http://127.0.0.1:5173";
export const DEV_SERVER_ORIGIN = new URL(DEV_SERVER_URL).origin;

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(["https:"]);

export function isSafeExternalUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== "string" || rawUrl.trim() === "") {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  return ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol);
}

export type NavigationTrustOptions = {
  isPackaged: boolean;
  devServerOrigin: string;
  appIndexPath: string;
};

function normalizePathForComparison(filePath: string): string {
  return filePath.replace(/\\/g, "/").toLowerCase();
}

function fileUrlToPathname(url: URL): string | null {
  // Reject remote/authoritative file URLs (e.g. file://server/share). Only
  // local file URLs with an empty host/authority are trusted candidates.
  if (url.hostname !== "") {
    return null;
  }

  let decoded: string;
  try {
    // Decode percent-encoding and normalize drive-letter leading slash on Windows.
    decoded = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }

  if (/^\/[a-zA-Z]:\//.test(decoded)) {
    return decoded.slice(1);
  }
  return decoded;
}

export function isTrustedAppNavigation(
  targetUrl: string,
  options: NavigationTrustOptions,
): boolean {
  if (typeof targetUrl !== "string" || targetUrl.trim() === "") {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return false;
  }

  if (options.isPackaged) {
    if (parsed.protocol !== "file:") {
      return false;
    }
    const targetPathname = fileUrlToPathname(parsed);
    if (targetPathname === null) {
      return false;
    }
    const targetPath = normalizePathForComparison(targetPathname);
    const allowedPath = normalizePathForComparison(options.appIndexPath);
    return targetPath === allowedPath;
  }

  return parsed.origin === options.devServerOrigin;
}

export type CspDelivery = "header" | "meta";

export function getContentSecurityPolicy(options: {
  isPackaged: boolean;
  delivery?: CspDelivery;
}): string {
  // Production: no dev-server websockets, no broad localhost port wildcard.
  // Development: allow the Vite dev server websocket for HMR, scoped to the
  // exact dev origin/port. 'unsafe-inline' is allowed for scripts/styles in
  // dev only because Vite injects the React Refresh preamble as an inline
  // <script type="module"> and HMR may inject style tags at runtime. A
  // nonce-based approach was not used because the Vite dev server generates
  // the HTML (including the inline preamble) outside Electron's control, so a
  // response-header nonce cannot be reliably attached to that script. This
  // exception is DEV-ONLY; production uses bundled external assets with 'self'.
  const connectSources = options.isPackaged
    ? "'self' http://127.0.0.1:8000"
    : "'self' http://127.0.0.1:8000 ws://127.0.0.1:5173";

  const scriptSrc = options.isPackaged ? "'self'" : "'self' 'unsafe-inline'";
  const styleSrc = options.isPackaged ? "'self'" : "'self' 'unsafe-inline'";

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    `style-src ${styleSrc}`,
    `connect-src ${connectSources}`,
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ];

  // frame-ancestors is enforced via HTTP response header; browsers ignore it
  // when delivered via <meta>, so we omit it from the meta-delivered policy to
  // avoid a false sense of enforcement.
  if (options.delivery !== "meta") {
    directives.push("frame-ancestors 'none'");
  }

  return directives.join("; ");
}

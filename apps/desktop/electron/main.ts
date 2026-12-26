import { app, BrowserWindow, session, shell } from "electron";
import fs from "node:fs";
import path from "node:path";

import { ApiRuntimeSupervisor } from "./apiRuntime";
import {
  DEV_SERVER_ORIGIN,
  DEV_SERVER_URL,
  getContentSecurityPolicy,
  isSafeExternalUrl,
  isTrustedAppNavigation,
} from "./security";

let apiRuntime: ApiRuntimeSupervisor | null = null;
let apiStopStarted = false;
let apiStopFinished = false;

// App-owned log file. Packaged Electron has no console on Windows, so the same
// lines are also written under the Electron user-data directory.
function logLine(message: string, isError = false): void {
  if (isError) {
    console.error(message);
  } else {
    console.log(message);
  }
  try {
    const logDir = path.join(app.getPath("userData"), "logs");
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, "desktop.log"), `${message}\n`, "utf8");
  } catch {
    // Logging must never block startup or shutdown.
  }
}

function createApiRuntime(): ApiRuntimeSupervisor {
  const userData = app.getPath("userData");
  return new ApiRuntimeSupervisor({
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    runtimeBaseDir: path.join(userData, "runtime"),
    evidenceDir: path.join(userData, "evidence-log"),
    liveDbPath: path.join(userData, "runtime", "live", "live_demo.db"),
    logFilePath: path.join(userData, "logs", "backend.log"),
    onStatus: (status) => {
      const pid = status.pid !== null ? ` pid=${status.pid}` : "";
      const detail = status.detail !== null ? ` detail=${status.detail}` : "";
      logLine(
        `[desktop] managed API ${status.phase}${pid}${detail}`,
        status.phase === "failed",
      );
    },
  });
}

app.on("before-quit", (event) => {
  if (apiStopFinished || apiRuntime === null || !apiRuntime.isActive()) {
    return;
  }
  event.preventDefault();
  if (apiStopStarted) {
    return;
  }
  apiStopStarted = true;
  const runtime = apiRuntime;
  void runtime.stop().finally(() => {
    apiStopFinished = true;
    app.quit();
  });
});

// Last-resort cleanup so the owned child is not left behind on abrupt exit.
process.once("exit", () => {
  apiRuntime?.killOwnedChildSync();
});

function getAppIndexPath(): string {
  return path.join(__dirname, "../dist/index.html");
}

function installContentSecurityPolicy(): void {
  // Dev only: the Vite dev server is served over http, so response-header CSP
  // applies. The packaged renderer loads from file:// where Electron cannot
  // deliver HTTP response headers; production CSP is injected as a <meta> tag
  // into dist/index.html by the Vite build (see vite.config.mts).
  if (app.isPackaged) {
    return;
  }

  const csp = getContentSecurityPolicy({ isPackaged: false, delivery: "header" });

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = {
      ...details.responseHeaders,
      "Content-Security-Policy": [csp],
    };
    callback({ responseHeaders });
  });
}

function isTrustedNavigation(targetUrl: string): boolean {
  return isTrustedAppNavigation(targetUrl, {
    isPackaged: app.isPackaged,
    devServerOrigin: DEV_SERVER_ORIGIN,
    appIndexPath: getAppIndexPath(),
  });
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: "#0b1220",
    title: "Fish Farm Early-Warning System",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  window.once("ready-to-show", () => window.show());

  window.webContents.on("did-finish-load", () => {
    console.log("[desktop] renderer finished loading");
  });

  window.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL) => {
      console.error(
        `[desktop] renderer failed to load (${errorCode}): ${errorDescription} ${validatedURL}`,
      );
    },
  );

  window.webContents.on("render-process-gone", (_event, details) => {
    console.error(`[desktop] renderer process gone: ${details.reason}`);
  });

  // E1: Validate external URLs before opening. Only explicit safe schemes.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    } else {
      console.warn(`[desktop] blocked unsafe external URL: ${url}`);
    }
    return { action: "deny" };
  });

  // E2: Prevent main-frame navigation away from trusted local app origin.
  window.webContents.on("will-navigate", (event, url) => {
    if (isTrustedNavigation(url)) {
      return;
    }
    event.preventDefault();
    console.warn(`[desktop] blocked untrusted navigation: ${url}`);
  });

  // Defense in depth: block renderer-initiated top-frame redirects.
  window.webContents.on("will-redirect", (event, url) => {
    if (isTrustedNavigation(url)) {
      return;
    }
    event.preventDefault();
    console.warn(`[desktop] blocked untrusted redirect: ${url}`);
  });

  if (app.isPackaged) {
    void window.loadFile(getAppIndexPath());
  } else {
    void window.loadURL(DEV_SERVER_URL);
  }
}

app.whenReady().then(async () => {
  installContentSecurityPolicy();

  apiRuntime = createApiRuntime();
  const started = await apiRuntime.start();
  if (apiStopStarted) {
    return;
  }
  if (!started.ok) {
    logLine(
      `[desktop] managed API not ready (${started.detail ?? "unknown"}); continuing with backend unavailable`,
      true,
    );
  } else {
    logLine(`[desktop] managed API ready at ${apiRuntime.healthUrl}`);
  }

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

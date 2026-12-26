const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const RENDERER_FILE = path.join(__dirname, "..", "dist", "index.html");
const SCREENSHOT_PATH = path.join(process.env.TEMP || ".", "a5-live-page.png");
const METRICS_SCREENSHOT_PATH = path.join(
  process.env.TEMP || ".",
  "a5-live-metrics.png",
);

const READ_PAGE_SCRIPT = `(() => {
  const text = (id) => document.querySelector('[data-testid="' + id + '"]')?.textContent?.trim() ?? null;
  const qualities = Array.from(document.querySelectorAll('[data-parameter]')).map((el) => ({
    parameter: el.getAttribute("data-parameter"),
    quality: el.getAttribute("data-quality"),
  }));
  return {
    banner: text("live-simulated-banner"),
    pondId: text("live-pond-id"),
    source: text("live-source"),
    mode: text("live-mode"),
    streamState: document.querySelector('[data-testid="live-stream-status"]')?.getAttribute("data-state") ?? null,
    freshness: document.querySelector('[data-testid="live-freshness"]')?.getAttribute("data-freshness") ?? null,
    lastUpdate: text("live-last-update"),
    error: text("live-error"),
    noData: text("live-no-data"),
    qualities,
    historyRows: document.querySelectorAll('[data-testid="live-history-row"]').length,
  };
})()`;

async function main() {
  await app.whenReady();

  const watchdog = setTimeout(() => {
    console.error("A5_LIVE_VERIFY_TIMEOUT");
    app.exit(2);
  }, 30000);

  const window = new BrowserWindow({
    width: 1440,
    height: 1000,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  await window.loadFile(RENDERER_FILE);
  await new Promise((resolve) => setTimeout(resolve, 1500));

  await window.webContents.executeJavaScript(
    "document.querySelector('[data-testid=\"nav-live\"]')?.click(); true",
  );
  await new Promise((resolve) => setTimeout(resolve, 6000));

  const page = await window.webContents.executeJavaScript(READ_PAGE_SCRIPT);
  console.log(`A5_LIVE_PAGE=${JSON.stringify(page, null, 2)}`);

  try {
    const image = await window.webContents.capturePage();
    fs.writeFileSync(SCREENSHOT_PATH, image.toPNG());
    console.log(`A5_LIVE_SCREENSHOT=${SCREENSHOT_PATH}`);

    await window.webContents.executeJavaScript(
      "document.querySelector('[data-testid=\"live-metrics\"]')?.scrollIntoView({block: 'center'}); true",
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    const metricsImage = await window.webContents.capturePage();
    fs.writeFileSync(METRICS_SCREENSHOT_PATH, metricsImage.toPNG());
    console.log(`A5_LIVE_METRICS_SCREENSHOT=${METRICS_SCREENSHOT_PATH}`);
  } catch (error) {
    console.error("A5_LIVE_SCREENSHOT_FAILED", error);
  }

  clearTimeout(watchdog);
  app.quit();

  const ok = page.banner !== null && page.error === null && page.noData === null;
  if (!ok) {
    console.error("A5_LIVE_PAGE_NOT_OK");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});

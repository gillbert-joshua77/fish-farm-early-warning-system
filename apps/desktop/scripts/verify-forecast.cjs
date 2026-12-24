const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const RENDERER_FILE = path.join(__dirname, "..", "dist", "index.html");
const SCREENSHOT_PATH = path.join(process.env.TEMP || ".", "a6-forecast-page.png");
const METRICS_SCREENSHOT_PATH = path.join(
  process.env.TEMP || ".",
  "a6-forecast-metrics.png",
);

const READ_PAGE_SCRIPT = `(() => {
  const text = (id) => document.querySelector('[data-testid="' + id + '"]')?.textContent?.trim() ?? null;
  const cards = Array.from(document.querySelectorAll('[data-parameter]')).map((el) => {
    const id = el.getAttribute("data-testid");
    return {
      parameter: el.getAttribute("data-parameter"),
      status: el.getAttribute("data-status"),
      value: text(id + "-value"),
    };
  });
  return {
    banner: text("forecast-experimental-banner"),
    pondId: text("forecast-pond-id"),
    method: text("forecast-method"),
    modelVersion: text("forecast-model-version"),
    generatedAt: text("forecast-generated-at"),
    inputCount: text("forecast-input-count"),
    horizon: document.querySelector('[data-testid="forecast-horizon-select"]')?.value ?? null,
    error: text("forecast-error"),
    cards,
    limitations: document.querySelectorAll('[data-testid="forecast-limitations"] li').length,
  };
})()`;

async function main() {
  await app.whenReady();

  const watchdog = setTimeout(() => {
    console.error("A6_FORECAST_VERIFY_TIMEOUT");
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
    "document.querySelector('[data-testid=\\\"nav-forecast\\\"]')?.click(); true",
  );
  await new Promise((resolve) => setTimeout(resolve, 6000));

  const page = await window.webContents.executeJavaScript(READ_PAGE_SCRIPT);
  console.log(`A6_FORECAST_PAGE=${JSON.stringify(page, null, 2)}`);

  try {
    const image = await window.webContents.capturePage();
    fs.writeFileSync(SCREENSHOT_PATH, image.toPNG());
    console.log(`A6_FORECAST_SCREENSHOT=${SCREENSHOT_PATH}`);

    await window.webContents.executeJavaScript(
      "document.querySelector('[data-testid=\\\"forecast-metrics\\\"]')?.scrollIntoView({block: 'center'}); true",
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    const metricsImage = await window.webContents.capturePage();
    fs.writeFileSync(METRICS_SCREENSHOT_PATH, metricsImage.toPNG());
    console.log(`A6_FORECAST_METRICS_SCREENSHOT=${METRICS_SCREENSHOT_PATH}`);
  } catch (error) {
    console.error("A6_FORECAST_SCREENSHOT_FAILED", error);
  }

  clearTimeout(watchdog);
  app.quit();

  const ok = page.banner !== null && page.error === null && page.cards.length === 3;
  if (!ok) {
    console.error("A6_FORECAST_PAGE_NOT_OK");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});

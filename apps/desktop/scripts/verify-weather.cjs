const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const RENDERER_FILE = path.join(__dirname, "..", "dist", "index.html");
const SCREENSHOT_PATH = path.join(process.env.TEMP || ".", "a7-weather-page.png");
const DETAILS_SCREENSHOT_PATH = path.join(
  process.env.TEMP || ".",
  "a7-weather-details.png",
);

const READ_PAGE_SCRIPT = `(() => {
  const text = (id) => document.querySelector('[data-testid="' + id + '"]')?.textContent?.trim() ?? null;
  const banner = document.querySelector('[data-testid="weather-banner"]');
  return {
    banner: text("weather-banner"),
    bannerMode: banner?.getAttribute("data-mode") ?? null,
    bannerStatus: banner?.getAttribute("data-status") ?? null,
    provider: text("weather-provider"),
    location: text("weather-location"),
    resolvedLocation: text("weather-resolved-location"),
    status: text("weather-status"),
    observedAt: text("weather-observed-at"),
    retrievedAt: text("weather-retrieved-at"),
    units: text("weather-units"),
    cache: text("weather-cache"),
    configuration: text("weather-configuration"),
    fallbackReason: text("weather-fallback-reason"),
    temperature: text("weather-temperature"),
    condition: text("weather-condition"),
    forecastDays: document.querySelectorAll('[data-testid="weather-forecast-day"]').length,
    separation: text("weather-separation-note"),
    limitations: document.querySelectorAll('[data-testid="weather-limitations"] li').length,
    loading: document.querySelector('[data-testid="weather-loading"]') !== null,
    error: text("weather-error"),
  };
})()`;

async function main() {
  await app.whenReady();

  const watchdog = setTimeout(() => {
    console.error("A7_WEATHER_VERIFY_TIMEOUT");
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
    "document.querySelector('[data-testid=\\\"nav-weather\\\"]')?.click(); true",
  );
  await new Promise((resolve) => setTimeout(resolve, 4000));

  const page = await window.webContents.executeJavaScript(READ_PAGE_SCRIPT);
  console.log(`A7_WEATHER_PAGE=${JSON.stringify(page, null, 2)}`);

  try {
    const image = await window.webContents.capturePage();
    fs.writeFileSync(SCREENSHOT_PATH, image.toPNG());
    console.log(`A7_WEATHER_SCREENSHOT=${SCREENSHOT_PATH}`);

    await window.webContents.executeJavaScript(
      "document.querySelector('[data-testid=\\\"weather-current\\\"]')?.scrollIntoView({block: 'center'}); true",
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    const detailsImage = await window.webContents.capturePage();
    fs.writeFileSync(DETAILS_SCREENSHOT_PATH, detailsImage.toPNG());
    console.log(`A7_WEATHER_DETAILS_SCREENSHOT=${DETAILS_SCREENSHOT_PATH}`);
  } catch (error) {
    console.error("A7_WEATHER_SCREENSHOT_FAILED", error);
  }

  clearTimeout(watchdog);
  app.quit();

  const ok = page.banner !== null && page.error === null && page.loading === false;
  if (!ok) {
    console.error("A7_WEATHER_PAGE_NOT_OK");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});

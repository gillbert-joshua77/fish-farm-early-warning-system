const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const RENDERER_FILE = path.join(__dirname, "..", "dist", "index.html");
const SCREENSHOT_PATH = path.join(process.env.TEMP || ".", "a1-health-state.png");

async function main() {
  await app.whenReady();

  const watchdog = setTimeout(() => {
    console.error("A1_VERIFY_TIMEOUT");
    app.exit(2);
  }, 25000);

  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  await window.loadFile(RENDERER_FILE);
  await new Promise((resolve) => setTimeout(resolve, 5500));

  const status = await window.webContents.executeJavaScript(
    "document.querySelector('[data-testid=\"health-status\"]')?.textContent?.trim() ?? 'MISSING'",
  );

  console.log(`A1_VERIFY_STATUS=${status}`);

  try {
    const image = await window.webContents.capturePage();
    fs.writeFileSync(SCREENSHOT_PATH, image.toPNG());
    console.log(`A1_VERIFY_SCREENSHOT=${SCREENSHOT_PATH}`);
  } catch (error) {
    console.error("A1_VERIFY_SCREENSHOT_FAILED", error);
  }

  clearTimeout(watchdog);
  app.quit();
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});

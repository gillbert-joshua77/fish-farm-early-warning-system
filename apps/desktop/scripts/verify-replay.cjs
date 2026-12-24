/**
 * Bounded runtime check for the historical replay controls.
 *
 * Loads the built desktop app, selects one verified historical pond, loads the
 * existing read-only series, and exercises replay: enter, step, play/pause,
 * seek and jump-to-end. Captures three screenshots. Requires the backend on
 * 127.0.0.1:8000 and does not mock any data.
 */
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const RENDERER_FILE = path.join(__dirname, "..", "dist", "index.html");
const TEMP = process.env.TEMP || ".";
const SHOT_START = path.join(TEMP, "a5-replay-start.png");
const SHOT_MID = path.join(TEMP, "a5-replay-mid.png");
const SHOT_END = path.join(TEMP, "a5-replay-end.png");

const READ_SCRIPT = `(() => {
  const el = (id) => document.querySelector('[data-testid="' + id + '"]');
  const text = (id) => el(id)?.textContent?.trim() ?? null;
  const results = el("series-results");
  const points = document.querySelectorAll('[data-testid^="chart-point-"]');
  const timestamps = Array.from(points).slice(0, 3).map((node) => node.getAttribute("data-timestamp"));
  const lastTimestamps = Array.from(points).slice(-3).map((node) => node.getAttribute("data-timestamp"));
  return {
    replayActive: results?.getAttribute("data-replay-active") ?? null,
    enterVisible: el("replay-enter") !== null,
    modeBanner: text("replay-mode-banner"),
    cursor: text("replay-cursor-timestamp"),
    included: text("replay-records-included"),
    step: text("replay-step-label"),
    stepRecords: text("replay-step-record-count"),
    status: text("replay-status-note"),
    chartNote: text("replay-chart-note"),
    weatherNote: text("replay-weather-unavailable"),
    latestHidden: text("replay-latest-hidden"),
    latestCards: document.querySelectorAll('[data-testid^="latest-card-"]').length,
    axisStart: text("chart-axis-start"),
    axisEnd: text("chart-axis-end"),
    pointCount: points.length,
    firstTimestamps: timestamps,
    lastTimestamps,
    playDisabled: el("replay-play") ? el("replay-play").disabled : null,
    pauseDisabled: el("replay-pause") ? el("replay-pause").disabled : null,
    prevDisabled: el("replay-prev") ? el("replay-prev").disabled : null,
    nextDisabled: el("replay-next") ? el("replay-next").disabled : null,
    sliderValue: el("replay-slider") ? el("replay-slider").value : null,
    sliderMax: el("replay-slider") ? el("replay-slider").getAttribute("max") : null,
    unavailable: text("replay-unavailable-reason"),
    error: text("request-error") ?? text("validation-error"),
  };
})()`;

async function click(window, testId) {
  await window.webContents.executeJavaScript(
    `document.querySelector('[data-testid="${testId}"]')?.click(); true`,
  );
}

async function selectPond(window, pondId) {
  await window.webContents.executeJavaScript(`(() => {
    const select = document.querySelector('[data-testid="pond-id-input"]');
    if (!select) return false;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLSelectElement.prototype,
      "value",
    ).set;
    setter.call(select, ${JSON.stringify(pondId)});
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
}

async function waitFor(window, expression, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await window.webContents.executeJavaScript(`(() => ${expression})()`);
    if (ok) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function shot(window, filePath) {
  // Hidden windows can return a stale frame. Force a repaint, wait, then capture.
  window.webContents.invalidate();
  await new Promise((resolve) => setTimeout(resolve, 700));
  const image = await window.webContents.capturePage();
  fs.writeFileSync(filePath, image.toPNG());
}

async function scrollTo(window, testId) {
  await window.webContents.executeJavaScript(
    `document.querySelector('[data-testid="${testId}"]')?.scrollIntoView({block: 'start'}); true`,
  );
  await new Promise((resolve) => setTimeout(resolve, 400));
}

async function main() {
  await app.whenReady();

  const watchdog = setTimeout(() => {
    console.error("A5_REPLAY_VERIFY_TIMEOUT");
    app.exit(2);
  }, 90000);

  const window = new BrowserWindow({
    width: 1440,
    height: 1000,
    // Visible so the compositor paints current frames for the screenshots.
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  await window.loadFile(RENDERER_FILE);
  await new Promise((resolve) => setTimeout(resolve, 1200));

  await selectPond(window, "ara2_0677080b");
  await click(window, "load-series-button");

  const loaded = await waitFor(window, 'document.querySelector(\'[data-testid="series-results"]\') !== null');
  if (!loaded) {
    console.error("A5_REPLAY_SERIES_NOT_LOADED");
    console.log(`A5_REPLAY_STATE=${JSON.stringify(await window.webContents.executeJavaScript(READ_SCRIPT), null, 2)}`);
    clearTimeout(watchdog);
    app.exit(3);
    return;
  }

  const beforeReplay = await window.webContents.executeJavaScript(READ_SCRIPT);
  console.log(`A5_REPLAY_BEFORE=${JSON.stringify(beforeReplay, null, 2)}`);

  await click(window, "replay-enter");
  await new Promise((resolve) => setTimeout(resolve, 300));
  const atStart = await window.webContents.executeJavaScript(READ_SCRIPT);
  console.log(`A5_REPLAY_START=${JSON.stringify(atStart, null, 2)}`);
  await scrollTo(window, "replay-controls");
  await shot(window, SHOT_START);
  console.log(`A5_REPLAY_START_SCREENSHOT=${SHOT_START}`);

  // Step forward twice, then use the slider to seek near the middle.
  await click(window, "replay-next");
  await click(window, "replay-next");
  await new Promise((resolve) => setTimeout(resolve, 250));

  const midIndex = Math.floor(Number(atStart.sliderMax ?? 0) / 2);
  await window.webContents.executeJavaScript(`(() => {
    const slider = document.querySelector('[data-testid="replay-slider"]');
    if (!slider) return false;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set;
    setter.call(slider, String(${midIndex}));
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  await new Promise((resolve) => setTimeout(resolve, 400));
  const mid = await window.webContents.executeJavaScript(READ_SCRIPT);
  console.log(`A5_REPLAY_MID=${JSON.stringify(mid, null, 2)}`);
  await scrollTo(window, "series-chart");
  await shot(window, SHOT_MID);
  console.log(`A5_REPLAY_MID_SCREENSHOT=${SHOT_MID}`);

  // Play one tick, then pause.
  await click(window, "replay-play");
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await click(window, "replay-pause");
  await new Promise((resolve) => setTimeout(resolve, 200));
  const afterPlay = await window.webContents.executeJavaScript(READ_SCRIPT);
  console.log(`A5_REPLAY_AFTER_PLAY=${JSON.stringify(afterPlay, null, 2)}`);

  await click(window, "replay-end");
  await new Promise((resolve) => setTimeout(resolve, 400));
  const atEnd = await window.webContents.executeJavaScript(READ_SCRIPT);
  console.log(`A5_REPLAY_END=${JSON.stringify(atEnd, null, 2)}`);
  await scrollTo(window, "replay-controls");
  await shot(window, SHOT_END);
  console.log(`A5_REPLAY_END_SCREENSHOT=${SHOT_END}`);

  clearTimeout(watchdog);
  app.quit();

  const ok =
    beforeReplay.replayActive === "false" &&
    beforeReplay.latestCards === 3 &&
    atStart.modeBanner !== null &&
    atStart.cursor !== null &&
    atStart.latestCards === 0 &&
    atStart.prevDisabled === true &&
    atStart.nextDisabled === false &&
    mid.cursor !== null &&
    Number(mid.included?.split(" ")[0]?.replace(",", "") ?? 0) > 0 &&
    Number(afterPlay.sliderValue) > Number(mid.sliderValue) &&
    atEnd.nextDisabled === true &&
    atEnd.pointCount > atStart.pointCount;

  if (!ok) {
    console.error("A5_REPLAY_CHECK_NOT_OK");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});

import { useId } from "react";

import { useTranslation } from "../i18n/useTranslation";
import {
  isAtEnd,
  isAtStart,
  replayStepAt,
  type ReplayPlan,
  type ReplayState,
} from "../lib/replay";
import styles from "./ReplayPanel.module.css";

export interface ReplayHandlers {
  onEnter: () => void;
  onExit: () => void;
  onPlay: () => void;
  onPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onStart: () => void;
  onEnd: () => void;
  onSeek: (stepIndex: number) => void;
}

export interface ReplayControlsProps {
  plan: ReplayPlan;
  state: ReplayState;
  totalRecords: number;
  handlers: ReplayHandlers;
  /**
   * Localized clock description for the readout labels. Defaults to the
   * pinned archive wording, so the demo store can state its verified UTC
   * clock without changing any other caller.
   */
  clock?: string;
}

/**
 * Historical replay controls.
 *
 * All behaviour lives in the pure helpers in `lib/replay.ts`; this component
 * only renders the current state and reports user intent. Every visible
 * timestamp is the exact original source string.
 */
export function ReplayControls({
  plan,
  state,
  totalRecords,
  handlers,
  clock,
}: ReplayControlsProps) {
  const { t, formatCount } = useTranslation();
  const clockText = clock ?? t("wq.clock.istUnverified");
  const groupId = useId();
  const cursorId = `${groupId}-cursor`;
  const recordsId = `${groupId}-records`;

  if (!plan.ok) {
    return (
      <section className={styles.panel} data-testid="replay-controls">
        <h4 className={styles.title}>{t("wq.replay.title")}</h4>
        <p className={styles.unavailable} data-testid="replay-unavailable" role="alert">
          <strong>{t("wq.replay.unavailable")}</strong>
        </p>
        <p className={styles.reason} data-testid="replay-unavailable-reason">
          {t(`wq.replay.reason.${plan.reason}`)}
        </p>
        <p className={styles.note}>{t("wq.replay.sourceUnchanged")}</p>
      </section>
    );
  }

  if (!state.active) {
    return (
      <section className={styles.panel} data-testid="replay-controls">
        <div className={styles.enterRow}>
          <div>
            <h4 className={styles.title}>{t("wq.replay.title")}</h4>
            <p className={styles.note}>{t("wq.replay.enterHint")}</p>
          </div>
          <button
            type="button"
            className={styles.button}
            data-testid="replay-enter"
            aria-pressed="false"
            onClick={handlers.onEnter}
          >
            {t("wq.replay.enter")}
          </button>
        </div>
      </section>
    );
  }

  const step = replayStepAt(plan, state.stepIndex);
  const atStart = isAtStart(state);
  const atEnd = isAtEnd(state, plan);
  const stepTotal = plan.steps.length;

  return (
    <section className={styles.panel} data-testid="replay-controls">
      <p className={styles.modeBanner} data-testid="replay-mode-banner">
        {t("wq.replay.modeBanner")}
      </p>
      <div className={styles.enterRow}>
        <div>
          <h4 className={styles.title}>{t("wq.replay.title")}</h4>
          <p className={styles.note}>{t("wq.replay.activeNote")}</p>
        </div>
        <button
          type="button"
          className={styles.button}
          data-testid="replay-exit"
          aria-pressed="true"
          onClick={handlers.onExit}
        >
          {t("wq.replay.exit")}
        </button>
      </div>

      {step !== null && (
        <>
          <dl className={styles.readout}>
            <div>
              <dt id={cursorId}>{t("wq.replay.cursorLabel", { clock: clockText })}</dt>
              <dd data-testid="replay-cursor-timestamp">{step.timestamp}</dd>
            </div>
            <div>
              <dt id={recordsId}>{t("wq.replay.recordsIncluded")}</dt>
              <dd data-testid="replay-records-included">
                {t("wq.replay.recordsOf", {
                  included: formatCount(step.recordsIncluded),
                  total: formatCount(totalRecords),
                })}
              </dd>
            </div>
            <div>
              <dt>{t("wq.replay.stepLabel")}</dt>
              <dd data-testid="replay-step-label">
                {t("wq.replay.stepOf", {
                  step: formatCount(state.stepIndex + 1),
                  total: formatCount(stepTotal),
                })}
              </dd>
            </div>
            <div>
              <dt>{t("wq.replay.recordsThisStepLabel")}</dt>
              <dd data-testid="replay-step-record-count">
                {formatCount(step.recordCount)}
              </dd>
            </div>
          </dl>

          <div className={styles.sliderRow}>
            <label className={styles.label} htmlFor={`${groupId}-slider`}>
              {t("wq.replay.sliderLabel")}
            </label>
            <input
              id={`${groupId}-slider`}
              type="range"
              className={styles.slider}
              data-testid="replay-slider"
              min={0}
              max={Math.max(stepTotal - 1, 0)}
              step={1}
              value={state.stepIndex}
              aria-valuetext={t("wq.replay.sliderValue", {
                timestamp: step.timestamp,
                clock: clockText,
              })}
              disabled={stepTotal <= 1}
              onChange={(event) => handlers.onSeek(Number(event.target.value))}
            />
          </div>

          <div
            className={styles.buttonRow}
            role="group"
            aria-label={t("wq.replay.controlsAria")}
          >
            <button
              type="button"
              className={styles.button}
              data-testid="replay-start"
              onClick={handlers.onStart}
              disabled={atStart}
            >
              {t("wq.replay.start")}
            </button>
            <button
              type="button"
              className={styles.button}
              data-testid="replay-prev"
              onClick={handlers.onPrevious}
              disabled={atStart}
            >
              {t("wq.replay.prev")}
            </button>
            <button
              type="button"
              className={styles.buttonPrimary}
              data-testid="replay-play"
              onClick={handlers.onPlay}
              disabled={state.playing || atEnd}
              aria-pressed={state.playing}
            >
              {t("wq.replay.play")}
            </button>
            <button
              type="button"
              className={styles.button}
              data-testid="replay-pause"
              onClick={handlers.onPause}
              disabled={!state.playing}
            >
              {t("wq.replay.pause")}
            </button>
            <button
              type="button"
              className={styles.button}
              data-testid="replay-next"
              onClick={handlers.onNext}
              disabled={atEnd}
            >
              {t("wq.replay.next")}
            </button>
            <button
              type="button"
              className={styles.button}
              data-testid="replay-end"
              onClick={handlers.onEnd}
              disabled={atEnd}
            >
              {t("wq.replay.end")}
            </button>
          </div>

          <p
            className={styles.status}
            data-testid="replay-status-note"
            role="status"
            aria-live="polite"
          >
            {state.playing ? t("wq.replay.playingNote") : t("wq.replay.pausedNote")}
          </p>
          <p className={styles.note} data-testid="replay-cadence-note">
            {t("wq.replay.cadenceNote")}
          </p>
          <p className={styles.note} data-testid="replay-duplicate-note">
            {t("wq.replay.duplicateNote")}
          </p>
        </>
      )}
    </section>
  );
}

export default ReplayControls;

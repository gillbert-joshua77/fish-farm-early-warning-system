"""Demo JSON stream runner.

A single background thread emits demo JSON events at a configurable interval,
passes them through the normalized ingestion service, and stops gracefully on
shutdown. It emits simulated demo data only. It never claims a physical sensor
connection.
"""

from __future__ import annotations

import logging
import threading

from sqlalchemy import select

from app.live.config import get_live_runtime_config
from app.live.contracts import utc_now_iso
from app.live.db import dispose_live_engine, get_live_session_factory, init_live_db
from app.live.generator import demo_event_json
from app.live.models import LivePondReading
from app.live.service import ingest_and_record
from app.live.status import get_stream_status

logger = logging.getLogger(__name__)

# Bounded recovery for unexpected ingestion errors. The backoff starts small,
# doubles up to the cap, and resets after a successful cycle.
RETRY_INITIAL_BACKOFF_SECONDS = 1.0
RETRY_MAX_BACKOFF_SECONDS = 10.0


def _last_sequence(pond_id: str) -> int:
    """Return the highest demo sequence already stored for one pond."""
    factory = get_live_session_factory()
    with factory() as session:
        last_event_id = session.scalar(
            select(LivePondReading.event_id)
            .where(LivePondReading.pond_id == pond_id)
            .order_by(LivePondReading.event_id.desc())
            .limit(1)
        )
    if not last_event_id:
        return 0
    suffix = last_event_id.rsplit("-", 1)[-1]
    try:
        return int(suffix)
    except ValueError:
        return 0


class DemoStreamRunner:
    """Owns the demo stream thread lifecycle."""

    def __init__(
        self,
        *,
        pond_id: str,
        interval_seconds: float,
        source: str,
        source_mode: str,
        source_label: str,
        retry_initial_backoff_seconds: float = RETRY_INITIAL_BACKOFF_SECONDS,
        retry_max_backoff_seconds: float = RETRY_MAX_BACKOFF_SECONDS,
    ) -> None:
        self.pond_id = pond_id
        self.interval_seconds = interval_seconds
        self.source = source
        self.source_mode = source_mode
        self.source_label = source_label
        self._retry_initial_backoff = max(0.01, retry_initial_backoff_seconds)
        self._retry_max_backoff = max(
            self._retry_initial_backoff, retry_max_backoff_seconds
        )
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._sequence = 0

    @property
    def running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def start(self) -> bool:
        """Initialize the live schema, then start emitting. Idempotent."""
        if self.running:
            return True
        status = get_stream_status()
        status.configure(
            pond_id=self.pond_id,
            source=self.source,
            source_mode=self.source_mode,
            source_label=self.source_label,
            interval_seconds=self.interval_seconds,
        )
        status.set_state("starting")
        try:
            init_live_db()
            self._sequence = _last_sequence(self.pond_id)
        except Exception as exc:  # noqa: BLE001 - report, do not crash startup
            logger.warning("Live demo stream could not start: %s", exc)
            status.mark_error(str(exc), utc_now_iso())
            return False

        self._stop.clear()
        status.mark_started(utc_now_iso())
        self._thread = threading.Thread(
            target=self._run, name="finora-demo-stream", daemon=True
        )
        self._thread.start()
        logger.info(
            "Live demo stream started for pond %s every %.1f s (SIMULATED).",
            self.pond_id,
            self.interval_seconds,
        )
        return True

    def stop(self, timeout: float = 5.0) -> None:
        """Signal the stream to stop and wait briefly for the thread to end."""
        self._stop.set()
        thread = self._thread
        self._thread = None
        if thread is not None:
            thread.join(timeout=timeout)
            get_stream_status().mark_stopped(utc_now_iso())
            logger.info("Live demo stream stopped.")
        dispose_live_engine()

    def _run(self) -> None:
        backoff = self._retry_initial_backoff
        while not self._stop.is_set():
            try:
                self._sequence += 1
                payload = demo_event_json(self._sequence, pond_id=self.pond_id)
                outcome = ingest_and_record(payload)
                if outcome.outcome == "rejected":
                    logger.warning("Demo event rejected: %s", outcome.reason)
            except Exception as exc:  # noqa: BLE001 - keep status truthful
                logger.warning("Demo stream ingestion error: %s", exc)
                delay = backoff
                backoff = min(backoff * 2.0, self._retry_max_backoff)
                status = get_stream_status()
                status.mark_error(str(exc), utc_now_iso())
                status.mark_retry(delay)
                # Wait with the stop event so shutdown stops retries promptly.
                if self._stop.wait(delay):
                    break
                continue
            # A non-exception cycle clears the current error and resets backoff.
            get_stream_status().mark_success(utc_now_iso())
            backoff = self._retry_initial_backoff
            if self._stop.wait(self.interval_seconds):
                break


_runner: DemoStreamRunner | None = None


def get_demo_stream_runner() -> DemoStreamRunner | None:
    return _runner


def start_configured_demo_stream() -> DemoStreamRunner | None:
    """Create and start the configured demo stream.

    Returns None when FINORA_LIVE_DATABASE_URL is unset. A configuration or
    start failure is reported in the stream status and never crashes startup.
    """
    global _runner
    cfg = get_live_runtime_config()
    status = get_stream_status()
    if not cfg.database_url:
        logger.info(
            "Live demo stream not configured. Set FINORA_LIVE_DATABASE_URL to enable it."
        )
        return None

    if _runner is not None:
        return _runner

    _runner = DemoStreamRunner(
        pond_id=cfg.pond_id,
        interval_seconds=cfg.interval_seconds,
        source=cfg.source,
        source_mode=cfg.source_mode,
        source_label=cfg.source_label,
    )

    if not cfg.enabled:
        # Create the isolated live schema so the API can report an empty,
        # explicitly stopped stream. No events are generated.
        status.configure(
            pond_id=cfg.pond_id,
            source=cfg.source,
            source_mode=cfg.source_mode,
            source_label=cfg.source_label,
            interval_seconds=cfg.interval_seconds,
        )
        try:
            init_live_db()
            status.set_state("stopped")
            logger.info("Live demo stream is configured but disabled.")
        except Exception as exc:  # noqa: BLE001 - report, do not crash startup
            logger.warning("Live demo database could not be initialized: %s", exc)
            status.mark_error(str(exc), utc_now_iso())
        return _runner

    _runner.start()
    return _runner


def stop_demo_stream() -> None:
    global _runner
    runner = _runner
    _runner = None
    if runner is not None:
        runner.stop()

"""In-process status for the demo stream.

This is demo-stream status only. It is not a physical sensor health check and
must never be presented as one.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from typing import Literal

StreamState = Literal["not_configured", "starting", "running", "stopped", "error"]


@dataclass
class StreamStatusSnapshot:
    state: StreamState
    pond_id: str
    source: str
    source_mode: str
    source_label: str
    interval_seconds: float
    started_at: str | None
    stopped_at: str | None
    last_error: str | None
    last_error_at: str | None
    last_success_at: str | None
    error_count: int
    consecutive_failures: int
    retry_count: int
    retry_scheduled: bool
    retry_backoff_seconds: float
    accepted_count: int
    duplicate_count: int
    rejected_count: int


class StreamStatus:
    """Thread-safe mutable status of the running demo stream."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.state: StreamState = "not_configured"
        self.pond_id = ""
        self.source = ""
        self.source_mode = ""
        self.source_label = ""
        self.interval_seconds = 0.0
        self.started_at: str | None = None
        self.stopped_at: str | None = None
        self.last_error: str | None = None
        self.last_error_at: str | None = None
        self.last_success_at: str | None = None
        self.error_count = 0
        self.consecutive_failures = 0
        self.retry_count = 0
        self.retry_scheduled = False
        self.retry_backoff_seconds = 0.0
        self.accepted_count = 0
        self.duplicate_count = 0
        self.rejected_count = 0

    def configure(
        self,
        *,
        pond_id: str,
        source: str,
        source_mode: str,
        source_label: str,
        interval_seconds: float,
    ) -> None:
        with self._lock:
            self.pond_id = pond_id
            self.source = source
            self.source_mode = source_mode
            self.source_label = source_label
            self.interval_seconds = interval_seconds

    def set_state(self, state: StreamState) -> None:
        with self._lock:
            self.state = state

    def mark_started(self, started_at: str) -> None:
        with self._lock:
            self.state = "running"
            self.started_at = started_at
            self.stopped_at = None
            self.last_error = None
            self.last_error_at = None
            self.consecutive_failures = 0
            self.retry_scheduled = False
            self.retry_backoff_seconds = 0.0

    def mark_success(self, at: str) -> None:
        """Record a successful cycle and clear the current error.

        Error counters and retry counters are kept as history.
        """
        with self._lock:
            self.state = "running"
            self.last_error = None
            self.last_error_at = None
            self.last_success_at = at
            self.consecutive_failures = 0
            self.retry_scheduled = False
            self.retry_backoff_seconds = 0.0

    def mark_stopped(self, stopped_at: str) -> None:
        with self._lock:
            if self.state != "error":
                self.state = "stopped"
            self.stopped_at = stopped_at

    def mark_error(self, message: str, at: str) -> None:
        with self._lock:
            self.state = "error"
            self.last_error = message
            self.last_error_at = at
            self.error_count += 1
            self.consecutive_failures += 1
            self.retry_scheduled = False
            self.retry_backoff_seconds = 0.0

    def mark_retry(self, delay_seconds: float) -> None:
        """Record that the worker will retry after the given backoff."""
        with self._lock:
            self.retry_scheduled = True
            self.retry_backoff_seconds = delay_seconds
            self.retry_count += 1

    def record(self, outcome: str) -> None:
        with self._lock:
            if outcome == "accepted":
                self.accepted_count += 1
            elif outcome == "duplicate":
                self.duplicate_count += 1
            else:
                self.rejected_count += 1

    def snapshot(self) -> StreamStatusSnapshot:
        with self._lock:
            return StreamStatusSnapshot(
                state=self.state,
                pond_id=self.pond_id,
                source=self.source,
                source_mode=self.source_mode,
                source_label=self.source_label,
                interval_seconds=self.interval_seconds,
                started_at=self.started_at,
                stopped_at=self.stopped_at,
                last_error=self.last_error,
                last_error_at=self.last_error_at,
                last_success_at=self.last_success_at,
                error_count=self.error_count,
                consecutive_failures=self.consecutive_failures,
                retry_count=self.retry_count,
                retry_scheduled=self.retry_scheduled,
                retry_backoff_seconds=self.retry_backoff_seconds,
                accepted_count=self.accepted_count,
                duplicate_count=self.duplicate_count,
                rejected_count=self.rejected_count,
            )

    def reset(self) -> None:
        with self._lock:
            self.state = "not_configured"
            self.pond_id = ""
            self.source = ""
            self.source_mode = ""
            self.source_label = ""
            self.interval_seconds = 0.0
            self.started_at = None
            self.stopped_at = None
            self.last_error = None
            self.last_error_at = None
            self.last_success_at = None
            self.error_count = 0
            self.consecutive_failures = 0
            self.retry_count = 0
            self.retry_scheduled = False
            self.retry_backoff_seconds = 0.0
            self.accepted_count = 0
            self.duplicate_count = 0
            self.rejected_count = 0


_status = StreamStatus()


def get_stream_status() -> StreamStatus:
    return _status

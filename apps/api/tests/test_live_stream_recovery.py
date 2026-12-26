"""Focused tests for A7-MVP-02 simulated stream retry and recovery."""

from __future__ import annotations

import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import app.live.stream as stream_module
from app.live.config import LIVE_DB_ENV
from app.live.db import dispose_live_engine, init_live_db
from app.live.service import ingest_event_dict
from app.live.status import get_stream_status
from app.live.store import count_readings
from app.live.stream import DemoStreamRunner
from app.main import app

POND = "demo_active_pond_01"


def make_event(event_id: str = "recovery-evt-1") -> dict:
    return {
        "event_id": event_id,
        "pond_id": POND,
        "source": "finora_demo_json_stream",
        "mode": "simulated_demo_stream",
        "source_label": "SIMULATED DEMO SENSOR STREAM",
        "is_simulated": True,
        "observed_at": "2026-12-23T10:00:00Z",
        "readings": {
            "dissolved_oxygen_mg_l": {"value": 6.25, "unit": "mg/L", "status": "ok"},
            "ph": {"value": 7.42, "unit": "pH", "status": "ok"},
            "temperature_c": {"value": 27.6, "unit": "°C", "status": "ok"},
        },
    }


def make_runner(
    *,
    interval_seconds: float = 0.05,
    retry_initial_backoff_seconds: float = 0.05,
    retry_max_backoff_seconds: float = 0.2,
) -> DemoStreamRunner:
    return DemoStreamRunner(
        pond_id=POND,
        interval_seconds=interval_seconds,
        source="finora_demo_json_stream",
        source_mode="simulated_demo_stream",
        source_label="SIMULATED DEMO SENSOR STREAM",
        retry_initial_backoff_seconds=retry_initial_backoff_seconds,
        retry_max_backoff_seconds=retry_max_backoff_seconds,
    )


@pytest.fixture()
def live_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    path = tmp_path / "live_recovery_test.db"
    monkeypatch.setenv(LIVE_DB_ENV, f"sqlite:///{path.as_posix()}")
    monkeypatch.delenv("FINORA_LIVE_STREAM_ENABLED", raising=False)
    monkeypatch.delenv("FINORA_LIVE_STALE_AFTER_SECONDS", raising=False)
    dispose_live_engine()
    get_stream_status().reset()
    init_live_db()
    yield path
    dispose_live_engine()
    get_stream_status().reset()


def test_transient_failure_recovers_and_clears_current_error(
    live_db: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_ingest = stream_module.ingest_and_record
    calls = {"count": 0}

    def flaky_ingest(raw: str | bytes):  # noqa: ANN202
        calls["count"] += 1
        if calls["count"] == 1:
            raise RuntimeError("simulated transient ingestion failure")
        return real_ingest(raw)

    monkeypatch.setattr(stream_module, "ingest_and_record", flaky_ingest)
    runner = make_runner()
    assert runner.start() is True
    try:
        snapshot = get_stream_status().snapshot()
        deadline = time.monotonic() + 5.0
        while time.monotonic() < deadline:
            snapshot = get_stream_status().snapshot()
            if (
                count_readings(POND) >= 1
                and snapshot.state == "running"
                and snapshot.last_error is None
                and snapshot.last_success_at is not None
            ):
                break
            time.sleep(0.02)

        assert count_readings(POND) >= 1
        assert snapshot.state == "running"
        assert snapshot.last_error is None
        assert snapshot.last_error_at is None
        assert snapshot.last_success_at is not None
        assert snapshot.error_count == 1
        assert snapshot.consecutive_failures == 0
        assert snapshot.retry_count == 1
        assert snapshot.retry_scheduled is False
        assert snapshot.retry_backoff_seconds == 0.0
        assert snapshot.accepted_count >= 1
    finally:
        runner.stop()


def test_repeated_failures_stay_visible_and_are_bounded_by_backoff(
    live_db: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    attempts: list[float] = []

    def always_fail(raw: str | bytes):  # noqa: ANN202
        attempts.append(time.monotonic())
        raise RuntimeError("simulated persistent ingestion failure")

    monkeypatch.setattr(stream_module, "ingest_and_record", always_fail)
    runner = make_runner(
        interval_seconds=0.01,
        retry_initial_backoff_seconds=0.05,
        retry_max_backoff_seconds=0.15,
    )
    assert runner.start() is True
    try:
        time.sleep(0.5)
        snapshot = get_stream_status().snapshot()
        deadline = time.monotonic() + 0.5
        while not snapshot.retry_scheduled and time.monotonic() < deadline:
            time.sleep(0.01)
            snapshot = get_stream_status().snapshot()
    finally:
        runner.stop()

    assert snapshot.state == "error"
    assert snapshot.last_error == "simulated persistent ingestion failure"
    assert snapshot.last_error_at is not None
    assert snapshot.last_success_at is None
    assert snapshot.error_count == len(attempts)
    assert 2 <= snapshot.error_count <= 8
    assert snapshot.consecutive_failures == snapshot.error_count
    assert snapshot.retry_count == snapshot.error_count
    assert snapshot.retry_scheduled is True
    assert 0.05 <= snapshot.retry_backoff_seconds <= 0.15
    assert count_readings(POND) == 0

    gaps = [
        later - earlier for earlier, later in zip(attempts, attempts[1:], strict=False)
    ]
    assert gaps[0] >= 0.04
    if len(gaps) >= 2:
        assert gaps[1] >= 0.08


def test_shutdown_stops_retry_wait_promptly(
    live_db: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    attempts: list[float] = []

    def always_fail(raw: str | bytes):  # noqa: ANN202
        attempts.append(time.monotonic())
        raise RuntimeError("simulated persistent ingestion failure")

    monkeypatch.setattr(stream_module, "ingest_and_record", always_fail)
    runner = make_runner(
        interval_seconds=0.01,
        retry_initial_backoff_seconds=30.0,
        retry_max_backoff_seconds=60.0,
    )
    assert runner.start() is True
    try:
        snapshot = get_stream_status().snapshot()
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            snapshot = get_stream_status().snapshot()
            if snapshot.error_count >= 1 and snapshot.retry_scheduled:
                break
            time.sleep(0.01)
        assert snapshot.error_count == 1
        assert snapshot.retry_scheduled is True

        started = time.monotonic()
        runner.stop(timeout=2.0)
        elapsed = time.monotonic() - started

        assert elapsed < 1.0
        assert runner.running is False
        time.sleep(0.1)
        assert len(attempts) == 1
        after = get_stream_status().snapshot()
        assert after.stopped_at is not None
        assert after.last_error == "simulated persistent ingestion failure"
        assert after.error_count == 1
    finally:
        runner.stop()


def test_api_keeps_stale_reading_and_exposes_recovery_fields(
    live_db: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FINORA_LIVE_STALE_AFTER_SECONDS", "1")

    def always_fail(raw: str | bytes):  # noqa: ANN202
        raise RuntimeError("simulated ingestion outage")

    monkeypatch.setattr(stream_module, "ingest_and_record", always_fail)

    with TestClient(app) as client:
        assert ingest_event_dict(make_event()).outcome == "accepted"
        fresh = client.get("/api/v1/live/stream-status").json()
        original_ingested_at = fresh["last_ingested_at"]
        assert original_ingested_at is not None

        runner = make_runner(
            interval_seconds=0.01,
            retry_initial_backoff_seconds=0.05,
            retry_max_backoff_seconds=0.1,
        )
        assert runner.start() is True
        try:
            time.sleep(1.3)
            response = client.get("/api/v1/live/stream-status")
        finally:
            runner.stop()

    assert response.status_code == 200
    payload = response.json()
    assert payload["state"] == "error"
    assert payload["last_error"] == "simulated ingestion outage"
    assert payload["last_error_at"] is not None
    assert payload["error_count"] >= 1
    assert payload["consecutive_failures"] >= 1
    assert payload["retry_count"] >= 1
    assert payload["last_success_at"] is None
    assert payload["last_ingested_at"] == original_ingested_at
    assert payload["data_freshness"] == "stale"
    assert payload["is_simulated"] is True

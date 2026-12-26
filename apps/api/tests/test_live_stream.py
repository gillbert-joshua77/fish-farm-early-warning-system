"""Backend tests for the Task 5 simulated demo live-data slice.

Every test uses a temporary live SQLite database outside the repository. The
protected A1 database and the historical FWI archive are never opened.
"""

from __future__ import annotations

import copy
from collections.abc import Iterator
from pathlib import Path

import pytest

from app.live.adapter import DemoEventFormatError, parse_demo_event
from app.live.config import (
    DEFAULT_LIVE_POND_ID,
    LIVE_DB_ENV,
    default_live_db_path,
)
from app.live.db import (
    dispose_live_engine,
    get_live_db_status,
    init_live_db,
)
from app.live.generator import demo_event
from app.live.service import ingest_event_dict, ingest_raw_event
from app.live.status import get_stream_status
from app.live.store import count_readings, distinct_pond_ids, recent_readings
from app.live.stream import DemoStreamRunner

POND = "finora_demo_active_pond_01"
OTHER_POND = "finora_demo_active_pond_02"
FWI_STYLE_POND = "ara2_0677080b"


def make_event(event_id: str = "evt-0001", pond_id: str = POND) -> dict:
    return {
        "event_id": event_id,
        "pond_id": pond_id,
        "source": "finora_demo_json_stream",
        "mode": "simulated_demo_stream",
        "source_label": "SIMULATED DEMO SENSOR STREAM",
        "is_simulated": True,
        "observed_at": "2026-12-23T10:00:00Z",
        "units": {
            "dissolved_oxygen_mg_l": "mg/L",
            "ph": "pH",
            "temperature_c": "°C",
        },
        "readings": {
            "dissolved_oxygen_mg_l": {"value": 6.25, "unit": "mg/L", "status": "ok"},
            "ph": {"value": 7.42, "unit": "pH", "status": "ok"},
            "temperature_c": {"value": 27.6, "unit": "°C", "status": "ok"},
        },
    }


@pytest.fixture()
def live_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    path = tmp_path / "live_demo_test.db"
    monkeypatch.setenv(LIVE_DB_ENV, f"sqlite:///{path.as_posix()}")
    monkeypatch.delenv("FINORA_LIVE_STREAM_ENABLED", raising=False)
    dispose_live_engine()
    get_stream_status().reset()
    init_live_db()
    yield path
    dispose_live_engine()
    get_stream_status().reset()


def test_valid_demo_event_is_ingested_with_provenance(live_db: Path) -> None:
    outcome = ingest_event_dict(make_event())
    assert outcome.outcome == "accepted"
    assert outcome.event_id == "evt-0001"

    rows = recent_readings(POND)
    assert len(rows) == 1
    row = rows[0]
    assert row.pond_id == POND
    assert row.source == "finora_demo_json_stream"
    assert row.source_mode == "simulated_demo_stream"
    assert row.source_label == "SIMULATED DEMO SENSOR STREAM"
    assert row.is_simulated is True
    assert row.dissolved_oxygen_mg_l == 6.25
    assert row.ph == 7.42
    assert row.temperature_c == 27.6
    assert row.do_unit == "mg/L"
    assert row.ph_unit == "pH"
    assert row.temperature_unit == "°C"
    assert (row.do_quality, row.ph_quality, row.temperature_quality) == ("ok", "ok", "ok")
    assert row.observed_at == "2026-12-23T10:00:00Z"
    assert row.ingested_at.endswith("Z")


def test_duplicate_event_is_not_stored_twice(live_db: Path) -> None:
    assert ingest_event_dict(make_event()).outcome == "accepted"
    second = ingest_event_dict(make_event())
    assert second.outcome == "duplicate"
    assert second.event_id == "evt-0001"
    assert count_readings(POND) == 1


def test_invalid_json_and_missing_fields_are_rejected(live_db: Path) -> None:
    broken = ingest_raw_event("{not json")
    assert broken.outcome == "rejected"
    assert broken.reason is not None and "invalid JSON" in broken.reason

    event = make_event()
    del event["observed_at"]
    missing = ingest_event_dict(event)
    assert missing.outcome == "rejected"
    assert missing.reason is not None and "observed_at" in missing.reason

    non_object = ingest_raw_event("[]")
    assert non_object.outcome == "rejected"
    assert count_readings(POND) == 0


def test_invalid_values_are_not_converted_to_valid_readings(live_db: Path) -> None:
    event = make_event()
    event["readings"]["dissolved_oxygen_mg_l"]["value"] = "six"
    event["readings"]["ph"]["value"] = float("nan")

    outcome = ingest_event_dict(event)
    assert outcome.outcome == "accepted"

    row = recent_readings(POND)[0]
    assert row.dissolved_oxygen_mg_l is None
    assert row.do_quality == "invalid"
    assert row.do_reason is not None
    assert row.ph is None
    assert row.ph_quality == "invalid"


def test_missing_and_unreliable_readings_keep_their_state(live_db: Path) -> None:
    event = make_event()
    event["readings"]["dissolved_oxygen_mg_l"] = {
        "value": None,
        "unit": "mg/L",
        "status": "missing",
    }
    event["readings"]["ph"] = {"value": 7.1, "unit": "pH", "status": "unreliable"}

    assert ingest_event_dict(event).outcome == "accepted"
    row = recent_readings(POND)[0]
    assert row.dissolved_oxygen_mg_l is None
    assert row.do_quality == "missing"
    assert row.ph == 7.1
    assert row.ph_quality == "unreliable"
    assert row.temperature_quality == "ok"


def test_zero_value_is_preserved_as_a_measurement(live_db: Path) -> None:
    event = make_event()
    event["readings"]["ph"]["value"] = 0.0
    assert ingest_event_dict(event).outcome == "accepted"
    row = recent_readings(POND)[0]
    assert row.ph == 0.0
    assert row.ph_quality == "ok"


def test_unit_validation_rejects_mismatched_units(live_db: Path) -> None:
    event = make_event()
    event["readings"]["temperature_c"]["unit"] = "°F"
    assert ingest_event_dict(event).outcome == "accepted"
    row = recent_readings(POND)[0]
    assert row.temperature_c is None
    assert row.temperature_quality == "invalid"
    assert row.temperature_reason is not None
    assert "Unit mismatch" in row.temperature_reason


def test_pond_isolation_between_demo_ponds(live_db: Path) -> None:
    assert ingest_event_dict(make_event("evt-a", POND)).outcome == "accepted"
    assert ingest_event_dict(make_event("evt-b", OTHER_POND)).outcome == "accepted"

    assert [row.event_id for row in recent_readings(POND)] == ["evt-a"]
    assert [row.event_id for row in recent_readings(OTHER_POND)] == ["evt-b"]
    assert sorted(distinct_pond_ids()) == sorted([POND, OTHER_POND])


def test_records_persist_across_engine_restart(live_db: Path) -> None:
    assert ingest_event_dict(make_event()).outcome == "accepted"
    assert count_readings(POND) == 1

    dispose_live_engine()
    assert count_readings(POND) == 1
    assert recent_readings(POND)[0].event_id == "evt-0001"


def test_demo_generator_is_repeatable_and_labelled_simulated() -> None:
    first = demo_event(5, pond_id=POND)
    second = demo_event(5, pond_id=POND)
    assert first["readings"] == second["readings"]
    assert first["is_simulated"] is True
    assert first["mode"] == "simulated_demo_stream"
    assert first["source_label"] == "SIMULATED DEMO SENSOR STREAM"


def test_demo_event_cannot_be_relabelled_as_physical(live_db: Path) -> None:
    event = copy.deepcopy(make_event())
    event["is_simulated"] = False
    outcome = ingest_event_dict(event)
    assert outcome.outcome == "rejected"
    assert count_readings(POND) == 0


def test_stream_runner_emits_and_stops_gracefully(live_db: Path) -> None:
    runner = DemoStreamRunner(
        pond_id=POND,
        interval_seconds=1.0,
        source="finora_demo_json_stream",
        source_mode="simulated_demo_stream",
        source_label="SIMULATED DEMO SENSOR STREAM",
    )
    assert runner.start() is True
    try:
        import time

        deadline = time.monotonic() + 5.0
        while count_readings(POND) < 2 and time.monotonic() < deadline:
            time.sleep(0.1)
        assert count_readings(POND) >= 2
        assert get_stream_status().snapshot().state == "running"
    finally:
        runner.stop(timeout=5.0)

    assert runner.running is False
    assert get_stream_status().snapshot().state == "stopped"
    stored = count_readings(POND)
    assert stored >= 2


def test_live_database_is_outside_the_repository_and_not_protected() -> None:
    from app.db import PROTECTED_A1_DB_PATH

    repository_root = Path(__file__).resolve().parents[3]
    target = default_live_db_path()
    assert "FINORA" in str(target)
    assert target != PROTECTED_A1_DB_PATH
    assert repository_root not in target.parents


def test_live_db_status_reports_unconfigured_without_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(LIVE_DB_ENV, raising=False)
    dispose_live_engine()
    status = get_live_db_status()
    assert status.configured is False
    assert status.database_path is None


def test_adapter_rejects_non_json_bytes() -> None:
    with pytest.raises(DemoEventFormatError):
        parse_demo_event(b"\xff\xfe\x00")


def test_default_pond_identity_is_not_an_fwi_reference_pond() -> None:
    assert DEFAULT_LIVE_POND_ID == "demo_active_pond_01"
    assert not DEFAULT_LIVE_POND_ID.startswith("ara2_")

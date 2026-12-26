"""Inject simulated quality-fault events into the live demo database.

This is a demo helper for showing how the live pipeline handles bad input. It is
not a sensor driver and it does not use the network: it writes through the same
adapter -> validation -> storage path as the demo JSON stream.

Every event written here is labelled simulated. No biological threshold is
applied; the fault states are structural (missing, unreliable, invalid unit).

Run it from ``apps/api`` with the live database configured:

    set FINORA_LIVE_DATABASE_URL=sqlite:///C:/Users/User/AppData/Local/FINORA/live_demo.db
    ..\\..\\.venv\\Scripts\\python.exe scripts\\demo_live_quality_faults.py

Start the backend with ``FINORA_LIVE_STREAM_ENABLED=0`` so the running demo
stream does not write a healthy reading over the fault reading immediately.
"""

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime
from pathlib import Path

# Allow a plain ``python scripts/<name>.py`` run from apps/api.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.live.config import live_demo_pond_id  # noqa: E402
from app.live.db import dispose_live_engine, init_live_db  # noqa: E402
from app.live.generator import DEMO_SOURCE  # noqa: E402
from app.live.service import ingest_raw_event  # noqa: E402
from app.live.validation import DEMO_SOURCE_LABEL, DEMO_SOURCE_MODE  # noqa: E402

FAULT_EVENT_NOTE = "SIMULATED DEMO EVENT - not a physical sensor measurement."


def _stamp() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def quality_fault_event(pond_id: str, event_id: str) -> dict[str, object]:
    """Return one simulated event with three different quality faults."""
    return {
        "event_id": event_id,
        "pond_id": pond_id,
        "source": DEMO_SOURCE,
        "mode": DEMO_SOURCE_MODE,
        "source_label": DEMO_SOURCE_LABEL,
        "is_simulated": True,
        "observed_at": _stamp(),
        "readings": {
            # Source flagged the value as unreliable: kept, but not presented.
            "dissolved_oxygen_mg_l": {
                "value": 4.1,
                "unit": "mg/L",
                "status": "unreliable",
            },
            # Source declared a missing reading.
            "ph": {"value": None, "unit": "pH", "status": "missing"},
            # Unit mismatch: the value is refused, never converted.
            "temperature_c": {"value": 81.5, "unit": "°F", "status": "ok"},
        },
    }


def mislabelled_event(pond_id: str, event_id: str) -> dict[str, object]:
    """Return an event that pretends to be a physical measurement."""
    event = quality_fault_event(pond_id, event_id)
    event["is_simulated"] = False
    return event


def main() -> int:
    pond_id = live_demo_pond_id()
    path = init_live_db()
    base = f"demo-fault-{pond_id}-{datetime.now(UTC).strftime('%Y%m%dT%H%M%S')}"

    print(f"Live demo database: {path}")
    print(f"Pond: {pond_id}")
    print(FAULT_EVENT_NOTE)

    fault = ingest_raw_event(json.dumps(quality_fault_event(pond_id, f"{base}-quality")))
    print(f"- quality fault event: {fault.outcome} ({fault.reason or 'stored'})")

    mislabelled = ingest_raw_event(
        json.dumps(mislabelled_event(pond_id, f"{base}-mislabelled"))
    )
    print(f"- mislabelled physical event: {mislabelled.outcome} ({mislabelled.reason})")

    dispose_live_engine()
    print("Done. Read the result at /api/v1/live/readings on the running backend.")
    return 0 if fault.outcome == "accepted" else 1


if __name__ == "__main__":
    raise SystemExit(main())

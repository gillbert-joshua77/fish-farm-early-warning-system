"""Repeatable demo JSON event generator.

Produces a smooth, predictable waveform for DO, pH and water temperature from
a sequence number. The same sequence always produces the same values, so demo
playback can be repeated and verified. Every event is labelled simulated.
"""

from __future__ import annotations

import json
import math
from datetime import UTC, datetime, timedelta

from app.live.adapter import READING_PARAMETERS
from app.live.validation import (
    DEMO_SOURCE_LABEL,
    DEMO_SOURCE_MODE,
    UNIT_BY_PARAMETER,
)

DEMO_SOURCE = "finora_demo_json_stream"
CYCLE_LENGTH = 120

# Waveform shape only. These are demo display values, not pond thresholds.
_CENTRE = {
    "dissolved_oxygen_mg_l": 6.0,
    "ph": 7.4,
    "temperature_c": 27.5,
}
_AMPLITUDE = {
    "dissolved_oxygen_mg_l": 0.6,
    "ph": 0.12,
    "temperature_c": 0.8,
}
_PERIOD = {
    "dissolved_oxygen_mg_l": 24,
    "ph": 36,
    "temperature_c": 48,
}
_PHASE = {
    "dissolved_oxygen_mg_l": 0.0,
    "ph": math.pi / 3.0,
    "temperature_c": math.pi / 6.0,
}


def demo_value(parameter: str, sequence: int) -> float:
    """Return the deterministic demo value for one parameter and sequence."""
    angle = (2.0 * math.pi * (sequence % CYCLE_LENGTH) / _PERIOD[parameter]) + _PHASE[
        parameter
    ]
    return round(_CENTRE[parameter] + _AMPLITUDE[parameter] * math.sin(angle), 2)


def demo_event(
    sequence: int,
    *,
    pond_id: str,
    observed_at: datetime | None = None,
) -> dict[str, object]:
    """Build one demo event as a plain JSON-serializable dict."""
    moment = (observed_at or datetime.now(UTC)).astimezone(UTC)
    stamp = moment.replace(microsecond=0).isoformat().replace("+00:00", "Z")
    event_id = f"demo-{pond_id}-{sequence:06d}"

    return {
        "event_id": event_id,
        "pond_id": pond_id,
        "source": DEMO_SOURCE,
        "mode": DEMO_SOURCE_MODE,
        "source_label": DEMO_SOURCE_LABEL,
        "is_simulated": True,
        "observed_at": stamp,
        "units": {param: UNIT_BY_PARAMETER[param] for param in READING_PARAMETERS},
        "readings": {
            param: {
                "value": demo_value(param, sequence),
                "unit": UNIT_BY_PARAMETER[param],
                "status": "ok",
            }
            for param in READING_PARAMETERS
        },
    }


def demo_event_json(
    sequence: int,
    *,
    pond_id: str,
    observed_at: datetime | None = None,
) -> str:
    """Serialize one demo event to a single-line JSON string."""
    return json.dumps(demo_event(sequence, pond_id=pond_id, observed_at=observed_at))


def demo_event_with_interval(
    sequence: int,
    *,
    pond_id: str,
    interval_seconds: float,
    start: datetime | None = None,
) -> dict[str, object]:
    """Build a demo event whose timestamp advances with the sequence.

    This keeps playback predictable when the generator is replayed from
    sequence 0.
    """
    origin = start or datetime.now(UTC)
    return demo_event(
        sequence,
        pond_id=pond_id,
        observed_at=origin + timedelta(seconds=interval_seconds * sequence),
    )

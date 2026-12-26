"""Validation: raw demo event -> normalized reading contract.

Validation is separate from the source adapter (parsing), storage and
presentation. Invalid or missing readings are never converted into valid
values: they keep a named quality state and a human-readable reason.
No biological thresholds or range rules are applied here.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Literal

from app.live.adapter import RawDemoEvent, RawReading
from app.live.contracts import (
    NormalizedReading,
    parse_iso8601_utc,
    utc_now_iso,
)

UNIT_BY_PARAMETER = {
    "dissolved_oxygen_mg_l": "mg/L",
    "ph": "pH",
    "temperature_c": "°C",
}

DEMO_SOURCE_MODE = "simulated_demo_stream"
DEMO_SOURCE_LABEL = "SIMULATED DEMO SENSOR STREAM"

Quality = Literal["ok", "missing", "unreliable", "invalid"]


class DemoEventValidationError(ValueError):
    """Raised when an event cannot be normalized safely as a whole."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class ParameterValue:
    value: float | None
    quality: Quality
    reason: str | None
    unit: str


@dataclass(frozen=True)
class ValidatedReading:
    """Normalized reading plus explicit unit strings for provenance."""

    reading: NormalizedReading
    do_unit: str
    ph_unit: str
    temperature_unit: str


def _normalize_timestamp(value: str) -> str:
    try:
        parsed = parse_iso8601_utc(value)
    except (ValueError, TypeError) as exc:
        raise DemoEventValidationError("invalid source timestamp; expected ISO-8601") from exc
    return parsed.isoformat().replace("+00:00", "Z")


def _finite_number(value: Any) -> float | None:
    """Return a finite float or None. Booleans and numeric text are refused."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def _validate_parameter(raw: RawReading) -> ParameterValue:
    expected_unit = UNIT_BY_PARAMETER[raw.parameter]
    status = raw.status

    if raw.unit != expected_unit:
        return ParameterValue(
            value=None,
            quality="invalid",
            reason=(
                f"Unit mismatch: expected {expected_unit!r}, "
                f"received {raw.unit!r}. The reading is not reused."
            ),
            unit=expected_unit,
        )

    if status == "missing":
        if raw.value is not None:
            return ParameterValue(
                value=None,
                quality="invalid",
                reason="Source declared a missing reading but supplied a value.",
                unit=expected_unit,
            )
        return ParameterValue(
            value=None,
            quality="missing",
            reason="Source reported a missing reading.",
            unit=expected_unit,
        )

    if status == "unreliable":
        number = _finite_number(raw.value)
        return ParameterValue(
            value=number,
            quality="unreliable",
            reason="Source flagged the reading as unreliable.",
            unit=expected_unit,
        )

    if status != "ok":
        return ParameterValue(
            value=None,
            quality="invalid",
            reason=f"Unknown source quality status: {status!r}.",
            unit=expected_unit,
        )

    if raw.value is None:
        return ParameterValue(
            value=None,
            quality="missing",
            reason="No value supplied for this reading.",
            unit=expected_unit,
        )

    number = _finite_number(raw.value)
    if number is None:
        return ParameterValue(
            value=None,
            quality="invalid",
            reason=f"Value is not a finite number: {raw.value!r}.",
            unit=expected_unit,
        )

    return ParameterValue(value=number, quality="ok", reason=None, unit=expected_unit)


def validate_demo_event(raw: RawDemoEvent) -> ValidatedReading:
    """Validate one parsed demo event against the normalized reading contract."""
    if raw.mode != DEMO_SOURCE_MODE:
        raise DemoEventValidationError(
            f"unsupported mode {raw.mode!r}; the demo JSON stream requires "
            f"{DEMO_SOURCE_MODE!r}"
        )
    if raw.is_simulated is not True:
        raise DemoEventValidationError(
            "demo events must set is_simulated=true; simulated data cannot be "
            "relabelled as a physical measurement"
        )

    observed_at = _normalize_timestamp(raw.observed_at)

    values: dict[str, ParameterValue] = {}
    for raw_reading in raw.readings:
        values[raw_reading.parameter] = _validate_parameter(raw_reading)

    do = values["dissolved_oxygen_mg_l"]
    ph = values["ph"]
    temperature = values["temperature_c"]

    reading = NormalizedReading(
        event_id=raw.event_id,
        pond_id=raw.pond_id,
        source=raw.source,
        source_mode=DEMO_SOURCE_MODE,
        source_label=DEMO_SOURCE_LABEL,
        observed_at=observed_at,
        ingested_at=utc_now_iso(),
        dissolved_oxygen_mg_l=do.value,
        ph=ph.value,
        temperature_c=temperature.value,
        do_quality=do.quality,
        ph_quality=ph.quality,
        temperature_quality=temperature.quality,
        do_reason=do.reason,
        ph_reason=ph.reason,
        temperature_reason=temperature.reason,
    )

    return ValidatedReading(
        reading=reading,
        do_unit=do.unit,
        ph_unit=ph.unit,
        temperature_unit=temperature.unit,
    )

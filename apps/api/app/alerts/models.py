"""Alert states, data modes and result models for the A4.2 alert framework.

Pure data types only. No database, network, or filesystem access happens here.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

NORMAL = "NORMAL"
WARNING = "WARNING"
CRITICAL = "CRITICAL"
MISSING_DATA = "MISSING_DATA"
UNRELIABLE_DATA = "UNRELIABLE_DATA"
THRESHOLD_NOT_CONFIGURED = "THRESHOLD_NOT_CONFIGURED"

ALERT_STATES: tuple[str, ...] = (
    NORMAL,
    WARNING,
    CRITICAL,
    MISSING_DATA,
    UNRELIABLE_DATA,
    THRESHOLD_NOT_CONFIGURED,
)

# Display precedence for a combined pond view.
# Bad data must never be hidden behind a numeric risk level.
STATE_PRIORITY: dict[str, int] = {
    NORMAL: 0,
    THRESHOLD_NOT_CONFIGURED: 1,
    WARNING: 2,
    CRITICAL: 3,
    MISSING_DATA: 4,
    UNRELIABLE_DATA: 5,
}

# Data mode of the underlying source. Modes stay separate and labelled.
MODE_REAL_SENSOR = "real_sensor"
MODE_HISTORICAL_REPLAY = "historical_replay"
MODE_SCENARIO_SIMULATION = "scenario_simulation"
MODE_EXPERIMENTAL_FORECAST = "experimental_forecast"
MODE_UNKNOWN = "unknown"
DATA_MODES: tuple[str, ...] = (
    MODE_REAL_SENSOR,
    MODE_HISTORICAL_REPLAY,
    MODE_SCENARIO_SIMULATION,
    MODE_EXPERIMENTAL_FORECAST,
    MODE_UNKNOWN,
)

# Only these source modes are allowed for measured-alert evaluation.
MEASURED_DATA_MODES: tuple[str, ...] = (
    MODE_REAL_SENSOR,
    MODE_HISTORICAL_REPLAY,
)

# What kind of evidence supports an alert.
EVIDENCE_MEASURED = "measured"
EVIDENCE_FORECAST = "forecast"
EVIDENCE_SIMULATED = "simulated"
EVIDENCE_TYPES: tuple[str, ...] = (
    EVIDENCE_MEASURED,
    EVIDENCE_FORECAST,
    EVIDENCE_SIMULATED,
)

PARAMETERS: tuple[str, ...] = (
    "dissolved_oxygen_mg_l",
    "ph",
    "temperature_c",
)

PARAMETER_LABELS: dict[str, str] = {
    "dissolved_oxygen_mg_l": "Dissolved oxygen (DO)",
    "ph": "pH",
    "temperature_c": "Temperature",
}

PARAMETER_UNITS: dict[str, str] = {
    "dissolved_oxygen_mg_l": "mg/L",
    "ph": "pH units",
    "temperature_c": "°C",
}


@dataclass(frozen=True)
class AlertResult:
    """One alert decision for one parameter.

    ``state`` is one of the six alert states. ``data_mode`` and ``evidence_type``
    keep measured, historical, forecast and simulated data separate.
    """

    parameter: str
    state: str
    data_mode: str
    evidence_type: str
    reason_code: str
    reason: str
    action_code: str
    action: str
    value: float | None = None
    qc_statuses: tuple[tuple[str, str, str | None], ...] = ()
    qc_caution: bool = False
    raw_flags: tuple[str, ...] = ()
    experimental: bool = False
    forecast_method: str | None = None
    horizon_hours: int | None = None
    threshold_source: str | None = None
    threshold_version: str | None = None
    limitations: tuple[str, ...] = ()
    notes: tuple[str, ...] = ()
    reference_info: tuple[dict[str, Any], ...] = field(default_factory=tuple)
    zero_value: bool = False

    @property
    def is_confirmed(self) -> bool:
        """True only for a measured, non-cautioned reading in a numeric state.

        Missing or unreliable data is never confirmed. Forecasts and
        simulations are never confirmed. A NO_FLAG_RECORDED reading with a QC
        caution is eligible for evaluation but is not QC-confirmed.
        """
        return (
            self.evidence_type == EVIDENCE_MEASURED
            and self.state in (NORMAL, WARNING, CRITICAL)
            and not self.qc_caution
        )

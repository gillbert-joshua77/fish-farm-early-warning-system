"""Configurable alert threshold loading and validation for A4.2.

No numeric alert threshold is built in. The default configuration is empty, so
every parameter starts in THRESHOLD_NOT_CONFIGURED until an approved set is
supplied. Every numeric bound must carry a source citation and an approval
reference.

FWI ARA reference ranges are exposed separately as reference-only information.
They are never loaded as alert thresholds automatically.
"""

from __future__ import annotations

import json
import math
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.alerts.models import PARAMETERS

BAND_KEYS: tuple[str, ...] = (
    "warning_low",
    "critical_low",
    "warning_high",
    "critical_high",
)

KNOWN_PARAMETER_KEYS = frozenset(PARAMETERS)
ALLOWED_PARAMETER_ENTRY_KEYS = frozenset({"source", "approval_reference", "bands"})
ALLOWED_TOP_LEVEL_KEYS = frozenset({"version", "parameters"})


class ThresholdConfigError(ValueError):
    """Raised when threshold configuration data is invalid or unapproved."""


def _require_text(value: object, label: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ThresholdConfigError(f"{label} must be a non-empty string")
    return value.strip()


def _parse_bound(value: object, label: str) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ThresholdConfigError(f"{label} must be a number or null")
    number = float(value)
    if not math.isfinite(number):
        raise ThresholdConfigError(f"{label} must be a finite number")
    return number


def _check_band_order(
    parameter: str,
    low_critical: float | None,
    low_warning: float | None,
    high_warning: float | None,
    high_critical: float | None,
) -> None:
    if low_critical is not None and low_warning is not None and low_critical >= low_warning:
        raise ThresholdConfigError(
            f"{parameter}: critical_low must be lower than warning_low"
        )
    if low_warning is not None and high_warning is not None and low_warning >= high_warning:
        raise ThresholdConfigError(
            f"{parameter}: warning_low must be lower than warning_high"
        )
    if high_warning is not None and high_critical is not None and high_warning >= high_critical:
        raise ThresholdConfigError(
            f"{parameter}: warning_high must be lower than critical_high"
        )
    if (
        low_critical is not None
        and high_critical is not None
        and low_critical >= high_critical
    ):
        raise ThresholdConfigError(
            f"{parameter}: critical_low must be lower than critical_high"
        )
    if (
        low_critical is not None
        and high_warning is not None
        and low_critical >= high_warning
    ):
        raise ThresholdConfigError(
            f"{parameter}: critical_low must be lower than warning_high"
        )


@dataclass(frozen=True)
class ParameterThresholds:
    """Approved numeric bands for one parameter. Missing bounds stay unset.

    Bounds are validated on construction so direct construction cannot bypass
    the threshold rules.
    """

    parameter: str
    source: str
    approval_reference: str
    warning_low: float | None = None
    critical_low: float | None = None
    warning_high: float | None = None
    critical_high: float | None = None

    def __post_init__(self) -> None:
        if self.parameter not in KNOWN_PARAMETER_KEYS:
            raise ThresholdConfigError(f"Unsupported parameter: {self.parameter!r}")
        _require_text(self.source, f"{self.parameter}.source")
        _require_text(self.approval_reference, f"{self.parameter}.approval_reference")

        parsed = {
            key: _parse_bound(getattr(self, key), f"{self.parameter}.{key}")
            for key in BAND_KEYS
        }
        if all(value is None for value in parsed.values()):
            raise ThresholdConfigError(
                f"{self.parameter} must define at least one numeric threshold bound"
            )
        _check_band_order(
            self.parameter,
            parsed["critical_low"],
            parsed["warning_low"],
            parsed["warning_high"],
            parsed["critical_high"],
        )
        for key, value in parsed.items():
            object.__setattr__(self, key, value)

    @property
    def has_any_bound(self) -> bool:
        return any(
            bound is not None
            for bound in (
                self.warning_low,
                self.critical_low,
                self.warning_high,
                self.critical_high,
            )
        )


@dataclass(frozen=True)
class ThresholdConfig:
    version: str
    parameters: Mapping[str, ParameterThresholds] = field(default_factory=dict)

    def for_parameter(self, parameter: str) -> ParameterThresholds | None:
        return self.parameters.get(parameter)


# Built-in configuration: intentionally empty. No invented thresholds.
EMPTY_THRESHOLD_CONFIG = ThresholdConfig(version="unconfigured", parameters={})


def _validate_parameter_entry(parameter: str, entry: object) -> ParameterThresholds:
    if not isinstance(entry, Mapping):
        raise ThresholdConfigError(f"Threshold entry for {parameter} must be an object")
    unknown_keys = set(entry) - ALLOWED_PARAMETER_ENTRY_KEYS
    if unknown_keys:
        raise ThresholdConfigError(
            f"Unknown threshold keys for {parameter}: {sorted(unknown_keys)}"
        )

    source = _require_text(entry.get("source"), f"{parameter}.source")
    approval_reference = _require_text(
        entry.get("approval_reference"), f"{parameter}.approval_reference"
    )

    bands = entry.get("bands")
    if not isinstance(bands, Mapping):
        raise ThresholdConfigError(f"{parameter}.bands must be an object")
    unknown_bands = set(bands) - set(BAND_KEYS)
    if unknown_bands:
        raise ThresholdConfigError(
            f"Unknown band keys for {parameter}: {sorted(unknown_bands)}"
        )

    parsed = {
        key: _parse_bound(bands.get(key), f"{parameter}.{key}")
        for key in BAND_KEYS
    }
    return ParameterThresholds(
        parameter=parameter,
        source=source,
        approval_reference=approval_reference,
        warning_low=parsed["warning_low"],
        critical_low=parsed["critical_low"],
        warning_high=parsed["warning_high"],
        critical_high=parsed["critical_high"],
    )


def validate_threshold_config(payload: Mapping[str, Any]) -> ThresholdConfig:
    """Validate raw configuration data and return a ThresholdConfig.

    Raises ThresholdConfigError when data is missing, malformed, unapproved or
    internally inconsistent.
    """
    if not isinstance(payload, Mapping):
        raise ThresholdConfigError("Threshold configuration must be a JSON object")
    unknown_top = set(payload) - ALLOWED_TOP_LEVEL_KEYS
    if unknown_top:
        raise ThresholdConfigError(
            f"Unknown top-level threshold keys: {sorted(unknown_top)}"
        )

    version = _require_text(payload.get("version"), "version")

    raw_parameters = payload.get("parameters")
    if not isinstance(raw_parameters, Mapping):
        raise ThresholdConfigError("parameters must be an object")

    parameters: dict[str, ParameterThresholds] = {}
    for parameter, entry in raw_parameters.items():
        if not isinstance(parameter, str) or parameter not in KNOWN_PARAMETER_KEYS:
            raise ThresholdConfigError(f"Unsupported parameter: {parameter!r}")
        parameters[parameter] = _validate_parameter_entry(parameter, entry)

    return ThresholdConfig(version=version, parameters=parameters)


def load_threshold_config(path: str | Path) -> ThresholdConfig:
    """Load and validate a threshold configuration JSON file."""
    config_path = Path(path)
    if not config_path.is_file():
        raise ThresholdConfigError(f"Threshold configuration file not found: {config_path}")
    try:
        payload = json.loads(config_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ThresholdConfigError(f"Cannot read threshold configuration: {exc}") from exc
    return validate_threshold_config(payload)


# Reference-only data from FWI Farm Data - India (data_dictionary.md).
# These are FWI ARA program ranges for its Indian polyculture ponds. They are
# not FINORA alert thresholds and never trigger alert states. Each entry also
# carries the documented "ideal" sub-range from the same FWI dictionary.
FWI_REFERENCE_RANGES: tuple[dict[str, Any], ...] = (
    {
        "parameter": "dissolved_oxygen_mg_l",
        "period": "morning",
        "required_low": 3.0,
        "required_high": 5.0,
        "ideal_low": 4.0,
        "ideal_high": 5.0,
        "unit": "mg/L",
        "reference_only": True,
        "source": (
            "FWI Farm Data - India data_dictionary.md, Acceptable Ranges "
            "(ARA Commitment)"
        ),
        "note": (
            "FWI program-specific reference range for morning dissolved oxygen. "
            "Not a FINORA alert threshold."
        ),
    },
    {
        "parameter": "dissolved_oxygen_mg_l",
        "period": "evening",
        "required_low": 8.0,
        "required_high": 12.0,
        "ideal_low": 8.0,
        "ideal_high": 10.0,
        "unit": "mg/L",
        "reference_only": True,
        "source": (
            "FWI Farm Data - India data_dictionary.md, Acceptable Ranges "
            "(ARA Commitment)"
        ),
        "note": (
            "FWI program-specific reference range for evening dissolved oxygen. "
            "Not a FINORA alert threshold."
        ),
    },
    {
        "parameter": "ph",
        "period": None,
        "required_low": 6.5,
        "required_high": 8.5,
        "ideal_low": 7.0,
        "ideal_high": 8.0,
        "unit": "pH units",
        "reference_only": True,
        "source": (
            "FWI Farm Data - India data_dictionary.md, Acceptable Ranges "
            "(ARA Commitment)"
        ),
        "note": (
            "FWI program-specific reference range for pH. "
            "Not a FINORA alert threshold."
        ),
    },
)


def fwi_reference_ranges_for(parameter: str) -> tuple[dict[str, Any], ...]:
    """Return FWI reference-only ranges for a parameter. Never alert thresholds."""
    return tuple(item for item in FWI_REFERENCE_RANGES if item["parameter"] == parameter)

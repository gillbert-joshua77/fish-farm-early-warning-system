"""Data-quality evaluation for A4.2 alert framework.

Pure rule logic. No database, network or filesystem access happens here.

Owner-approved policies enforced here:
- Zero readings are preserved and never assumed to be equipment artifacts.
- PASS is eligible.
- NO_FLAG_RECORDED is eligible with a clear QC caution.
- WARNING and FAIL are excluded (UNRELIABLE_DATA).
- Missing or unknown QC status fails safely (UNRELIABLE_DATA).
- Duplicate pond/timestamp readings are UNRELIABLE_DATA.
- Temperature has no dedicated measurement QC field; only timestamp QC applies.
- Missing or invalid pond identity is not usable measured data.
- UNRELIABLE_DATA takes priority over MISSING_DATA.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation

from app.alerts.messages import NO_FLAG_CAUTION, TEMPERATURE_QC_NOTE, ZERO_PRESERVED_NOTE
from app.alerts.models import MISSING_DATA, PARAMETERS, UNRELIABLE_DATA
from app.models.qc_rules import (
    QC_FAIL,
    QC_NO_FLAG_RECORDED,
    QC_PASS,
    QC_WARNING,
    split_flags,
)

DQ_STATE_OK = "OK"
SOURCE_TIMESTAMP_FORMAT = "%Y-%m-%d %H:%M:%S"

# (field name, status key, raw flag key) for each parameter.
# Temperature has no dedicated measurement QC column in the source dataset.
PARAMETER_QC_FIELDS: dict[str, tuple[tuple[str, str, str], ...]] = {
    "dissolved_oxygen_mg_l": (
        ("do", "qc_do_status", "qc_flag_do_raw"),
        ("datetime", "qc_datetime_status", "qc_flag_datetime_raw"),
    ),
    "ph": (
        ("ph", "qc_ph_status", "qc_flag_ph_raw"),
        ("datetime", "qc_datetime_status", "qc_flag_datetime_raw"),
    ),
    "temperature_c": (
        ("datetime", "qc_datetime_status", "qc_flag_datetime_raw"),
    ),
}


@dataclass(frozen=True)
class DataQualityResult:
    """Data-quality decision for one record and one parameter."""

    parameter: str
    state: str
    usable: bool
    value: float | None = None
    zero_value: bool = False
    duplicate_timestamp: bool = False
    qc_statuses: tuple[tuple[str, str, str | None], ...] = ()
    qc_caution: bool = False
    raw_flags: tuple[str, ...] = ()
    reasons: tuple[str, ...] = ()
    notes: tuple[str, ...] = ()


def parse_timestamp(value: object) -> datetime | None:
    """Parse an exact source-clock timestamp without timezone conversion."""
    if isinstance(value, datetime):
        return value if value.tzinfo is None else None
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.strptime(value, SOURCE_TIMESTAMP_FORMAT)
    except ValueError:
        return None
    if parsed.strftime(SOURCE_TIMESTAMP_FORMAT) != value:
        return None
    return parsed


def _parse_value(raw: object) -> tuple[Decimal | None, str | None]:
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return None, "missing_measurement"
    if isinstance(raw, bool):
        return None, "invalid_measurement"
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, ValueError):
        return None, "invalid_measurement"
    if not value.is_finite():
        return None, "invalid_measurement"
    return value, None


def _record_id(record: Mapping[str, object], key: str) -> object:
    if key in record:
        return record.get(key)
    if key == "source_pond_id":
        return record.get("pond_id")
    if key == "source_timestamp_text":
        return record.get("timestamp")
    return None


def duplicate_timestamp_keys(
    records: Iterable[Mapping[str, object]],
) -> set[tuple[str, str]]:
    """Derive duplicate ``(pond_id, timestamp_text)`` keys from a record set."""
    counts: Counter[tuple[str, str]] = Counter()
    for record in records:
        pond_id = _record_id(record, "source_pond_id")
        timestamp_text = _record_id(record, "source_timestamp_text")
        if isinstance(pond_id, str) and pond_id.strip() and isinstance(timestamp_text, str):
            counts[(pond_id, timestamp_text)] += 1
    return {key for key, count in counts.items() if count > 1}


def evaluate_data_quality(
    record: Mapping[str, object] | None,
    parameter: str,
    duplicate_keys: Collection[tuple[str, str]] = (),
) -> DataQualityResult:
    """Evaluate one record for one parameter without changing the record.

    ``duplicate_keys`` contains ``(pond_id, timestamp_text)`` pairs that appear
    more than once in the source series. Use ``duplicate_timestamp_keys`` to
    derive the keys from a record set.
    """
    if parameter not in PARAMETERS:
        raise ValueError(f"Unknown parameter: {parameter}")

    notes: list[str] = []
    if parameter == "temperature_c":
        notes.append(TEMPERATURE_QC_NOTE)

    if record is None:
        return DataQualityResult(
            parameter=parameter,
            state=MISSING_DATA,
            usable=False,
            reasons=("missing_record",),
            notes=tuple(notes),
        )

    decimal_value, value_reason = _parse_value(record.get(parameter))
    value = float(decimal_value) if decimal_value is not None else None
    zero_value = decimal_value is not None and decimal_value == 0

    timestamp_text = _record_id(record, "source_timestamp_text")
    pond_id = _record_id(record, "source_pond_id")
    pond_id_valid = isinstance(pond_id, str) and bool(pond_id.strip())
    duplicate_timestamp = (
        pond_id_valid
        and isinstance(timestamp_text, str)
        and (pond_id, timestamp_text) in duplicate_keys
    )

    # QC evaluation uses only the fields that apply to this parameter.
    qc_statuses: list[tuple[str, str, str | None]] = []
    raw_flags: list[str] = []
    qc_reasons: list[str] = []
    saw_no_flag = False
    for field, status_key, raw_key in PARAMETER_QC_FIELDS[parameter]:
        raw_flag = record.get(raw_key)
        raw_text = raw_flag if isinstance(raw_flag, str) else None
        if isinstance(raw_flag, str):
            raw_flags.extend(split_flags(raw_flag))
        status = record.get(status_key)
        if not isinstance(status, str) or status.strip() == "":
            status_label = "MISSING"
            qc_statuses.append((field, status_label, raw_text))
            qc_reasons.append(f"unknown_qc_status:{field}")
            continue
        status_label = status.strip()
        qc_statuses.append((field, status_label, raw_text))
        if status_label == QC_PASS:
            continue
        if status_label == QC_NO_FLAG_RECORDED:
            saw_no_flag = True
            continue
        if status_label == QC_WARNING:
            qc_reasons.append(f"qc_warning:{field}")
            continue
        if status_label == QC_FAIL:
            qc_reasons.append(f"qc_fail:{field}")
            continue
        qc_reasons.append(f"unknown_qc_status:{field}")

    qc_caution = saw_no_flag and not qc_reasons
    if qc_caution:
        notes.append(NO_FLAG_CAUTION)
    if zero_value:
        notes.append(ZERO_PRESERVED_NOTE)

    common = {
        "parameter": parameter,
        "value": value,
        "zero_value": zero_value,
        "duplicate_timestamp": duplicate_timestamp,
        "qc_statuses": tuple(qc_statuses),
        "qc_caution": qc_caution,
        "raw_flags": tuple(raw_flags),
    }

    # UNRELIABLE_DATA always takes priority over MISSING_DATA.
    unreliable_reasons: list[str] = []
    if value_reason == "invalid_measurement":
        unreliable_reasons.append("invalid_measurement")
    if not pond_id_valid:
        unreliable_reasons.append("missing_pond_id")
    if parse_timestamp(timestamp_text) is None:
        unreliable_reasons.append("invalid_timestamp")
    if duplicate_timestamp:
        unreliable_reasons.append("duplicate_timestamp")
    unreliable_reasons.extend(qc_reasons)

    if unreliable_reasons:
        if value_reason == "missing_measurement":
            unreliable_reasons.append("missing_measurement")
        return DataQualityResult(
            state=UNRELIABLE_DATA,
            usable=False,
            reasons=tuple(dict.fromkeys(unreliable_reasons)),
            notes=tuple(notes),
            **common,
        )

    if value_reason == "missing_measurement":
        return DataQualityResult(
            state=MISSING_DATA,
            usable=False,
            reasons=("missing_measurement",),
            notes=tuple(notes),
            **common,
        )

    return DataQualityResult(
        state=DQ_STATE_OK,
        usable=True,
        notes=tuple(notes),
        **common,
    )

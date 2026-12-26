"""Pure alert evaluation for A4.2.

No database, network or filesystem access happens here. Every result keeps
measured, historical, forecast and simulated evidence separate and labelled.
No numeric safety threshold is built in. FWI reference ranges are shown as
reference information only and never trigger alerts.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from app.alerts.completeness import (
    CanonicalRecordSnapshot,
    CompletenessProof,
    is_valid_completeness_proof,
    proof_matches_canonical_snapshots,
    snapshot_record,
)
from app.alerts.data_quality import (
    DQ_STATE_OK,
    duplicate_timestamp_keys,
    evaluate_data_quality,
)
from app.alerts.messages import (
    EXPERIMENTAL_FORECAST_NOTE,
    FORECAST_LIMITATIONS,
    FWI_REFERENCE_NOTE,
    REASON_TEXTS,
    SIMPLE_TREND_NOTE,
    SIMULATION_NOTE,
    action_text,
    reason_text,
)
from app.alerts.models import (
    ALERT_STATES,
    CRITICAL,
    EVIDENCE_FORECAST,
    EVIDENCE_MEASURED,
    EVIDENCE_SIMULATED,
    MEASURED_DATA_MODES,
    MISSING_DATA,
    MODE_EXPERIMENTAL_FORECAST,
    MODE_HISTORICAL_REPLAY,
    MODE_SCENARIO_SIMULATION,
    MODE_UNKNOWN,
    NORMAL,
    PARAMETERS,
    STATE_PRIORITY,
    THRESHOLD_NOT_CONFIGURED,
    UNRELIABLE_DATA,
    WARNING,
    AlertResult,
)
from app.alerts.thresholds import (
    EMPTY_THRESHOLD_CONFIG,
    ParameterThresholds,
    ThresholdConfig,
    fwi_reference_ranges_for,
)
from app.forecasting.baselines import (
    BASELINE_METHODS,
    METHOD_PERSISTENCE,
    METHOD_SIMPLE_TREND,
)


def _require_finite_value(value: object, label: str) -> float:
    """Return a finite float or raise ValueError for invalid numeric input."""
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise ValueError(f"{label} must be a finite number")
    try:
        number = float(value)
    except (OverflowError, ValueError) as exc:
        raise ValueError(f"{label} must be a finite number") from exc
    if not math.isfinite(number):
        raise ValueError(f"{label} must be a finite number")
    return number

@dataclass(frozen=True)
class NumericEvaluation:
    """Numerical threshold classification without evidence trust.

    This structure never carries an evidence type, data mode or confirmation
    flag. Callers map it to an alert result only in their own fixed evidence
    context.
    """

    state: str
    band: str
    value: float
    threshold_source: str | None
    threshold_version: str | None


ACTION_BY_STATE: dict[str, str] = {
    NORMAL: "continue_monitoring",
    WARNING: "check_pond_and_verify",
    CRITICAL: "act_now",
    THRESHOLD_NOT_CONFIGURED: "threshold_not_configured",
    MISSING_DATA: "unknown_condition_check_sensor",
    UNRELIABLE_DATA: "do_not_rely_verify_probe",
}

THRESHOLD_REASON_BY_ACTION: dict[str, dict[str, str]] = {
    EVIDENCE_MEASURED: {
        "within": "within_configured_thresholds",
        "above_warning": "above_warning_threshold",
        "below_warning": "below_warning_threshold",
        "above_critical": "above_critical_threshold",
        "below_critical": "below_critical_threshold",
    },
    EVIDENCE_FORECAST: {
        "within": "forecast_within_thresholds",
        "above_warning": "forecast_above_warning_threshold",
        "below_warning": "forecast_below_warning_threshold",
        "above_critical": "forecast_critical_capped_to_warning",
        "below_critical": "forecast_critical_capped_to_warning",
    },
    EVIDENCE_SIMULATED: {
        "within": "simulation_within_thresholds",
        "above_warning": "simulation_above_warning_threshold",
        "below_warning": "simulation_below_warning_threshold",
        "above_critical": "simulation_above_critical_threshold",
        "below_critical": "simulation_below_critical_threshold",
    },
}


def classify_threshold(
    value: float,
    thresholds: ParameterThresholds | None,
) -> tuple[str, str]:
    """Classify a numeric value against approved threshold bands.

    Returns ``(state, band_code)``. ``band_code`` is one of ``within``,
    ``above_warning``, ``below_warning``, ``above_critical`` or
    ``below_critical``. Without any approved bound the state is
    ``THRESHOLD_NOT_CONFIGURED`` and the band code is ``unconfigured``.
    """
    value = _require_finite_value(value, "value")
    if thresholds is None or not thresholds.has_any_bound:
        return THRESHOLD_NOT_CONFIGURED, "unconfigured"

    if thresholds.critical_low is not None and value <= thresholds.critical_low:
        return CRITICAL, "below_critical"
    if thresholds.critical_high is not None and value >= thresholds.critical_high:
        return CRITICAL, "above_critical"
    if thresholds.warning_low is not None and value <= thresholds.warning_low:
        return WARNING, "below_warning"
    if thresholds.warning_high is not None and value >= thresholds.warning_high:
        return WARNING, "above_warning"
    return NORMAL, "within"


def _config_thresholds(
    thresholds: ThresholdConfig | Mapping[str, ParameterThresholds] | None,
    parameter: str,
) -> ParameterThresholds | None:
    if thresholds is None:
        return None
    if isinstance(thresholds, ThresholdConfig):
        return thresholds.for_parameter(parameter)
    entry = thresholds.get(parameter)
    if entry is not None and not isinstance(entry, ParameterThresholds):
        raise ValueError(
            f"Threshold entry for {parameter} must be a ParameterThresholds object"
        )
    return entry


def _threshold_meta(
    thresholds: ThresholdConfig | Mapping[str, ParameterThresholds] | None,
) -> tuple[str | None, str | None]:
    if isinstance(thresholds, ThresholdConfig):
        return "threshold_config", thresholds.version
    return None, None


def _reference_info(parameter: str) -> tuple[tuple[dict[str, Any], ...], list[str]]:
    references = fwi_reference_ranges_for(parameter)
    notes: list[str] = []
    if references:
        notes.append(FWI_REFERENCE_NOTE)
    return references, notes


def _dq_detail_notes(dq_reasons: tuple[str, ...]) -> list[str]:
    notes: list[str] = []
    for code in dq_reasons:
        if code in ("missing_record", "missing_measurement"):
            continue
        if code.startswith("qc_warning:"):
            notes.append(
                f"{code.split(':', 1)[1]} QC status is WARNING. "
                + reason_text("qc_warning")
            )
        elif code.startswith("qc_fail:"):
            notes.append(
                f"{code.split(':', 1)[1]} QC status is FAIL. " + reason_text("qc_fail")
            )
        elif code.startswith("unknown_qc_status:"):
            notes.append(
                f"{code.split(':', 1)[1]} QC status is missing or unknown. "
                + reason_text("unknown_qc_status")
            )
        elif code in REASON_TEXTS:
            notes.append(reason_text(code))
    return notes


def _resolve_measured_mode(
    record: Mapping[str, Any] | None,
    data_mode: str | None,
) -> str:
    """Resolve the measured data mode without an unsafe fallback.

    Only ``real_sensor`` and ``historical_replay`` are allowed. A caller may
    never elevate a record's intrinsic mode: when both a record and a supplied
    mode are present they must agree. Missing, malformed or unknown modes fail
    safely as ``unknown``.
    """
    if not isinstance(record, Mapping):
        return MODE_UNKNOWN

    record_mode = record.get("data_mode")
    if not isinstance(record_mode, str) or record_mode not in MEASURED_DATA_MODES:
        return MODE_UNKNOWN

    if data_mode is not None:
        if not isinstance(data_mode, str) or data_mode not in MEASURED_DATA_MODES:
            return MODE_UNKNOWN
        if data_mode != record_mode:
            return MODE_UNKNOWN
        return data_mode

    return record_mode


def _base_result(
    *,
    parameter: str,
    state: str,
    data_mode: str,
    evidence_type: str,
    reason_code: str,
    action_code: str,
    value: float | None = None,
    notes: Sequence[str] = (),
    limitations: Sequence[str] = (),
    experimental: bool = False,
    forecast_method: str | None = None,
    horizon_hours: int | None = None,
    threshold_source: str | None = None,
    threshold_version: str | None = None,
    qc_statuses: tuple[tuple[str, str, str | None], ...] = (),
    qc_caution: bool = False,
    raw_flags: tuple[str, ...] = (),
    zero_value: bool = False,
) -> AlertResult:
    """Build an unconfirmed result for forecast or simulated evidence only.

    Measured evidence is refused here. Confirmed measured results are built
    only inside the proof-gated ``evaluate_measured_records`` workflow.
    """
    if evidence_type == EVIDENCE_MEASURED:
        raise ValueError(
            "_base_result cannot create measured evidence; use "
            "evaluate_measured_records with a valid completeness proof"
        )
    if evidence_type not in (EVIDENCE_FORECAST, EVIDENCE_SIMULATED):
        raise ValueError(f"Unsupported non-measured evidence type: {evidence_type}")
    references, reference_notes = _reference_info(parameter)
    all_notes = list(notes) + reference_notes
    return AlertResult(
        parameter=parameter,
        state=state,
        data_mode=data_mode,
        evidence_type=evidence_type,
        reason_code=reason_code,
        reason=reason_text(reason_code),
        action_code=action_code,
        action=action_text(action_code),
        value=value,
        qc_statuses=qc_statuses,
        qc_caution=qc_caution,
        raw_flags=raw_flags,
        experimental=experimental,
        forecast_method=forecast_method,
        horizon_hours=horizon_hours,
        threshold_source=threshold_source,
        threshold_version=threshold_version,
        limitations=tuple(limitations),
        notes=tuple(dict.fromkeys(all_notes)),
        reference_info=references,
        zero_value=zero_value,
    )


def _evaluate_numeric_state(
    *,
    value: float,
    parameter: str,
    thresholds: ThresholdConfig | Mapping[str, ParameterThresholds] | None,
) -> NumericEvaluation:
    """Classify a numeric value against thresholds only.

    This function has no evidence type, data mode or confirmation input. It
    returns a numerical evaluation structure, never an ``AlertResult``.
    """
    param_thresholds = _config_thresholds(thresholds, parameter)
    source, version = _threshold_meta(thresholds)
    state, band = classify_threshold(value, param_thresholds)
    return NumericEvaluation(
        state=state,
        band=band,
        value=value,
        threshold_source=source,
        threshold_version=version,
    )


def _unreliable_measured_result(parameter: str, data_mode: str) -> AlertResult:
    """Build the fixed fail-safe measured result. It can never be confirmed."""
    return AlertResult(
        parameter=parameter,
        state=UNRELIABLE_DATA,
        data_mode=data_mode,
        evidence_type=EVIDENCE_MEASURED,
        reason_code="unreliable_data",
        reason=reason_text("unreliable_data"),
        action_code="do_not_rely_verify_probe",
        action=action_text("do_not_rely_verify_probe"),
        reference_info=_reference_info(parameter)[0],
    )


def evaluate_measured_alert(
    record: Mapping[str, Any] | None,
    parameter: str,
    thresholds: ThresholdConfig | Mapping[str, ParameterThresholds] | None = None,
    *,
    data_mode: str | None = None,
) -> AlertResult:
    """Evaluate a measured reading for one parameter.

    Single-record evaluation cannot verify duplicate context, so it always
    returns ``UNRELIABLE_DATA``. Use ``evaluate_measured_records`` for
    trustworthy evaluation of a complete record series.
    """
    if parameter not in PARAMETERS:
        raise ValueError(f"Unknown parameter: {parameter}")

    mode = _resolve_measured_mode(record, data_mode)
    return _unreliable_measured_result(parameter, mode)


def evaluate_forecast_alert(
    prediction: float | None,
    parameter: str,
    thresholds: ThresholdConfig | Mapping[str, ParameterThresholds] | None = None,
    *,
    method: str = METHOD_PERSISTENCE,
    horizon_hours: int | None = None,
) -> AlertResult:
    """Evaluate an experimental forecast.

    Forecasts are never confirmed and never create critical alerts. A
    simple-trend forecast keeps its threshold classification but is marked
    not trusted and never confirmed.
    """
    if parameter not in PARAMETERS:
        raise ValueError(f"Unknown parameter: {parameter}")
    if method not in BASELINE_METHODS:
        raise ValueError(f"Unknown forecast method: {method}")

    config = thresholds if thresholds is not None else EMPTY_THRESHOLD_CONFIG
    notes = [EXPERIMENTAL_FORECAST_NOTE]
    if horizon_hours is not None:
        notes.append(f"Forecast horizon: {horizon_hours} hours.")

    if prediction is None:
        return _base_result(
            parameter=parameter,
            state=MISSING_DATA,
            data_mode=MODE_EXPERIMENTAL_FORECAST,
            evidence_type=EVIDENCE_FORECAST,
            reason_code="missing_forecast",
            action_code="review_forecast_prepare",
            notes=notes,
            limitations=FORECAST_LIMITATIONS,
            experimental=True,
            forecast_method=method,
            horizon_hours=horizon_hours,
        )

    value = _require_finite_value(prediction, "prediction")
    action_override: str | None = None
    if method == METHOD_SIMPLE_TREND:
        notes.append(SIMPLE_TREND_NOTE)
        action_override = "forecast_not_trusted"

    evaluation = _evaluate_numeric_state(
        value=value,
        parameter=parameter,
        thresholds=config,
    )
    state = evaluation.state
    if state == THRESHOLD_NOT_CONFIGURED:
        reason_code = "threshold_not_configured"
    else:
        reason_code = THRESHOLD_REASON_BY_ACTION[EVIDENCE_FORECAST][evaluation.band]
        # Forecasts never create confirmed critical alerts: cap at warning.
        if state == CRITICAL:
            state = WARNING
            reason_code = "forecast_critical_capped_to_warning"
    action_code = action_override or "review_forecast_prepare"
    return _base_result(
        parameter=parameter,
        state=state,
        data_mode=MODE_EXPERIMENTAL_FORECAST,
        evidence_type=EVIDENCE_FORECAST,
        reason_code=reason_code,
        action_code=action_code,
        value=value,
        notes=notes,
        limitations=FORECAST_LIMITATIONS,
        experimental=True,
        forecast_method=method,
        horizon_hours=horizon_hours,
        threshold_source=evaluation.threshold_source,
        threshold_version=evaluation.threshold_version,
    )


def _unreliable_measured_results(
    snapshots: Sequence[CanonicalRecordSnapshot | None],
    parameter: str,
    data_mode: str | None,
) -> tuple[AlertResult, ...]:
    """Fail-safe UNRELIABLE_DATA results for every supplied record.

    ``None`` marks a record that was not a mapping or that could not be
    snapshotted. Its data mode is unknown, so it can never be confirmed.
    """
    results: list[AlertResult] = []
    for snapshot in snapshots:
        mode = (
            MODE_UNKNOWN
            if snapshot is None
            else _resolve_measured_mode(snapshot, data_mode)
        )
        results.append(_unreliable_measured_result(parameter, mode))
    return tuple(results)


def evaluate_measured_records(
    records: Sequence[Mapping[str, Any] | None],
    parameter: str,
    thresholds: ThresholdConfig | Mapping[str, ParameterThresholds] | None = None,
    *,
    data_mode: str | None = None,
    completeness_proof: CompletenessProof | None = None,
) -> tuple[AlertResult, ...]:
    """Evaluate measured records only with a verified completeness proof.

    A caller-supplied collection never establishes uniqueness or completeness by
    itself. Every record is first copied into one immutable canonical snapshot,
    read once. All non-None records must belong to one pond and the snapshot
    series must exactly match the signed proof generated from verified
    historical archive evidence. Missing, extra, altered or unverifiable rows
    return ``UNRELIABLE_DATA`` for every record.

    Proof comparison and alert evaluation use the same snapshots, so a
    stateful or mutable caller object can not change a value after validation.
    Duplicate pond/timestamp readings are still derived from the complete
    series and marked ``UNRELIABLE_DATA``.
    """
    if parameter not in PARAMETERS:
        raise ValueError(f"Unknown parameter: {parameter}")

    # An invalid whole-batch argument is a caller error. Do not invent a pond
    # identity or silently return an empty tuple.
    if (
        records is None
        or isinstance(records, (str, bytes, Mapping))
        or not isinstance(records, Sequence)
    ):
        raise TypeError(
            "records must be a sequence of record mappings; None, strings, "
            "bytes, mappings and non-iterables are not valid complete batches"
        )
    record_list = list(records)
    if not record_list:
        return ()

    # Convert every record into one immutable canonical snapshot. Each
    # evaluator-critical field is read exactly once here; the caller objects
    # are never read again. None or non-Mapping items fail safely.
    snapshots: list[CanonicalRecordSnapshot | None] = []
    for record in record_list:
        if not isinstance(record, Mapping):
            snapshots.append(None)
            continue
        try:
            snapshots.append(snapshot_record(record))
        except TypeError:
            snapshots.append(None)
    if any(snapshot is None for snapshot in snapshots):
        return _unreliable_measured_results(snapshots, parameter, data_mode)
    typed_records: list[CanonicalRecordSnapshot] = [
        snapshot for snapshot in snapshots if snapshot is not None
    ]

    # All records must share the same valid source_pond_id. Mixed, missing or
    # invalid pond identities indicate an incomplete or filtered series.
    pond_ids = {record.source_pond_id for record in typed_records}
    if len(pond_ids) != 1 or not all(pid.strip() for pid in pond_ids):
        return _unreliable_measured_results(snapshots, parameter, data_mode)

    # A verified historical completeness proof is mandatory. Never infer
    # completeness from the records supplied to the evaluator.
    if completeness_proof is None or not is_valid_completeness_proof(
        completeness_proof
    ):
        return _unreliable_measured_results(snapshots, parameter, data_mode)

    # Only verified historical replay records can use this historical proof.
    # Real sensor completeness is not claimed before hardware and a trusted
    # sequence source exist.
    modes = [
        _resolve_measured_mode(record, data_mode) for record in typed_records
    ]
    if any(mode != MODE_HISTORICAL_REPLAY for mode in modes):
        return _unreliable_measured_results(snapshots, parameter, data_mode)

    pond_id = next(iter(pond_ids))
    assert isinstance(pond_id, str)
    if not proof_matches_canonical_snapshots(
        completeness_proof, pond_id, typed_records
    ):
        return _unreliable_measured_results(snapshots, parameter, data_mode)

    duplicate_keys = duplicate_timestamp_keys(typed_records)
    config = thresholds if thresholds is not None else EMPTY_THRESHOLD_CONFIG
    references, reference_notes = _reference_info(parameter)
    results: list[AlertResult] = []
    for record, mode in zip(typed_records, modes, strict=True):
        dq = evaluate_data_quality(record, parameter, duplicate_keys)
        detail_notes = _dq_detail_notes(dq.reasons)
        if dq.state != DQ_STATE_OK:
            reason_code = (
                "missing_data" if dq.state == MISSING_DATA else "unreliable_data"
            )
            action_code = ACTION_BY_STATE[dq.state]
            notes = tuple(
                dict.fromkeys(list(dq.notes) + detail_notes + reference_notes)
            )
            # This branch is only for non-OK data-quality states. It never
            # produces a confirmed measured result.
            results.append(
                AlertResult(
                    parameter=parameter,
                    state=dq.state,
                    data_mode=mode,
                    evidence_type=EVIDENCE_MEASURED,
                    reason_code=reason_code,
                    reason=reason_text(reason_code),
                    action_code=action_code,
                    action=action_text(action_code),
                    value=dq.value,
                    qc_statuses=dq.qc_statuses,
                    qc_caution=dq.qc_caution,
                    raw_flags=dq.raw_flags,
                    limitations=(),
                    notes=notes,
                    reference_info=references,
                    zero_value=dq.zero_value,
                )
            )
            continue

        assert dq.value is not None
        evaluation = _evaluate_numeric_state(
            value=dq.value,
            parameter=parameter,
            thresholds=config,
        )
        if evaluation.state == THRESHOLD_NOT_CONFIGURED:
            reason_code = "threshold_not_configured"
            action_code = "threshold_not_configured"
        else:
            reason_code = THRESHOLD_REASON_BY_ACTION[EVIDENCE_MEASURED][
                evaluation.band
            ]
            action_code = ACTION_BY_STATE[evaluation.state]
        notes = tuple(dict.fromkeys(list(dq.notes) + reference_notes))
        # This is the only place where a confirmed measured numeric result can
        # be produced, after all proof checks above have passed.
        results.append(
            AlertResult(
                parameter=parameter,
                state=evaluation.state,
                data_mode=mode,
                evidence_type=EVIDENCE_MEASURED,
                reason_code=reason_code,
                reason=reason_text(reason_code),
                action_code=action_code,
                action=action_text(action_code),
                value=dq.value,
                qc_statuses=dq.qc_statuses,
                qc_caution=dq.qc_caution,
                raw_flags=dq.raw_flags,
                experimental=False,
                threshold_source=evaluation.threshold_source,
                threshold_version=evaluation.threshold_version,
                limitations=(),
                notes=notes,
                reference_info=references,
                zero_value=dq.zero_value,
            )
        )
    return tuple(results)


def evaluate_simulation_alert(
    value: float | None,
    parameter: str,
    thresholds: ThresholdConfig | Mapping[str, ParameterThresholds] | None = None,
    *,
    data_mode: str = MODE_SCENARIO_SIMULATION,
) -> AlertResult:
    """Evaluate a simulated value. The result is never a confirmed alert."""
    if parameter not in PARAMETERS:
        raise ValueError(f"Unknown parameter: {parameter}")
    if data_mode != MODE_SCENARIO_SIMULATION:
        raise ValueError("Simulation alerts must use scenario_simulation data mode")

    config = thresholds if thresholds is not None else EMPTY_THRESHOLD_CONFIG
    notes = [SIMULATION_NOTE]

    if value is None:
        return _base_result(
            parameter=parameter,
            state=MISSING_DATA,
            data_mode=MODE_SCENARIO_SIMULATION,
            evidence_type=EVIDENCE_SIMULATED,
            reason_code="missing_data",
            action_code="simulation_only",
            notes=notes,
            limitations=(SIMULATION_NOTE,),
            experimental=True,
        )

    numeric_value = _require_finite_value(value, "value")
    evaluation = _evaluate_numeric_state(
        value=numeric_value,
        parameter=parameter,
        thresholds=config,
    )
    if evaluation.state == THRESHOLD_NOT_CONFIGURED:
        reason_code = "threshold_not_configured"
    else:
        reason_code = THRESHOLD_REASON_BY_ACTION[EVIDENCE_SIMULATED][
            evaluation.band
        ]
    return _base_result(
        parameter=parameter,
        state=evaluation.state,
        data_mode=MODE_SCENARIO_SIMULATION,
        evidence_type=EVIDENCE_SIMULATED,
        reason_code=reason_code,
        action_code="simulation_only",
        value=numeric_value,
        notes=notes,
        limitations=(SIMULATION_NOTE,),
        experimental=True,
        threshold_source=evaluation.threshold_source,
        threshold_version=evaluation.threshold_version,
    )


@dataclass(frozen=True)
class AlertSummary:
    """Combined view of several parameter alerts for one pond."""

    pond_id: str | None
    overall_state: str
    alerts: tuple[AlertResult, ...] = field(default_factory=tuple)
    state_counts: dict[str, int] = field(default_factory=dict)

    @property
    def confirmed_alerts(self) -> tuple[AlertResult, ...]:
        return tuple(alert for alert in self.alerts if alert.is_confirmed)

    @property
    def experimental_only(self) -> bool:
        return bool(self.alerts) and all(alert.experimental for alert in self.alerts)


def combine_alerts(
    alerts: Sequence[AlertResult],
    pond_id: str | None = None,
) -> AlertSummary:
    """Combine alerts using data-quality-first display precedence.

    Missing or unreliable data always outranks numeric states. An empty list
    returns MISSING_DATA because no condition can be confirmed.
    """
    items = tuple(alerts)
    counts = {state: 0 for state in ALERT_STATES}
    for alert in items:
        if alert.state not in counts:
            raise ValueError(f"Unknown alert state: {alert.state}")
        counts[alert.state] += 1

    if not items:
        overall = MISSING_DATA
    else:
        overall = max(items, key=lambda alert: STATE_PRIORITY[alert.state]).state

    return AlertSummary(
        pond_id=pond_id,
        overall_state=overall,
        alerts=items,
        state_counts=counts,
    )

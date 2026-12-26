"""Adapter: pond data → approved v1.0.0 envelope.

Reuses existing Track A data-access and QC logic (``app.alerts``,
``app.alerts.completeness``, ``app.api.v1.water_quality``).
Only ``historical_replay`` mode is produced. Missing/unusable readings emit
the contract status vocabulary (``available`` / ``missing`` / ``unreliable`` /
``unavailable``) without fabricating older values.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from fastapi import APIRouter, HTTPException

from app.alerts import PARAMETERS, get_verified_historical_pond_series
from app.alerts.completeness import (
    CanonicalRecordSnapshot,
    HistoricalVerificationError,
)
from app.alerts.data_quality import parse_timestamp
from app.api.v1.water_quality import _latest_value
from app.config import API_DIR
from app.schemas.pond_display_snapshot import (
    AlertPreview,
    DataContext,
    ForecastPreview,
    PondContext,
    PondDisplaySnapshot,
    Reading,
    Readings,
    ScenarioVisual,
    WeatherContext,
)
from app.schemas.water_quality import SERIES_DATASET_NAME

# API_DIR is apps/api; approved evidence paths are repository-root relative.
REPO_ROOT = API_DIR.parent.parent

# Contract unit labels (canonical IDs fixed by contract).
CONTRACT_UNITS = {
    "dissolved_oxygen_mg_l": "mg/L",
    "ph": "pH",
    "temperature_c": "°C",
}

# Safe source reference: non-sensitive human-readable label only.
# Never expose commit hashes, archive paths, local paths, proofs, or hashes.
SAFE_SOURCE_REFERENCE = "pinned-approved-historical-source"


def _contract_status(latest_status: str, qc_status: str | None) -> str:
    """Map the water-quality latest-value status to the contract vocabulary."""
    if latest_status == "usable":
        return "available"
    if latest_status == "no_reading":
        return "missing"
    # tie or unusable -> inspect QC
    if qc_status in ("WARNING", "FAIL"):
        return "unreliable"
    if qc_status == "NO_FLAG_RECORDED":
        # Source has no QC flag recorded; this is not "reliable" and not "missing".
        return "unavailable"
    if latest_status == "tie":
        # A tie means we cannot safely pick a single value; treat as unavailable.
        return "unavailable"
    return "unavailable"


def _qc_status_str(qc_status: str | None) -> str:
    if qc_status is None:
        return "UNKNOWN"
    # Preserve the source QC label as-is (including NO_FLAG_RECORDED).
    return qc_status


def _display_name(pond_id: str) -> str:
    # Deterministic, non-sensitive display name derived from pond id.
    return pond_id.replace("_", " ").upper()


def build_pond_display_snapshot(pond_id: str) -> PondDisplaySnapshot:
    """Return a validated ``PondDisplaySnapshot`` for *pond_id*."""

    if not isinstance(pond_id, str) or not pond_id.strip():
        raise HTTPException(status_code=422, detail="Invalid pond identifier.")
    pond_id = pond_id.strip()

    try:
        bundle = get_verified_historical_pond_series(REPO_ROOT, pond_id)
    except HistoricalVerificationError as exc:
        raise HTTPException(
            status_code=503,
            detail="Historical evidence is unavailable or could not be verified.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Historical evidence is unavailable or could not be verified.",
        ) from exc
    if bundle is None:
        raise HTTPException(status_code=404, detail="Pond not found.")

    records: tuple[CanonicalRecordSnapshot, ...] = bundle.records

    # recorded_at / replay_clock: newest valid timestamp in the series (original text).
    newest_ts: str | None = None
    for record in records:
        parsed = parse_timestamp(record.source_timestamp_text)
        if parsed is None:
            continue
        if newest_ts is None or parsed > parse_timestamp(newest_ts):  # type: ignore[arg-type]
            newest_ts = record.source_timestamp_text

    readings_map: dict[str, Reading] = {}
    for parameter in PARAMETERS:
        latest = _latest_value(records, parameter)
        reading_status = _contract_status(latest.status, latest.qc_status)
        # Preserve original observed timestamp; null when no reading/timestamp.
        observed_at = latest.timestamp

        # A value is only exposed when the status is available.
        value = latest.value if reading_status == "available" else None

        readings_map[parameter] = Reading(
            value=value,
            unit=CONTRACT_UNITS[parameter],
            status=reading_status,  # type: ignore[arg-type]
            observed_at=observed_at,
            depth_m=None,  # historical CSV has no depth column
            qc_status=_qc_status_str(latest.qc_status),
        )

    now_iso = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

    return PondDisplaySnapshot(
        contract_version="1.0.0",
        message_type="pond_display_snapshot",
        message_id=str(uuid4()),
        created_at=now_iso,
        pond=PondContext(
            pond_id=pond_id,
            display_name=_display_name(pond_id),
            species=None,
            life_stage=None,
            production_system=None,
        ),
        data_context=DataContext(
            mode="historical_replay",
            source_type="approved_historical_dataset",
            source_label=SERIES_DATASET_NAME,
            source_reference=SAFE_SOURCE_REFERENCE,
            recorded_at=newest_ts,
            replay_clock=newest_ts,
            is_confirmed=False,
            is_simulated=False,
            timezone_status="unverified",
        ),
        readings=Readings(
            dissolved_oxygen_mg_l=readings_map["dissolved_oxygen_mg_l"],
            ph=readings_map["ph"],
            temperature_c=readings_map["temperature_c"],
        ),
        weather_context=WeatherContext(
            status="not_requested",
            mode="not_available",
            provider=None,
            location_label=None,
            observed_at=None,
            forecast_for=None,
            air_temperature_c=None,
            rainfall_mm=None,
            condition_text=None,
            is_separate_from_pond_readings=True,
        ),
        # Optional sections: documented unavailable/inactive structures (Section 5).
        # No fabricated measurements, no A4.3 record/proof exposure.
        alert_preview=AlertPreview(
            status="not_available",
            evaluated_parameter=None,
            overall_preview_state="THRESHOLD_NOT_CONFIGURED",
            state_counts={
                "NORMAL": 0,
                "WARNING": 0,
                "CRITICAL": 0,
                "MISSING_DATA": 0,
                "UNRELIABLE_DATA": 0,
                "THRESHOLD_NOT_CONFIGURED": 0,
            },
            data_mode="historical_replay",
            is_confirmed=False,
            summary_only=True,
        ),
        forecast_preview=ForecastPreview(
            status="not_available",
            mode="experimental_forecast",
            parameter=None,
            value=None,
            unit=None,
            forecast_for=None,
            model_label=None,
            is_confirmed=False,
        ),
        scenario_visual=ScenarioVisual(
            status="inactive",
            category=None,
            visual_preset=None,
            label="SIMULATED",
            is_simulated=True,
            not_a_measurement=True,
        ),
    )


router = APIRouter(tags=["snapshot"])


@router.get(
    "/snapshot/pond-display/{pond_id}",
    response_model=PondDisplaySnapshot,
    summary="Produce a pond_display_snapshot envelope for a verified pond.",
)
def snapshot_endpoint(pond_id: str) -> PondDisplaySnapshot:
    return build_pond_display_snapshot(pond_id)

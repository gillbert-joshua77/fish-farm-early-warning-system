"""Read-only A4.3 historical alert preview route.

The route only accepts ``pond_id`` and ``parameter``. Records and the matching
signed proof come from one trusted verification pass through the public
accessor. The response is a summary only and never claims current conditions.
"""

from __future__ import annotations

from collections import Counter

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.alerts import (
    PARAMETERS,
    THRESHOLD_NOT_CONFIGURED,
    AlertResult,
    combine_alerts,
    evaluate_measured_records,
    get_verified_historical_pond_series,
)
from app.alerts.models import MODE_HISTORICAL_REPLAY
from app.alerts.thresholds import EMPTY_THRESHOLD_CONFIG
from app.config import API_DIR
from app.models.qc_rules import QC_FAIL, QC_NO_FLAG_RECORDED, QC_PASS, QC_WARNING
from app.schemas.alerts import HistoricalPreviewResponse, QCDataQualitySummary

router = APIRouter(tags=["alerts"])

# API_DIR is apps/api; approved evidence paths are repository-root relative.
REPO_ROOT = API_DIR.parent.parent

ALLOWED_QUERY_PARAMS = frozenset({"pond_id", "parameter"})
UNSUPPORTED_QUERY_DETAIL = "Unsupported query parameter."
UNSUPPORTED_PARAMETER_DETAIL = "Unsupported parameter."
INVALID_POND_DETAIL = "Invalid pond identifier."
UNKNOWN_POND_DETAIL = "Pond not found."
EVIDENCE_UNAVAILABLE_DETAIL = "Historical evidence is unavailable or could not be verified."

MISSING_QC_STATUS_LABEL = "MISSING"
KNOWN_QC_STATUS_LABELS = frozenset(
    {QC_PASS, QC_NO_FLAG_RECORDED, QC_WARNING, QC_FAIL}
)


def _reject_unknown_query_params(request: Request) -> None:
    """Refuse any client-supplied input outside the two contracted query keys."""
    query_counts = Counter(key for key, _ in request.query_params.multi_items())
    extra = set(query_counts) - ALLOWED_QUERY_PARAMS
    duplicated = any(
        key in ALLOWED_QUERY_PARAMS and count > 1
        for key, count in query_counts.items()
    )
    if extra or duplicated:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=UNSUPPORTED_QUERY_DETAIL,
        )


def _qc_summary(results: tuple[AlertResult, ...]) -> QCDataQualitySummary:
    """Aggregate QC labels and cautions already present in A4.2 results.

    Original status labels are counted verbatim, so NO_FLAG_RECORDED can never
    be represented as PASS. No new alert state or QC rule is introduced here.
    """
    status_counts: Counter[str] = Counter()
    notes: list[str] = []
    caution_records = 0
    for result in results:
        if result.qc_caution:
            caution_records += 1
        for _field, status_label, _raw_flag in result.qc_statuses:
            label = status_label if status_label else MISSING_QC_STATUS_LABEL
            status_counts[label] += 1
        for note in result.notes:
            if note not in notes:
                notes.append(note)
    unknown_count = sum(
        count
        for label, count in status_counts.items()
        if label not in KNOWN_QC_STATUS_LABELS
    )
    return QCDataQualitySummary(
        qc_status_counts=dict(sorted(status_counts.items())),
        no_flag_recorded_count=status_counts.get(QC_NO_FLAG_RECORDED, 0),
        warning_count=status_counts.get(QC_WARNING, 0),
        fail_count=status_counts.get(QC_FAIL, 0),
        pass_count=status_counts.get(QC_PASS, 0),
        missing_status_count=unknown_count,
        qc_caution_records=caution_records,
        data_quality_notes=notes,
    )


@router.get(
    "/alerts/historical-preview",
    response_model=HistoricalPreviewResponse,
    summary="Summarize verified historical alerts without claiming live conditions.",
)
def historical_preview(
    pond_id: str = Query(min_length=1, max_length=200),
    parameter: str = Query(min_length=1, max_length=100),
    _query_guard: None = Depends(_reject_unknown_query_params),
) -> HistoricalPreviewResponse:
    """Return a summary over the complete verified historical series."""
    if parameter not in PARAMETERS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=UNSUPPORTED_PARAMETER_DETAIL,
        )
    if not pond_id.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=INVALID_POND_DETAIL,
        )

    try:
        bundle = get_verified_historical_pond_series(REPO_ROOT, pond_id)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=EVIDENCE_UNAVAILABLE_DETAIL,
        ) from exc
    if bundle is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=UNKNOWN_POND_DETAIL,
        )

    try:
        # Fixed, server-side empty threshold config: no numeric thresholds are
        # approved. FWI reference ranges never trigger a numeric alert state.
        results = evaluate_measured_records(
            bundle.records,
            parameter,
            EMPTY_THRESHOLD_CONFIG,
            data_mode=MODE_HISTORICAL_REPLAY,
            completeness_proof=bundle.proof,
        )
        # Existing A4.2 aggregation semantics only: combine_alerts uses
        # STATE_PRIORITY and ALERT_STATES from app.alerts.models.
        summary = combine_alerts(results, pond_id=pond_id)
        qc_data = _qc_summary(results)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=EVIDENCE_UNAVAILABLE_DETAIL,
        ) from exc

    return HistoricalPreviewResponse(
        pond_id=pond_id,
        parameter=parameter,
        total_records_analysed=len(results),
        state_counts=summary.state_counts,
        overall_preview_state=summary.overall_state,
        qc_data_quality=qc_data,
        thresholds_status=THRESHOLD_NOT_CONFIGURED,  # type: ignore[arg-type]
    )

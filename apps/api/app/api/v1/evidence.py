"""A6-MVP-01 Insurance Evidence Log API.

Local evidence-organising endpoints. The store is separate from the protected
application database and never reads sensor, forecast, alert or weather data
automatically. Records are created explicitly by the user.
"""

from __future__ import annotations

from collections.abc import Callable

from fastapi import APIRouter, HTTPException, Query, Response, status
from fastapi.responses import HTMLResponse

from app.evidence.errors import (
    AttachmentTooLargeError,
    AttachmentValidationError,
    EvidenceAttachmentIntegrityError,
    EvidenceAttachmentNotFoundError,
    EvidenceAttachmentUnavailableError,
    EvidenceConfigError,
    EvidenceRecordNotFoundError,
    EvidenceStoreCorruptedError,
    EvidenceStoreError,
    EvidenceUnsupportedVersionError,
)
from app.evidence.export import render_export_html
from app.evidence.store import (
    MAX_ATTACHMENT_BYTES,
    add_amendment,
    add_attachment,
    build_export,
    create_record,
    declare_missing_attachment,
    get_record,
    list_records,
    read_attachment,
)
from app.evidence.validation import content_disposition_attachment
from app.schemas.evidence import (
    Amendment,
    AmendmentCreate,
    Attachment,
    AttachmentMissingRequest,
    AttachmentUploadRequest,
    EvidenceExport,
    EvidenceListResponse,
    EvidenceRecordCreate,
    EvidenceRecordDetail,
)

router = APIRouter(tags=["evidence"])

ACTIVE_MEDIA_TYPES = frozenset(
    {"text/html", "application/xhtml+xml", "image/svg+xml"}
)


def _http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, EvidenceConfigError):
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Evidence store is not safely configured.",
        )
    if isinstance(exc, EvidenceUnsupportedVersionError):
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Evidence store version is not supported.",
        )
    if isinstance(exc, EvidenceStoreCorruptedError):
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Evidence store is unavailable or corrupted.",
        )
    if isinstance(exc, EvidenceStoreError):
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Evidence store is unavailable.",
        )
    if isinstance(exc, EvidenceRecordNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Evidence record not found.",
        )
    if isinstance(exc, EvidenceAttachmentNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Evidence attachment not found.",
        )
    if isinstance(exc, EvidenceAttachmentUnavailableError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attachment is not available.",
        )
    if isinstance(exc, EvidenceAttachmentIntegrityError):
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Attachment integrity check failed.",
        )
    if isinstance(exc, AttachmentTooLargeError):
        return HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=str(exc)
            or f"Attachment exceeds the maximum size of {MAX_ATTACHMENT_BYTES} bytes.",
        )
    if isinstance(exc, (AttachmentValidationError, ValueError)):
        return HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc) or "Invalid evidence request.",
        )
    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Evidence request failed.",
    )


def _run[T](action: Callable[[], T]) -> T:
    try:
        return action()
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 - mapped to safe HTTP errors
        raise _http_error(exc) from exc


@router.post(
    "/evidence/records",
    response_model=EvidenceRecordDetail,
    status_code=status.HTTP_201_CREATED,
    summary="Create an explicit evidence record for a pond.",
)
def create_evidence_record(request: EvidenceRecordCreate) -> EvidenceRecordDetail:
    return _run(lambda: create_record(request))


@router.get(
    "/evidence/records",
    response_model=EvidenceListResponse,
    summary="List evidence records for one pond in chronological event order.",
)
def list_evidence_records(
    pond_id: str = Query(min_length=1, max_length=64),
    from_timestamp: str | None = Query(default=None, max_length=64),
    to_timestamp: str | None = Query(default=None, max_length=64),
) -> EvidenceListResponse:
    return _run(lambda: list_records(pond_id, from_timestamp, to_timestamp))


@router.get(
    "/evidence/records/{evidence_id}",
    response_model=EvidenceRecordDetail,
    summary="Read one evidence record with amendments and attachment status.",
)
def read_evidence_record(evidence_id: str) -> EvidenceRecordDetail:
    return _run(lambda: get_record(evidence_id))


@router.post(
    "/evidence/records/{evidence_id}/amendments",
    response_model=Amendment,
    status_code=status.HTTP_201_CREATED,
    summary="Append a correction linked to an original evidence record.",
)
def amend_evidence_record(
    evidence_id: str, request: AmendmentCreate
) -> Amendment:
    return _run(lambda: add_amendment(evidence_id, request))


@router.post(
    "/evidence/records/{evidence_id}/attachments",
    response_model=Attachment,
    status_code=status.HTTP_201_CREATED,
    summary="Copy a user-selected attachment into the local evidence store.",
)
def upload_evidence_attachment(
    evidence_id: str, request: AttachmentUploadRequest
) -> Attachment:
    return _run(lambda: add_attachment(evidence_id, request))


@router.post(
    "/evidence/records/{evidence_id}/attachments/missing",
    response_model=Attachment,
    status_code=status.HTTP_201_CREATED,
    summary="Declare a missing attachment without inventing file content.",
)
def declare_evidence_attachment_missing(
    evidence_id: str, request: AttachmentMissingRequest
) -> Attachment:
    return _run(lambda: declare_missing_attachment(evidence_id, request))


@router.get(
    "/evidence/records/{evidence_id}/attachments/{attachment_id}",
    response_class=Response,
    summary="Download one stored attachment after verifying its SHA-256.",
)
def download_evidence_attachment(evidence_id: str, attachment_id: str) -> Response:
    def build() -> Response:
        stored, data = read_attachment(evidence_id, attachment_id)
        media_type = stored.media_type or "application/octet-stream"
        if media_type in ACTIVE_MEDIA_TYPES:
            media_type = "application/octet-stream"
        headers = {
            "Content-Disposition": content_disposition_attachment(
                stored.original_filename
            ),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        }
        return Response(content=data, media_type=media_type, headers=headers)

    return _run(build)


@router.get(
    "/evidence/export/json",
    response_model=EvidenceExport,
    summary="Export a pond evidence report as machine-readable JSON.",
)
def export_evidence_json(
    pond_id: str = Query(min_length=1, max_length=64),
    from_timestamp: str | None = Query(default=None, max_length=64),
    to_timestamp: str | None = Query(default=None, max_length=64),
) -> EvidenceExport:
    return _run(lambda: build_export(pond_id, from_timestamp, to_timestamp))


@router.get(
    "/evidence/export/html",
    response_class=HTMLResponse,
    summary="Export a pond evidence report as printable HTML.",
)
def export_evidence_html(
    pond_id: str = Query(min_length=1, max_length=64),
    from_timestamp: str | None = Query(default=None, max_length=64),
    to_timestamp: str | None = Query(default=None, max_length=64),
) -> Response:
    def build() -> Response:
        report = build_export(pond_id, from_timestamp, to_timestamp)
        return HTMLResponse(content=render_export_html(report))

    return _run(build)


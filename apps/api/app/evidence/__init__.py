"""A6-MVP-01 local Insurance Evidence Log.

This package stores user-created evidence records in an independent, versioned,
append-only JSONL store outside the repository and outside the protected
application database. It is an evidence-organising system only. It is not an
insurance approval, eligibility or claim-settlement system.
"""

from app.evidence.errors import (
    AttachmentTooLargeError,
    AttachmentValidationError,
    EvidenceConfigError,
    EvidenceRecordNotFoundError,
    EvidenceStoreCorruptedError,
    EvidenceStoreError,
    EvidenceUnsupportedVersionError,
)

__all__ = [
    "AttachmentTooLargeError",
    "AttachmentValidationError",
    "EvidenceConfigError",
    "EvidenceRecordNotFoundError",
    "EvidenceStoreCorruptedError",
    "EvidenceStoreError",
    "EvidenceUnsupportedVersionError",
]

"""Errors for the local evidence store."""

from __future__ import annotations


class EvidenceConfigError(ValueError):
    """Raised when the configured evidence directory is missing or unsafe."""


class EvidenceStoreError(RuntimeError):
    """Base class for evidence store read/write failures."""


class EvidenceStoreCorruptedError(EvidenceStoreError):
    """Raised when stored evidence cannot be read without risking data loss."""


class EvidenceUnsupportedVersionError(EvidenceStoreError):
    """Raised when the store or event version is not supported by this build."""


class EvidenceRecordNotFoundError(LookupError):
    """Raised when a requested evidence record does not exist."""


class EvidenceAttachmentNotFoundError(LookupError):
    """Raised when an attachment does not belong to the requested record."""


class EvidenceAttachmentUnavailableError(LookupError):
    """Raised when an attachment file is declared missing or absent on disk."""


class EvidenceAttachmentIntegrityError(RuntimeError):
    """Raised when an attachment file hash does not match stored metadata."""


class AttachmentValidationError(ValueError):
    """Raised when an attachment request is invalid or unsafe."""


class AttachmentTooLargeError(AttachmentValidationError):
    """Raised when an attachment exceeds the configured size limit."""

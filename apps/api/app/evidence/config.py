"""Evidence store location and safety guards.

The evidence store lives outside the repository, by default at
``%LOCALAPPDATA%\\FINORA\\evidence-log``. Tests isolate it with
``FINORA_EVIDENCE_DIR``. The protected application database and the repository
itself are always refused.
"""

from __future__ import annotations

import os
from pathlib import Path

from app.config import API_DIR
from app.db import PROTECTED_A1_DB_PATH, is_path_within, is_same_path
from app.evidence.errors import EvidenceConfigError

EVIDENCE_DIR_ENV = "FINORA_EVIDENCE_DIR"
REPO_ROOT = API_DIR.parent.parent


def default_evidence_dir() -> Path:
    local_app_data = os.environ.get("LOCALAPPDATA")
    base = Path(local_app_data) if local_app_data else (Path.home() / ".finora")
    return (base / "FINORA" / "evidence-log").resolve(strict=False)


def resolve_evidence_dir() -> Path:
    """Return the canonical evidence directory or raise a config error."""
    raw = (os.environ.get(EVIDENCE_DIR_ENV) or "").strip()
    if not raw:
        candidate = default_evidence_dir()
    else:
        if "\x00" in raw:
            raise EvidenceConfigError("Evidence directory path contains a NUL byte.")
        try:
            candidate = Path(raw).expanduser().resolve(strict=False)
        except (OSError, ValueError) as exc:
            raise EvidenceConfigError("Evidence directory path is invalid.") from exc

    if candidate.exists() and not candidate.is_dir():
        raise EvidenceConfigError("Evidence store path is not a directory.")
    if is_same_path(candidate, PROTECTED_A1_DB_PATH) or is_path_within(
        candidate, PROTECTED_A1_DB_PATH
    ):
        raise EvidenceConfigError("Evidence directory must not be the protected database.")
    if is_same_path(candidate, REPO_ROOT) or is_path_within(candidate, REPO_ROOT):
        raise EvidenceConfigError(
            "Evidence directory must be outside the repository. "
            f"Set {EVIDENCE_DIR_ENV} to a local directory outside the project."
        )
    return candidate

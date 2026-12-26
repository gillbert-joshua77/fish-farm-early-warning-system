"""Regression check for evidence test settings-cache isolation.

This module is collected after ``test_evidence_api.py`` and before
``test_health.py``. The initial settings are captured during collection, before
any test runs. The test proves that the evidence tests restore the pinned
disposable database settings for later test modules.
"""

from __future__ import annotations

import os
from pathlib import Path

from app.config import get_settings
from app.db import PROTECTED_A1_DB_PATH, is_path_within, is_same_path, resolve_sqlite_target

REPO_ROOT = Path(__file__).resolve().parents[3]
INITIAL_DATABASE_URL = get_settings().database_url


def test_settings_cache_after_evidence_tests_stays_pinned() -> None:
    settings = get_settings()
    assert INITIAL_DATABASE_URL is not None
    assert settings.database_url == INITIAL_DATABASE_URL
    target = resolve_sqlite_target(settings.database_url)
    assert not is_path_within(target.path, REPO_ROOT)
    assert not is_same_path(target.path, PROTECTED_A1_DB_PATH)
    assert is_path_within(target.path, Path(os.environ["FINORA_TEST_DB_ROOT"]))

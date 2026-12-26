"""A3.3 baseline forecasting package.

This package contains deterministic eligibility checks, chronological split
helpers, persistence/trend baselines, evaluation helpers, and the validation-only
experiment runner. It reads prepared JSONL evidence only and never connects to a
database.
"""

from __future__ import annotations

__all__ = [
    "eligibility",
    "splits",
    "baselines",
    "evaluation",
    "experiment",
]

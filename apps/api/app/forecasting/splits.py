"""Chronological split rules for A3.3 forecasting experiments.

All timestamps are naive source-clock datetime values. No UTC conversion is
performed. Samples are assigned by target timestamp, and samples whose origin and
target fall in different splits are purged.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

SPLIT_TRAIN = "train"
SPLIT_VALIDATION = "validation"
SPLIT_TEST = "test"
SPLIT_ORDER: tuple[str, ...] = (SPLIT_TRAIN, SPLIT_VALIDATION, SPLIT_TEST)

TRAIN_START: datetime | None = None
TRAIN_END: datetime = datetime(2026, 1, 12, 0, 0, 0)

VALIDATION_START: datetime = datetime(2026, 1, 12, 0, 0, 0)
VALIDATION_END: datetime = datetime(2026, 1, 22, 0, 0, 0)

TEST_START: datetime = datetime(2026, 1, 22, 0, 0, 0)
TEST_END: datetime | None = None

SPLIT_BOUNDS: dict[str, tuple[datetime | None, datetime | None]] = {
    SPLIT_TRAIN: (TRAIN_START, TRAIN_END),
    SPLIT_VALIDATION: (VALIDATION_START, VALIDATION_END),
    SPLIT_TEST: (TEST_START, TEST_END),
}


@dataclass(frozen=True)
class SplitAssignment:
    assigned_split: str
    origin_split: str
    purged: bool
    crossing_boundary: bool


def split_for_timestamp(timestamp: datetime) -> str:
    """Return the split that owns a timestamp using exact source-clock text."""
    if timestamp < VALIDATION_START:
        return SPLIT_TRAIN
    if timestamp < TEST_START:
        return SPLIT_VALIDATION
    return SPLIT_TEST


def split_bounds(split: str) -> tuple[datetime | None, datetime | None]:
    """Return the inclusive-start, exclusive-end bounds for a split."""
    if split not in SPLIT_BOUNDS:
        raise ValueError(f"Unknown split: {split}")
    return SPLIT_BOUNDS[split]


def assign_sample_split(origin_timestamp: datetime, target_timestamp: datetime) -> SplitAssignment:
    """Assign a sample by target timestamp and mark cross-boundary samples for purge."""
    if target_timestamp < origin_timestamp:
        raise ValueError("Target timestamp must not be before origin timestamp")
    origin_split = split_for_timestamp(origin_timestamp)
    target_split = split_for_timestamp(target_timestamp)
    crossing = origin_split != target_split
    return SplitAssignment(
        assigned_split=target_split,
        origin_split=origin_split,
        purged=crossing,
        crossing_boundary=crossing,
    )


def purge_cross_boundary_samples(
    origin_timestamp: datetime,
    target_timestamp: datetime,
) -> bool:
    """Return True when a sample must be purged because it crosses a split boundary."""
    return assign_sample_split(origin_timestamp, target_timestamp).purged

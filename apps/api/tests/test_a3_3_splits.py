"""Focused A3.3 chronological split and boundary purge tests."""

from __future__ import annotations

from datetime import datetime

import pytest

from app.forecasting.splits import (
    SPLIT_TEST,
    SPLIT_TRAIN,
    SPLIT_VALIDATION,
    assign_sample_split,
    purge_cross_boundary_samples,
    split_bounds,
    split_for_timestamp,
)


def test_exact_split_boundaries_use_source_clock() -> None:
    assert split_for_timestamp(datetime(2026, 1, 11, 23, 59, 59)) == SPLIT_TRAIN
    assert split_for_timestamp(datetime(2026, 1, 12, 0, 0, 0)) == SPLIT_VALIDATION
    assert split_for_timestamp(datetime(2026, 1, 21, 23, 59, 59)) == SPLIT_VALIDATION
    assert split_for_timestamp(datetime(2026, 1, 22, 0, 0, 0)) == SPLIT_TEST
    assert split_bounds(SPLIT_TRAIN) == (None, datetime(2026, 1, 12, 0, 0, 0))
    assert split_bounds(SPLIT_VALIDATION) == (
        datetime(2026, 1, 12, 0, 0, 0),
        datetime(2026, 1, 22, 0, 0, 0),
    )
    assert split_bounds(SPLIT_TEST) == (datetime(2026, 1, 22, 0, 0, 0), None)


def test_samples_are_assigned_by_target_and_cross_boundary_samples_are_purged() -> None:
    same_train = assign_sample_split(
        datetime(2026, 1, 11, 11, 0, 0),
        datetime(2026, 1, 11, 23, 0, 0),
    )
    assert same_train.assigned_split == SPLIT_TRAIN
    assert same_train.purged is False

    train_to_validation = assign_sample_split(
        datetime(2026, 1, 11, 13, 0, 0),
        datetime(2026, 1, 12, 1, 0, 0),
    )
    assert train_to_validation.assigned_split == SPLIT_VALIDATION
    assert train_to_validation.purged is True
    assert train_to_validation.crossing_boundary is True
    assert purge_cross_boundary_samples(
        datetime(2026, 1, 11, 13, 0, 0),
        datetime(2026, 1, 12, 1, 0, 0),
    )

    same_validation = assign_sample_split(
        datetime(2026, 1, 12, 0, 0, 0),
        datetime(2026, 1, 12, 12, 0, 0),
    )
    assert same_validation.assigned_split == SPLIT_VALIDATION
    assert same_validation.purged is False

    validation_to_test = assign_sample_split(
        datetime(2026, 1, 21, 13, 0, 0),
        datetime(2026, 1, 22, 1, 0, 0),
    )
    assert validation_to_test.assigned_split == SPLIT_TEST
    assert validation_to_test.purged is True

    exact_test_start = assign_sample_split(
        datetime(2026, 1, 22, 0, 0, 0),
        datetime(2026, 1, 22, 12, 0, 0),
    )
    assert exact_test_start.assigned_split == SPLIT_TEST
    assert exact_test_start.purged is False


def test_backwards_target_is_rejected() -> None:
    with pytest.raises(ValueError, match="must not be before origin"):
        assign_sample_split(
            datetime(2026, 1, 12, 12, 0, 0),
            datetime(2026, 1, 12, 0, 0, 0),
        )

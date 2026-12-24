"""Isolated live-demo schema.

These tables live only in the dedicated live demo database configured with
``FINORA_LIVE_DATABASE_URL``. They are intentionally absent from the historical
A2 schema and are never created in the protected A1 database.
"""

from __future__ import annotations

from sqlalchemy import Boolean, Float, Index, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class LiveBase(DeclarativeBase):
    """Separate base for isolated live-demo schema."""


class LivePondReading(LiveBase):
    """One normalized reading from the demo (or future hardware) stream.

    ``event_id`` is the primary key, so a repeated event cannot be stored
    twice. Missing and unreliable values stay NULL with their quality state;
    a valid zero is stored as ``0.0``.
    """

    __tablename__ = "live_pond_reading"

    event_id: Mapped[str] = mapped_column(String(200), primary_key=True)
    pond_id: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(120), nullable=False)
    source_mode: Mapped[str] = mapped_column(String(60), nullable=False)
    source_label: Mapped[str] = mapped_column(String(200), nullable=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    observed_at: Mapped[str] = mapped_column(String(40), nullable=False)
    ingested_at: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    dissolved_oxygen_mg_l: Mapped[float | None] = mapped_column(Float, nullable=True)
    do_unit: Mapped[str] = mapped_column(String(20), nullable=False)
    do_quality: Mapped[str] = mapped_column(String(20), nullable=False)
    do_reason: Mapped[str | None] = mapped_column(String(400), nullable=True)
    ph: Mapped[float | None] = mapped_column(Float, nullable=True)
    ph_unit: Mapped[str] = mapped_column(String(20), nullable=False)
    ph_quality: Mapped[str] = mapped_column(String(20), nullable=False)
    ph_reason: Mapped[str | None] = mapped_column(String(400), nullable=True)
    temperature_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    temperature_unit: Mapped[str] = mapped_column(String(20), nullable=False)
    temperature_quality: Mapped[str] = mapped_column(String(20), nullable=False)
    temperature_reason: Mapped[str | None] = mapped_column(String(400), nullable=True)

    __table_args__ = (
        Index("ix_live_pond_reading_pond_observed", "pond_id", "observed_at"),
    )

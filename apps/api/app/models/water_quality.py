"""ORM models for A2.2 water-quality domain tables."""

from __future__ import annotations

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base

QC_STATUSES = ("PASS", "WARNING", "FAIL", "NO_FLAG_RECORDED")
QC_STATUS_CHECK = "qc_status IN ('PASS','WARNING','FAIL','NO_FLAG_RECORDED')"
TIMESTAMP_TIMEZONE_STATUSES = ("unverified",)
DATA_MODES = ("historical_replay",)
QC_STATUS_SQL = "('PASS','WARNING','FAIL','NO_FLAG_RECORDED')"


class Pond(Base):
    __tablename__ = "ponds"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, nullable=False)
    source_pond_id: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    display_name: Mapped[str | None] = mapped_column(Text, nullable=True)

    water_quality_readings: Mapped[list[WaterQualityReading]] = relationship(
        back_populates="pond",
        passive_deletes=True,
    )

    def __repr__(self) -> str:
        return f"Pond(id={self.id!r}, source_pond_id={self.source_pond_id!r})"


class WaterQualityReading(Base):
    __tablename__ = "water_quality_readings"
    __table_args__ = (
        UniqueConstraint(
            "dataset_snapshot_sha256",
            "source_file_name",
            "source_row_number",
            name="uq_wqr_source_row_identity",
        ),
        CheckConstraint("source_row_number > 0", name="ck_wqr_source_row_number_positive"),
        CheckConstraint(
            "length(dataset_snapshot_sha256) = 64 AND lower(dataset_snapshot_sha256) "
            "NOT GLOB '*[^0-9a-f]*'",
            name="ck_wqr_dataset_snapshot_sha256_hex64",
        ),
        CheckConstraint(
            "length(source_file_sha256) = 64 AND lower(source_file_sha256) "
            "NOT GLOB '*[^0-9a-f]*'",
            name="ck_wqr_source_file_sha256_hex64",
        ),
        CheckConstraint(
            f"qc_datetime_status IN {QC_STATUS_SQL}",
            name="ck_wqr_qc_datetime_status",
        ),
        CheckConstraint(f"qc_do_status IN {QC_STATUS_SQL}", name="ck_wqr_qc_do_status"),
        CheckConstraint(f"qc_ph_status IN {QC_STATUS_SQL}", name="ck_wqr_qc_ph_status"),
        CheckConstraint(
            f"source_qc_status IN {QC_STATUS_SQL}",
            name="ck_wqr_source_qc_status",
        ),
        CheckConstraint(
            "timestamp_timezone_status IN ('unverified')",
            name="ck_wqr_timestamp_timezone_status",
        ),
        CheckConstraint(
            "data_mode IN ('historical_replay')",
            name="ck_wqr_data_mode",
        ),
        CheckConstraint(
            "(qc_datetime_status IN ('PASS','NO_FLAG_RECORDED') OR "
            "(qc_datetime_reason IS NOT NULL AND length(trim(qc_datetime_reason)) > 0))",
            name="ck_wqr_qc_datetime_reason_required",
        ),
        CheckConstraint(
            "(qc_do_status IN ('PASS','NO_FLAG_RECORDED') OR "
            "(qc_do_reason IS NOT NULL AND length(trim(qc_do_reason)) > 0))",
            name="ck_wqr_qc_do_reason_required",
        ),
        CheckConstraint(
            "(qc_ph_status IN ('PASS','NO_FLAG_RECORDED') OR "
            "(qc_ph_reason IS NOT NULL AND length(trim(qc_ph_reason)) > 0))",
            name="ck_wqr_qc_ph_reason_required",
        ),
        CheckConstraint(
            "(source_qc_status IN ('PASS','NO_FLAG_RECORDED') OR "
            "(source_qc_reason IS NOT NULL AND length(trim(source_qc_reason)) > 0))",
            name="ck_wqr_source_qc_reason_required",
        ),
        Index("ix_wqr_source_row_identity", "dataset_snapshot_sha256", "source_file_name", "source_row_number"),
        Index("ix_wqr_pond_id", "pond_id"),
        Index("ix_wqr_pond_timestamp_text", "pond_id", "source_timestamp_text"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, nullable=False)
    pond_id: Mapped[int] = mapped_column(
        ForeignKey("ponds.id", ondelete="RESTRICT"),
        nullable=False,
    )
    dataset_snapshot_sha256: Mapped[str] = mapped_column(Text, nullable=False)
    source_file_name: Mapped[str] = mapped_column(Text, nullable=False)
    source_file_sha256: Mapped[str] = mapped_column(Text, nullable=False)
    source_row_number: Mapped[int] = mapped_column(Integer, nullable=False)
    source_timestamp_text: Mapped[str] = mapped_column(Text, nullable=False)
    source_timezone_label: Mapped[str | None] = mapped_column(Text, nullable=True)
    timestamp_timezone_status: Mapped[str] = mapped_column(Text, nullable=False)
    dissolved_oxygen_mg_l: Mapped[object | None] = mapped_column(Numeric(asdecimal=True), nullable=True)
    ph: Mapped[object | None] = mapped_column(Numeric(asdecimal=True), nullable=True)
    temperature_c: Mapped[object | None] = mapped_column(Numeric(asdecimal=True), nullable=True)
    qc_flag_datetime_raw: Mapped[str | None] = mapped_column(Text, nullable=True)
    qc_flag_do_raw: Mapped[str | None] = mapped_column(Text, nullable=True)
    qc_flag_ph_raw: Mapped[str | None] = mapped_column(Text, nullable=True)
    qc_datetime_status: Mapped[str] = mapped_column(Text, nullable=False)
    qc_datetime_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    qc_do_status: Mapped[str] = mapped_column(Text, nullable=False)
    qc_do_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    qc_ph_status: Mapped[str] = mapped_column(Text, nullable=False)
    qc_ph_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_qc_status: Mapped[str] = mapped_column(Text, nullable=False)
    source_qc_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    derived_quality_flags_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    data_mode: Mapped[str] = mapped_column(Text, nullable=False)
    imported_at_utc: Mapped[str] = mapped_column(Text, nullable=False)

    pond: Mapped[Pond] = relationship(back_populates="water_quality_readings")

    def __repr__(self) -> str:
        return (
            "WaterQualityReading("
            f"id={self.id!r}, pond_id={self.pond_id!r}, "
            f"source_file_name={self.source_file_name!r}, source_row_number={self.source_row_number!r})"
        )

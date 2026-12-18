"""create ponds and water_quality_readings tables

Revision ID: 20261215_a22_001
Revises:
Create Date: 2026-12-15 00:00:00
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20261215_a22_001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ponds",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("source_pond_id", sa.String(), nullable=False),
        sa.Column("display_name", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_ponds"),
        sa.UniqueConstraint("source_pond_id", name="uq_ponds_source_pond_id"),
    )

    op.create_table(
        "water_quality_readings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("pond_id", sa.Integer(), nullable=False),
        sa.Column("dataset_snapshot_sha256", sa.Text(), nullable=False),
        sa.Column("source_file_name", sa.Text(), nullable=False),
        sa.Column("source_file_sha256", sa.Text(), nullable=False),
        sa.Column("source_row_number", sa.Integer(), nullable=False),
        sa.Column("source_timestamp_text", sa.Text(), nullable=False),
        sa.Column("source_timezone_label", sa.Text(), nullable=True),
        sa.Column("timestamp_timezone_status", sa.Text(), nullable=False),
        sa.Column("dissolved_oxygen_mg_l", sa.Numeric(), nullable=True),
        sa.Column("ph", sa.Numeric(), nullable=True),
        sa.Column("temperature_c", sa.Numeric(), nullable=True),
        sa.Column("qc_flag_datetime_raw", sa.Text(), nullable=True),
        sa.Column("qc_flag_do_raw", sa.Text(), nullable=True),
        sa.Column("qc_flag_ph_raw", sa.Text(), nullable=True),
        sa.Column("qc_datetime_status", sa.Text(), nullable=False),
        sa.Column("qc_datetime_reason", sa.Text(), nullable=True),
        sa.Column("qc_do_status", sa.Text(), nullable=False),
        sa.Column("qc_do_reason", sa.Text(), nullable=True),
        sa.Column("qc_ph_status", sa.Text(), nullable=False),
        sa.Column("qc_ph_reason", sa.Text(), nullable=True),
        sa.Column("source_qc_status", sa.Text(), nullable=False),
        sa.Column("source_qc_reason", sa.Text(), nullable=True),
        sa.Column("derived_quality_flags_json", sa.Text(), nullable=True),
        sa.Column("data_mode", sa.Text(), nullable=False),
        sa.Column("imported_at_utc", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_water_quality_readings"),
        sa.ForeignKeyConstraint(
            ["pond_id"],
            ["ponds.id"],
            name="fk_water_quality_readings_pond_id_ponds",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "dataset_snapshot_sha256",
            "source_file_name",
            "source_row_number",
            name="uq_wqr_source_row_identity",
        ),
        sa.CheckConstraint("source_row_number > 0", name="ck_wqr_source_row_number_positive"),
        sa.CheckConstraint(
            "length(dataset_snapshot_sha256) = 64 AND lower(dataset_snapshot_sha256) NOT GLOB '*[^0-9a-f]*'",
            name="ck_wqr_dataset_snapshot_sha256_hex64",
        ),
        sa.CheckConstraint(
            "length(source_file_sha256) = 64 AND lower(source_file_sha256) NOT GLOB '*[^0-9a-f]*'",
            name="ck_wqr_source_file_sha256_hex64",
        ),
        sa.CheckConstraint(
            "qc_datetime_status IN ('PASS','WARNING','FAIL','NO_FLAG_RECORDED')",
            name="ck_wqr_qc_datetime_status",
        ),
        sa.CheckConstraint(
            "qc_do_status IN ('PASS','WARNING','FAIL','NO_FLAG_RECORDED')",
            name="ck_wqr_qc_do_status",
        ),
        sa.CheckConstraint(
            "qc_ph_status IN ('PASS','WARNING','FAIL','NO_FLAG_RECORDED')",
            name="ck_wqr_qc_ph_status",
        ),
        sa.CheckConstraint(
            "source_qc_status IN ('PASS','WARNING','FAIL','NO_FLAG_RECORDED')",
            name="ck_wqr_source_qc_status",
        ),
        sa.CheckConstraint(
            "timestamp_timezone_status IN ('unverified')",
            name="ck_wqr_timestamp_timezone_status",
        ),
        sa.CheckConstraint("data_mode IN ('historical_replay')", name="ck_wqr_data_mode"),
        sa.CheckConstraint(
            "(qc_datetime_status IN ('PASS','NO_FLAG_RECORDED') OR (qc_datetime_reason IS NOT NULL AND length(trim(qc_datetime_reason)) > 0))",
            name="ck_wqr_qc_datetime_reason_required",
        ),
        sa.CheckConstraint(
            "(qc_do_status IN ('PASS','NO_FLAG_RECORDED') OR (qc_do_reason IS NOT NULL AND length(trim(qc_do_reason)) > 0))",
            name="ck_wqr_qc_do_reason_required",
        ),
        sa.CheckConstraint(
            "(qc_ph_status IN ('PASS','NO_FLAG_RECORDED') OR (qc_ph_reason IS NOT NULL AND length(trim(qc_ph_reason)) > 0))",
            name="ck_wqr_qc_ph_reason_required",
        ),
        sa.CheckConstraint(
            "(source_qc_status IN ('PASS','NO_FLAG_RECORDED') OR (source_qc_reason IS NOT NULL AND length(trim(source_qc_reason)) > 0))",
            name="ck_wqr_source_qc_reason_required",
        ),
    )
    op.create_index("ix_wqr_source_row_identity", "water_quality_readings", ["dataset_snapshot_sha256", "source_file_name", "source_row_number"], unique=False)
    op.create_index("ix_wqr_pond_id", "water_quality_readings", ["pond_id"], unique=False)
    op.create_index("ix_wqr_pond_timestamp_text", "water_quality_readings", ["pond_id", "source_timestamp_text"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_wqr_pond_timestamp_text", table_name="water_quality_readings")
    op.drop_index("ix_wqr_pond_id", table_name="water_quality_readings")
    op.drop_index("ix_wqr_source_row_identity", table_name="water_quality_readings")
    op.drop_table("water_quality_readings")
    op.drop_table("ponds")

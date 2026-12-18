"""A2.2 schema/QC foundation tests.

All tests use disposable temporary SQLite databases. The protected A1 database
(apps/api/var/fishfarm.db) must never be used.
"""

from __future__ import annotations

import sqlite3
from decimal import Decimal
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.exc import IntegrityError

from alembic import command
from app.db import PROTECTED_A1_DB_PATH, assert_not_protected_a1_database
from app.models import Base, WaterQualityReading
from app.models.qc_rules import (
    QC_FAIL,
    QC_NO_FLAG_RECORDED,
    QC_PASS,
    QC_WARNING,
    UNMAPPED_FLAG_REASON,
    aggregate_row_qc,
    aggregate_statuses,
    evaluate_measurement_qc,
    is_eligible_latest_measurement,
    split_flags,
)

API_DIR = Path(__file__).resolve().parents[1]
MIGRATION_REV = "20261215_a22_001"


def _db_url(db_path: Path) -> str:
    return f"sqlite:///{db_path.as_posix()}"


def _make_engine(db_path: Path):
    url = _db_url(db_path)
    assert_not_protected_a1_database(url)
    engine = create_engine(url)

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_connection, _connection_record):  # noqa: ANN001
        cur = dbapi_connection.cursor()
        try:
            cur.execute("PRAGMA foreign_keys=ON")
        finally:
            cur.close()

    return engine


def _create_schema(db_path: Path):
    engine = _make_engine(db_path)
    Base.metadata.create_all(engine)
    return engine


def _alembic_config(db_path: Path) -> Config:
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", _db_url(db_path))
    return cfg


def _base_row_kwargs(pond_id: int = 1, **overrides):
    row = {
        "pond_id": pond_id,
        "dataset_snapshot_sha256": "a" * 64,
        "source_file_name": "ara2_0677080b.csv",
        "source_file_sha256": "b" * 64,
        "source_row_number": 1,
        "source_timestamp_text": "2025-12-14 02:15:00",
        "source_timezone_label": "IST",
        "timestamp_timezone_status": "unverified",
        "dissolved_oxygen_mg_l": Decimal("5.69"),
        "ph": Decimal("8.53"),
        "temperature_c": Decimal("25.2"),
        "qc_flag_datetime_raw": None,
        "qc_flag_do_raw": None,
        "qc_flag_ph_raw": None,
        "qc_datetime_status": QC_NO_FLAG_RECORDED,
        "qc_datetime_reason": None,
        "qc_do_status": QC_NO_FLAG_RECORDED,
        "qc_do_reason": None,
        "qc_ph_status": QC_NO_FLAG_RECORDED,
        "qc_ph_reason": None,
        "source_qc_status": QC_NO_FLAG_RECORDED,
        "source_qc_reason": None,
        "derived_quality_flags_json": None,
        "data_mode": "historical_replay",
        "imported_at_utc": "2026-12-15T00:00:00Z",
    }
    row.update(overrides)
    return row


def _insert_pond(conn, source_pond_id: str = "ara2_0677080b", display_name=None) -> int:
    result = conn.execute(
        text("INSERT INTO ponds (source_pond_id, display_name) VALUES (:sid, :dn)"),
        {"sid": source_pond_id, "dn": display_name},
    )
    return int(result.lastrowid)


def _insert_reading(conn, **kwargs) -> None:
    cols = list(kwargs.keys())
    placeholders = ", ".join(f":{c}" for c in cols)
    sql = f"INSERT INTO water_quality_readings ({', '.join(cols)}) VALUES ({placeholders})"
    # sqlite3 DBAPI does not accept Decimal objects; stringify for raw-SQL tests.
    params = {k: (str(v) if isinstance(v, Decimal) else v) for k, v in kwargs.items()}
    conn.execute(text(sql), params)


def test_protected_a1_db_guard_rejects_protected_path() -> None:
    with pytest.raises(RuntimeError, match="protected A1 database"):
        assert_not_protected_a1_database(_db_url(PROTECTED_A1_DB_PATH))
    # Sanity: a temp path is allowed.
    assert_not_protected_a1_database("sqlite:///C:/tmp/disposable.db")


def test_schema_has_exact_two_domain_tables_and_columns(tmp_path: Path) -> None:
    db = tmp_path / "schema.db"
    engine = _create_schema(db)
    insp = inspect(engine)

    assert sorted(insp.get_table_names()) == ["ponds", "water_quality_readings"]

    pond_cols = {c["name"]: c for c in insp.get_columns("ponds")}
    assert set(pond_cols.keys()) == {"id", "source_pond_id", "display_name"}
    assert pond_cols["id"]["nullable"] is False
    assert pond_cols["source_pond_id"]["nullable"] is False
    assert pond_cols["display_name"]["nullable"] is True

    reading_cols = {c["name"]: c for c in insp.get_columns("water_quality_readings")}
    expected = {
        "id", "pond_id", "dataset_snapshot_sha256", "source_file_name", "source_file_sha256",
        "source_row_number", "source_timestamp_text", "source_timezone_label", "timestamp_timezone_status",
        "dissolved_oxygen_mg_l", "ph", "temperature_c",
        "qc_flag_datetime_raw", "qc_flag_do_raw", "qc_flag_ph_raw",
        "qc_datetime_status", "qc_datetime_reason", "qc_do_status", "qc_do_reason",
        "qc_ph_status", "qc_ph_reason", "source_qc_status", "source_qc_reason",
        "derived_quality_flags_json", "data_mode", "imported_at_utc",
    }
    assert set(reading_cols.keys()) == expected
    # Nullability spot checks
    assert reading_cols["id"]["nullable"] is False
    assert reading_cols["pond_id"]["nullable"] is False
    assert reading_cols["dataset_snapshot_sha256"]["nullable"] is False
    assert reading_cols["source_file_name"]["nullable"] is False
    assert reading_cols["source_file_sha256"]["nullable"] is False
    assert reading_cols["source_row_number"]["nullable"] is False
    assert reading_cols["source_timestamp_text"]["nullable"] is False
    assert reading_cols["source_timezone_label"]["nullable"] is True
    assert reading_cols["timestamp_timezone_status"]["nullable"] is False
    assert reading_cols["dissolved_oxygen_mg_l"]["nullable"] is True
    assert reading_cols["ph"]["nullable"] is True
    assert reading_cols["temperature_c"]["nullable"] is True
    assert reading_cols["qc_datetime_reason"]["nullable"] is True
    assert reading_cols["source_qc_reason"]["nullable"] is True
    assert reading_cols["derived_quality_flags_json"]["nullable"] is True
    assert reading_cols["data_mode"]["nullable"] is False
    assert reading_cols["imported_at_utc"]["nullable"] is False

    # Primary keys
    pk_ponds = insp.get_pk_constraint("ponds")
    pk_readings = insp.get_pk_constraint("water_quality_readings")
    assert pk_ponds["constrained_columns"] == ["id"]
    assert pk_readings["constrained_columns"] == ["id"]

    # No unrelated tables
    assert "forecasts" not in insp.get_table_names()
    assert "alerts" not in insp.get_table_names()
    assert "evidence_events" not in insp.get_table_names()
    engine.dispose()


def test_constraints_uniqueness_fk_and_no_timestamp_uniqueness(tmp_path: Path) -> None:
    db = tmp_path / "constraints.db"
    engine = _create_schema(db)
    insp = inspect(engine)

    uniques = insp.get_unique_constraints("ponds")
    assert any(u["column_names"] == ["source_pond_id"] for u in uniques)

    reading_uniques = insp.get_unique_constraints("water_quality_readings")
    assert any(
        u["column_names"] == ["dataset_snapshot_sha256", "source_file_name", "source_row_number"]
        for u in reading_uniques
    )
    # No timestamp uniqueness
    for u in reading_uniques:
        assert u["column_names"] != ["source_timestamp_text"]
        assert "source_timestamp_text" not in (u["column_names"] or []) or len(u["column_names"]) > 1

    fks = insp.get_foreign_keys("water_quality_readings")
    assert len(fks) == 1
    fk = fks[0]
    assert fk["constrained_columns"] == ["pond_id"]
    assert fk["referred_table"] == "ponds"
    assert fk["referred_columns"] == ["id"]
    assert fk["options"].get("ondelete", "").upper() in {"RESTRICT", "NO ACTION"}

    indexes = {i["name"]: i for i in insp.get_indexes("water_quality_readings")}
    assert "ix_wqr_source_row_identity" in indexes
    assert "ix_wqr_pond_id" in indexes
    assert "ix_wqr_pond_timestamp_text" in indexes
    assert indexes["ix_wqr_pond_timestamp_text"]["column_names"] == ["pond_id", "source_timestamp_text"]
    engine.dispose()


def test_fk_enforced_on_fresh_connections_and_restrict_delete(tmp_path: Path) -> None:
    db = tmp_path / "fk.db"
    engine = _create_schema(db)

    # Fresh connection 1: pragma on and FK violation rejected.
    with engine.connect() as conn:
        fk = conn.execute(text("PRAGMA foreign_keys")).scalar()
        assert fk == 1
        with pytest.raises(IntegrityError):
            _insert_reading(conn, **_base_row_kwargs(pond_id=999))
            conn.commit()

    # Fresh connection 2: insert valid row, then RESTRICT delete.
    with engine.connect() as conn:
        fk = conn.execute(text("PRAGMA foreign_keys")).scalar()
        assert fk == 1
        pond_id = _insert_pond(conn)
        _insert_reading(conn, **_base_row_kwargs(pond_id=pond_id))
        conn.commit()

    with engine.connect() as conn:
        fk = conn.execute(text("PRAGMA foreign_keys")).scalar()
        assert fk == 1
        with pytest.raises(IntegrityError):
            conn.execute(text("DELETE FROM ponds WHERE id = 1"))
            conn.commit()
    engine.dispose()


def test_duplicate_source_row_rejected_but_duplicate_timestamps_allowed(tmp_path: Path) -> None:
    db = tmp_path / "dupes.db"
    engine = _create_schema(db)
    with engine.begin() as conn:
        pond_id = _insert_pond(conn)
        _insert_reading(conn, **_base_row_kwargs(pond_id=pond_id, source_row_number=1))
        # Duplicate timestamp, different source row -> allowed.
        _insert_reading(conn, **_base_row_kwargs(pond_id=pond_id, source_row_number=2))

    with engine.connect() as conn:
        count = conn.execute(text("SELECT COUNT(*) FROM water_quality_readings")).scalar()
        assert count == 2

    with pytest.raises(IntegrityError), engine.begin() as conn:
        _insert_reading(conn, **_base_row_kwargs(pond_id=1, source_row_number=1))
    engine.dispose()


def test_qc_reason_and_status_constraints(tmp_path: Path) -> None:
    db = tmp_path / "qc_constraints.db"
    engine = _create_schema(db)
    with engine.begin() as conn:
        _insert_pond(conn)

    # WARNING without reason rejected
    with pytest.raises(IntegrityError), engine.begin() as conn:
        _insert_reading(conn, **_base_row_kwargs(pond_id=1, source_row_number=10,
            qc_do_status=QC_WARNING, qc_do_reason=None,
            source_qc_status=QC_WARNING, source_qc_reason="aggregate"))

    # FAIL without reason rejected
    with pytest.raises(IntegrityError), engine.begin() as conn:
        _insert_reading(conn, **_base_row_kwargs(pond_id=1, source_row_number=11,
            qc_ph_status=QC_FAIL, qc_ph_reason=" ",
            source_qc_status=QC_FAIL, source_qc_reason="agg"))

    # PASS/NO_FLAG_RECORDED without reason allowed
    with engine.begin() as conn:
        _insert_reading(conn, **_base_row_kwargs(pond_id=1, source_row_number=12,
            qc_do_status=QC_PASS, qc_do_reason=None,
            source_qc_status=QC_PASS, source_qc_reason=None))

    # Invalid status rejected
    with pytest.raises(IntegrityError), engine.begin() as conn:
        _insert_reading(conn, **_base_row_kwargs(pond_id=1, source_row_number=13,
            qc_do_status="UNKNOWN"))
    engine.dispose()


def test_numeric_round_trip_preserves_decimal_and_zero_vs_null(tmp_path: Path) -> None:
    db = tmp_path / "numeric.db"
    engine = _create_schema(db)
    cases = [
        dict(source_row_number=1, dissolved_oxygen_mg_l=Decimal("0"), ph=Decimal("0"), temperature_c=Decimal("0")),
        dict(source_row_number=2, dissolved_oxygen_mg_l=None, ph=None, temperature_c=None),
        dict(source_row_number=3, dissolved_oxygen_mg_l=Decimal("10.34"), ph=Decimal("8.24"), temperature_c=Decimal("25.6")),
        dict(source_row_number=4, dissolved_oxygen_mg_l=Decimal("0.0001"), ph=Decimal("14.000000"), temperature_c=Decimal("-0.10")),
        dict(source_row_number=5, dissolved_oxygen_mg_l=Decimal("3"), ph=Decimal("7"), temperature_c=Decimal("25")),
    ]
    with engine.begin() as conn:
        _insert_pond(conn)
        for c in cases:
            _insert_reading(conn, **_base_row_kwargs(pond_id=1, **c))

    # Read back through SQLAlchemy Numeric(asdecimal=True)
    from sqlalchemy.orm import Session

    with Session(engine) as session:
        rows = session.query(WaterQualityReading).order_by(WaterQualityReading.source_row_number).all()
        by_row = {r.source_row_number: r for r in rows}

        r1 = by_row[1]
        assert r1.dissolved_oxygen_mg_l == Decimal("0")
        assert r1.ph == Decimal("0")
        assert r1.temperature_c == Decimal("0")
        # Explicitly not NULL
        assert r1.dissolved_oxygen_mg_l is not None
        assert r1.ph is not None
        assert r1.temperature_c is not None

        r2 = by_row[2]
        assert r2.dissolved_oxygen_mg_l is None
        assert r2.ph is None
        assert r2.temperature_c is None

        r3 = by_row[3]
        assert r3.dissolved_oxygen_mg_l == Decimal("10.34")
        assert r3.ph == Decimal("8.24")
        assert r3.temperature_c == Decimal("25.6")

        r4 = by_row[4]
        assert r4.dissolved_oxygen_mg_l == Decimal("0.0001")
        assert r4.ph == Decimal("14.000000")
        assert r4.temperature_c == Decimal("-0.10")

        r5 = by_row[5]
        assert r5.dissolved_oxygen_mg_l == Decimal("3")
        assert r5.ph == Decimal("7")
        assert r5.temperature_c == Decimal("25")

        # No float conversion
        for r in rows:
            for attr in ("dissolved_oxygen_mg_l", "ph", "temperature_c"):
                val = getattr(r, attr)
                assert not isinstance(val, float)
                assert val is None or isinstance(val, Decimal)

    engine.dispose()


def test_timestamp_text_preserved_and_not_unique(tmp_path: Path) -> None:
    db = tmp_path / "timestamps.db"
    engine = _create_schema(db)
    with engine.begin() as conn:
        _insert_pond(conn)
        # Preserve exact format including non-normalized forms and malformed text.
        _insert_reading(conn, **_base_row_kwargs(pond_id=1, source_row_number=1, source_timestamp_text="2025-12-14 02:15:00"))
        _insert_reading(conn, **_base_row_kwargs(pond_id=1, source_row_number=2, source_timestamp_text="2025-12-14 02:15:00"))  # duplicate timestamp, diff row
        _insert_reading(conn, **_base_row_kwargs(pond_id=1, source_row_number=3, source_timestamp_text="2026-01-04 20:59:59"))  # non-zero seconds
        _insert_reading(conn, **_base_row_kwargs(pond_id=1, source_row_number=4, source_timestamp_text="not-a-timestamp"))  # malformed preserved

    with engine.connect() as conn:
        rows = conn.execute(text("SELECT source_row_number, source_timestamp_text FROM water_quality_readings ORDER BY source_row_number")).fetchall()
    assert rows[0][1] == "2025-12-14 02:15:00"
    assert rows[1][1] == "2025-12-14 02:15:00"
    assert rows[2][1] == "2026-01-04 20:59:59"
    assert rows[3][1] == "not-a-timestamp"
    engine.dispose()


def test_qc_mapping_warning_flags_and_unknown_fallback() -> None:
    # Six documented warning mappings
    assert evaluate_measurement_qc("datetime", "time_gap_>20min").status == QC_WARNING
    assert evaluate_measurement_qc("do", "DO_<0.1").status == QC_WARNING
    assert evaluate_measurement_qc("do", "DO_jump_>2").status == QC_WARNING
    assert evaluate_measurement_qc("do", "DO_>10_before_noon").status == QC_WARNING
    assert evaluate_measurement_qc("ph", "pH_out_of_range").status == QC_WARNING
    assert evaluate_measurement_qc("ph", "pH_jump_>1").status == QC_WARNING

    # Reasons present
    for m, raw in [("datetime","time_gap_>20min"), ("do","DO_<0.1"), ("do","DO_jump_>2"), ("do","DO_>10_before_noon"), ("ph","pH_out_of_range"), ("ph","pH_jump_>1")]:
        ev = evaluate_measurement_qc(m, raw)
        assert ev.reason and raw in ev.reason

    # Unknown non-empty flag -> WARNING with required reason
    ev = evaluate_measurement_qc("do", "mystery_flag")
    assert ev.status == QC_WARNING
    assert ev.reason is not None
    assert UNMAPPED_FLAG_REASON in ev.reason
    assert "mystery_flag" in ev.reason

    # Empty / None -> NO_FLAG_RECORDED
    assert evaluate_measurement_qc("ph", None).status == QC_NO_FLAG_RECORDED
    assert evaluate_measurement_qc("ph", "").status == QC_NO_FLAG_RECORDED
    assert evaluate_measurement_qc("ph", "   ").status == QC_NO_FLAG_RECORDED


def test_aggregate_precedence_and_no_flag_rule() -> None:
    assert aggregate_statuses([QC_NO_FLAG_RECORDED, QC_NO_FLAG_RECORDED]) == QC_NO_FLAG_RECORDED
    assert aggregate_statuses([QC_PASS, QC_NO_FLAG_RECORDED]) == QC_PASS
    assert aggregate_statuses([QC_WARNING, QC_PASS, QC_NO_FLAG_RECORDED]) == QC_WARNING
    assert aggregate_statuses([QC_FAIL, QC_WARNING, QC_PASS]) == QC_FAIL

    row = aggregate_row_qc(
        evaluate_measurement_qc("datetime", None),
        evaluate_measurement_qc("do", None),
        evaluate_measurement_qc("ph", None),
    )
    assert row.status == QC_NO_FLAG_RECORDED
    assert row.reason is None

    row2 = aggregate_row_qc(
        evaluate_measurement_qc("datetime", "time_gap_>20min"),
        evaluate_measurement_qc("do", None),
        evaluate_measurement_qc("ph", None),
    )
    assert row2.status == QC_WARNING
    assert row2.reason is not None


def test_flyover_window_conservative_handling() -> None:
    """Flyover mapping is not verified at pinned official commit in this environment.

    Evidence (2026-12-15): GitHub raw/API for pinned commit
    4cfa138e725db541e7ae14b89170909bef7dafb1 returned 404 (repo/commit not accessible).
    Local repo README/QC_Flags.csv describe flyover_window as the 10:20-10:40 AM IST
    flyover-time marker and audit shows it appears only in QC_Flag_DateTime (769 rows,
    0 in DO/PH). That is not a documented per-measurement PASS rule for observation values.
    Conservative rule: preserve raw flag, treat as unmapped non-empty WARNING.
    """
    ev = evaluate_measurement_qc("datetime", "flyover_window")
    assert ev.status == QC_WARNING
    assert ev.raw_flag == "flyover_window"
    assert ev.reason is not None
    assert "flyover_window" in ev.reason
    assert UNMAPPED_FLAG_REASON in ev.reason

    # Must not be silently converted to PASS.
    assert ev.status != QC_PASS


def test_latest_usable_value_eligibility_rules() -> None:
    assert is_eligible_latest_measurement(
        timestamp_valid=True, measurement_present=True,
        measurement_parsed_without_alteration=True, final_qc_status=QC_PASS,
    ) is True

    # NO_FLAG_RECORDED is not PASS
    assert is_eligible_latest_measurement(
        timestamp_valid=True, measurement_present=True,
        measurement_parsed_without_alteration=True, final_qc_status=QC_NO_FLAG_RECORDED,
    ) is False

    assert is_eligible_latest_measurement(
        timestamp_valid=True, measurement_present=True,
        measurement_parsed_without_alteration=True, final_qc_status=QC_WARNING,
    ) is False
    assert is_eligible_latest_measurement(
        timestamp_valid=True, measurement_present=True,
        measurement_parsed_without_alteration=True, final_qc_status=QC_FAIL,
    ) is False
    assert is_eligible_latest_measurement(
        timestamp_valid=False, measurement_present=True,
        measurement_parsed_without_alteration=True, final_qc_status=QC_PASS,
    ) is False
    assert is_eligible_latest_measurement(
        timestamp_valid=True, measurement_present=False,
        measurement_parsed_without_alteration=True, final_qc_status=QC_PASS,
    ) is False
    assert is_eligible_latest_measurement(
        timestamp_valid=True, measurement_present=True,
        measurement_parsed_without_alteration=False, final_qc_status=QC_PASS,
    ) is False


def test_split_flags_helper() -> None:
    assert split_flags(None) == []
    assert split_flags("") == []
    assert split_flags("  ") == []
    assert split_flags("pH_out_of_range; pH_jump_>1") == ["pH_out_of_range", "pH_jump_>1"]


def test_alembic_upgrade_downgrade_reupgrade_on_disposable_db(tmp_path: Path) -> None:
    db = tmp_path / "alembic_test.db"
    _db_url(db)
    cfg = _alembic_config(db)

    # Safety: never point at protected DB
    assert Path(db).resolve() != PROTECTED_A1_DB_PATH

    command.upgrade(cfg, "head")
    # Verify schema
    conn = sqlite3.connect(db)
    try:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "ponds" in tables
        assert "water_quality_readings" in tables
        assert "alembic_version" in tables
        version = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        assert version == MIGRATION_REV
    finally:
        conn.close()

    command.downgrade(cfg, "base")
    conn = sqlite3.connect(db)
    try:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "ponds" not in tables
        assert "water_quality_readings" not in tables
    finally:
        conn.close()

    command.upgrade(cfg, "head")
    conn = sqlite3.connect(db)
    try:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "ponds" in tables
        assert "water_quality_readings" in tables
        version = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        assert version == MIGRATION_REV
    finally:
        conn.close()


def test_alembic_migration_uses_disposable_db_not_protected_path(tmp_path: Path) -> None:
    # Explicitly confirm guard blocks protected path for migration-style URL.
    protected_url = _db_url(PROTECTED_A1_DB_PATH)
    with pytest.raises(RuntimeError):
        assert_not_protected_a1_database(protected_url)
    # And our temp config points elsewhere.
    cfg = _alembic_config(tmp_path / "safe.db")
    cfg_url = cfg.get_main_option("sqlalchemy.url").replace("\\", "/").lower()
    protected = str(PROTECTED_A1_DB_PATH).replace("\\", "/").lower()
    assert protected not in cfg_url

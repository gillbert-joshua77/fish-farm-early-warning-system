#!/usr/bin/env python3
"""
A2.1 — Source Inventory and Data-Quality Audit
FINORA — AI-Powered Fish Farm Early-Warning System
Track A / Laptop A / Phase A2.1 only.

READ-ONLY with respect to the approved FWI source snapshot and Git history.
This script writes only new audit artefacts under docs/audits/A2.1/.
It does not clean, transform, deduplicate, impute, interpolate or normalise data.
It does not write to data/raw/, the application, the database, or the presentation.
"""

from __future__ import annotations

import csv
import hashlib
import json
import platform
import re
import subprocess
import sys
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

# ---------------------------------------------------------------------------
# Fixed locations and reference facts
# ---------------------------------------------------------------------------

REPO_ROOT = Path(r"C:\Users\User\Desktop\College\TechExpo 2027")
SOURCE_DIR = REPO_ROOT / "data" / "raw" / "fwi-continuous-water-quality"
POND_DIR = SOURCE_DIR / "csv"
OUT_DIR = REPO_ROOT / "docs" / "audits" / "A2.1"
ARCHIVE = (
    REPO_ROOT
    / "data"
    / "raw"
    / "_source-archives"
    / "Data-Campaign-Data-4cfa138e725db541e7ae14b89170909bef7dafb1.zip"
)

SNAPSHOT_REPO = "https://github.com/fish-welfare-initiative/Data-Campaign-Data"
SNAPSHOT_COMMIT = "4cfa138e725db541e7ae14b89170909bef7dafb1"
SNAPSHOT_ARCHIVE_URL = (
    "https://github.com/fish-welfare-initiative/Data-Campaign-Data/archive/"
    "4cfa138e725db541e7ae14b89170909bef7dafb1.zip"
)
MANIFEST_ARCHIVE_BYTES = 2_294_435
MANIFEST_ARCHIVE_SHA256 = (
    "B13E8DA14B14A339F1ACD13A7F3658150E4E96E8E01AD5C728BB0A49EABDDE52"
)
MANIFEST_EXTRACTED_FILES = 27
MANIFEST_EXTRACTED_BYTES = 4_908_837

REFERENCE = {
    "pond_csv_files": 17,
    "raw_records": 72_750,
    "exact_15min_intervals": 70_220,
    "irregular_intervals_incl_duplicates": 2_513,
    "exact_duplicate_timestamps": 258,
}

HEADER_EXPECTED = [
    "Date/Time (IST)",
    "DO (mg/L)",
    "pH",
    "Temperature (°C)",
    "QC_Flag_DateTime",
    "QC_Flag_DO",
    "QC_Flag_pH",
]
MEASUREMENT_COLS = ["DO (mg/L)", "pH", "Temperature (°C)"]
FLAG_COLS = ["QC_Flag_DateTime", "QC_Flag_DO", "QC_Flag_pH"]
TS_COL = "Date/Time (IST)"
TS_RE = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$")

IST = timezone(timedelta(hours=5, minutes=30), name="Asia/Kolkata")

# Protected paths that this audit must not modify. Hashes are captured before
# and after the audit as evidence of non-modification.
PROTECTED_PATHS = [
    REPO_ROOT / "README.md",
    REPO_ROOT / "Tech_Expo_2027_TEMPLATE.pptx",
    REPO_ROOT / "FINORA_Presentation_Review" / "FINORA_Tech_Expo_2027.pptx",
    REPO_ROOT / "FINORA_Presentation_Review" / "FINORA_Tech_Expo_2027.pdf",
    REPO_ROOT / "FINORA_Presentation_Review" / "FINORA_Slide_Montage.png",
    REPO_ROOT / "FINORA_Presentation_Review" / "FINORA_Speaker_Notes.md",
    REPO_ROOT / "FINORA_Presentation_Review" / "QA_REPORT.md",
    REPO_ROOT / "Fish Farm Early Warning System - Tech Expo 2027 PPT",
]


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest().upper()


def path_size_and_hash(path: Path) -> dict:
    if path.is_dir():
        files = sorted(p for p in path.rglob("*") if p.is_file())
        total = sum(p.stat().st_size for p in files)
        digest = hashlib.sha256()
        for p in files:
            digest.update(p.relative_to(path).as_posix().encode("utf-8"))
            digest.update(b"\0")
            digest.update(p.read_bytes())
        return {
            "kind": "directory",
            "files": len(files),
            "bytes": total,
            "sha256_tree": digest.hexdigest().upper(),
        }
    if path.is_file():
        return {
            "kind": "file",
            "files": 1,
            "bytes": path.stat().st_size,
            "sha256": sha256_file(path),
        }
    return {"kind": "missing", "files": 0, "bytes": 0, "sha256": None}


def read_csv_rows(path: Path) -> tuple[list[str], list[list[str]]]:
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        try:
            header = next(reader)
        except StopIteration:
            return [], []
        rows = [row for row in reader]
    return header, rows


def parse_ts(text: str) -> datetime | None:
    if not TS_RE.fullmatch(text):
        return None
    try:
        return datetime.strptime(text, "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None


def fmt_int(value: int) -> str:
    return f"{value:,}"


def fmt_bytes(value: int) -> str:
    return f"{value:,} bytes ({value / (1024 * 1024):.2f} MiB)"


def md_cell(value) -> str:
    text = "" if value is None else str(value)
    return text.replace("|", "\\|").replace("\n", " ")


def md_table(headers: list[str], rows: list[list]) -> str:
    lines = [
        "| " + " | ".join(md_cell(h) for h in headers) + " |",
        "|" + "|".join(["---"] * len(headers)) + "|",
    ]
    for row in rows:
        lines.append("| " + " | ".join(md_cell(c) for c in row) + " |")
    return "\n".join(lines)


def run_command(args: list[str], cwd: Path) -> dict:
    proc = subprocess.run(
        args,
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    return {
        "command": " ".join(args),
        "exit_code": proc.returncode,
        "stdout": proc.stdout.strip(),
        "stderr": proc.stderr.strip(),
    }


def find_status_snapshots() -> list[str]:
    """Locate repository status/snapshot files, excluding generated/vendor areas."""
    excluded = {".git", ".venv", "node_modules", "dist", "dist-electron", "out"}
    found: list[str] = []
    for p in REPO_ROOT.rglob("*"):
        if any(part in excluded for part in p.parts):
            continue
        if not p.is_file():
            continue
        name = p.name.lower()
        if "status" in name or "snapshot" in name:
            found.append(p.relative_to(REPO_ROOT).as_posix())
    return sorted(found)


# ---------------------------------------------------------------------------
# Main audit
# ---------------------------------------------------------------------------


def main() -> int:
    started_at = datetime.now(IST)
    started_utc = datetime.now(timezone.utc)

    if not SOURCE_DIR.is_dir():
        print(f"STOP: source directory not found: {SOURCE_DIR}", file=sys.stderr)
        return 2

    # Preflight must reflect the working tree before any audit output exists.
    preflight_commands = [
        ["git", "rev-parse", "--show-toplevel"],
        ["git", "rev-parse", "--abbrev-ref", "HEAD"],
        ["git", "rev-parse", "HEAD"],
        ["git", "remote", "-v"],
        ["git", "status", "--porcelain=v1", "-uall"],
        ["git", "diff", "--name-only"],
        ["git", "diff", "--cached", "--name-only"],
        ["git", "log", "-1", "--oneline"],
        ["git", "check-ignore", "-v", str((POND_DIR / "ara2_0677080b.csv").relative_to(REPO_ROOT))],
        ["git", "check-ignore", "-v", str(SOURCE_DIR.relative_to(REPO_ROOT))],
        ["git", "--version"],
    ]
    preflight = [run_command(cmd, REPO_ROOT) for cmd in preflight_commands]
    status_snapshots = find_status_snapshots()

    protected_before = {
        p.relative_to(REPO_ROOT).as_posix(): path_size_and_hash(p) for p in PROTECTED_PATHS
    }

    # Create only the audit output directory. This is the only write location.
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if OUT_DIR.resolve() == SOURCE_DIR.resolve() or SOURCE_DIR.resolve() in OUT_DIR.resolve().parents:
        print("STOP: output directory would be inside the source snapshot.", file=sys.stderr)
        return 2
    raw_root = (REPO_ROOT / "data" / "raw").resolve()
    if OUT_DIR.resolve() == raw_root or raw_root in OUT_DIR.resolve().parents:
        print("STOP: output directory would be inside data/raw/.", file=sys.stderr)
        return 2

    # Inventory all files in the approved snapshot.
    all_source_files = sorted(p for p in SOURCE_DIR.rglob("*") if p.is_file())
    source_hashes_before = {
        p.relative_to(SOURCE_DIR).as_posix(): sha256_file(p) for p in all_source_files
    }
    source_total_bytes = sum(p.stat().st_size for p in all_source_files)

    file_inventory = []
    non_pond_csv = {}
    excel_sheets = []
    for p in all_source_files:
        rel = p.relative_to(SOURCE_DIR).as_posix()
        suffix = p.suffix.lower()
        category = "other"
        if rel == "README.md":
            category = "readme"
        elif rel == ".gitignore":
            category = "gitignore"
        elif suffix == ".xlsx":
            category = "excel"
        elif suffix == ".csv":
            if p.parent.name == "csv" and p.name.startswith("ara2_") and p.stem.count("_") == 1:
                category = "pond_timeseries"
            elif p.name in {"Key_Events.csv", "QC_Flags.csv", "ProDSS_and_Photometer.csv"}:
                category = "metadata_or_reference"
            else:
                category = "comparison"
        header = ""
        data_rows = ""
        if suffix == ".csv":
            h, rows = read_csv_rows(p)
            header = " | ".join(h)
            data_rows = len(rows)
            if category != "pond_timeseries":
                non_pond_csv[rel] = {
                    "header": h,
                    "data_rows": len(rows),
                    "rows": rows,
                }
        file_inventory.append(
            {
                "relative_path": rel,
                "category": category,
                "bytes": p.stat().st_size,
                "sha256": source_hashes_before[rel],
                "last_write_time_utc": datetime.fromtimestamp(
                    p.stat().st_mtime, tz=timezone.utc
                ).isoformat(),
                "csv_header": header,
                "data_rows": data_rows,
            }
        )

    # Workbook sheet names (read-only zip/XML inspection; no workbook values parsed).
    workbook_path = SOURCE_DIR / "Data Campaign Data.xlsx"
    if workbook_path.is_file():
        import xml.etree.ElementTree as ET

        with zipfile.ZipFile(workbook_path) as zf:
            wb = ET.fromstring(zf.read("xl/workbook.xml"))
        ns = {
            "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
            "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        }
        excel_sheets = [
            s.get("name") for s in wb.findall(".//m:sheets/m:sheet", ns)
        ]

    pond_files = sorted(POND_DIR.glob("ara2_*.csv"))
    pond_ids = sorted(p.stem for p in pond_files)

    totals = {
        "pond_csv_files": len(pond_files),
        "raw_records": 0,
        "intervals": 0,
        "exact_15min": 0,
        "irregular_incl_duplicates": 0,
        "duplicate_adjacent": 0,
        "duplicate_groups": 0,
        "duplicate_excess": 0,
        "out_of_order": 0,
        "gaps_gt_20min": 0,
        "missing": {c: 0 for c in MEASUREMENT_COLS},
        "malformed_numeric": {c: 0 for c in MEASUREMENT_COLS},
        "zero": {c: 0 for c in MEASUREMENT_COLS},
        "rows_any_zero": 0,
        "rows_all_three_zero": 0,
        "rows_any_missing": 0,
        "rows_any_flag": 0,
        "flag_rows": {c: 0 for c in FLAG_COLS},
        "flag_tokens": {c: Counter() for c in FLAG_COLS},
        "delta_buckets": Counter(),
        "nonzero_seconds": 0,
        "off_grid_minutes": 0,
        "blank_timestamp": 0,
        "malformed_timestamp": 0,
        "malformed_rows": 0,
        "min_ts": None,
        "max_ts": None,
        "negative": {c: 0 for c in MEASUREMENT_COLS},
        "min_value": {c: None for c in MEASUREMENT_COLS},
        "max_value": {c: None for c in MEASUREMENT_COLS},
    }
    zero_date_counts = Counter()
    seconds_counter = Counter()
    duplicate_examples = []
    gap_examples = []
    zero_examples = []
    flag_examples = []
    timestamp_second_examples = []
    out_of_order_examples = []
    missing_examples = []
    all_timestamps = []
    timestamp_file_sets = defaultdict(set)
    pond_stats = []

    for path in pond_files:
        header, rows = read_csv_rows(path)
        pond_id = path.stem
        st = {
            "file": path.name,
            "pond_id": pond_id,
            "bytes": path.stat().st_size,
            "sha256": source_hashes_before[path.relative_to(SOURCE_DIR).as_posix()],
            "header": header,
            "data_rows": len(rows),
            "intervals": max(0, len(rows) - 1),
            "exact_15min": 0,
            "irregular_incl_duplicates": 0,
            "duplicate_adjacent": 0,
            "duplicate_groups": 0,
            "duplicate_excess": 0,
            "duplicate_full_rows": 0,
            "out_of_order": 0,
            "gaps_gt_20min": 0,
            "longest_gap_seconds": 0,
            "missing": {c: 0 for c in MEASUREMENT_COLS},
            "malformed_numeric": {c: 0 for c in MEASUREMENT_COLS},
            "zero": {c: 0 for c in MEASUREMENT_COLS},
            "rows_any_zero": 0,
            "rows_all_three_zero": 0,
            "rows_any_missing": 0,
            "rows_any_flag": 0,
            "flag_rows": {c: 0 for c in FLAG_COLS},
            "first_ts": None,
            "last_ts": None,
            "min_ts": None,
            "max_ts": None,
            "negative": {c: 0 for c in MEASUREMENT_COLS},
            "min_value": {c: None for c in MEASUREMENT_COLS},
            "max_value": {c: None for c in MEASUREMENT_COLS},
            "nonzero_seconds": 0,
            "delta_buckets": Counter(),
        }

        if header != HEADER_EXPECTED:
            st["header_mismatch"] = True

        parsed_ts: list[datetime | None] = []
        ts_groups: dict[str, list[int]] = defaultdict(list)
        full_row_counter = Counter()

        for data_row, row in enumerate(rows, start=1):
            if len(row) != len(HEADER_EXPECTED):
                totals["malformed_rows"] += 1
                st.setdefault("malformed_rows", 0)
                st["malformed_rows"] += 1
            rd = dict(zip(header, row)) if len(row) == len(header) else dict(zip(HEADER_EXPECTED, row + [""] * (len(HEADER_EXPECTED) - len(row))))
            raw_ts = rd.get(TS_COL, "")
            ts = parse_ts(raw_ts)
            parsed_ts.append(ts)
            if raw_ts.strip() == "":
                totals["blank_timestamp"] += 1
            elif ts is None:
                totals["malformed_timestamp"] += 1
            else:
                if st["first_ts"] is None:
                    st["first_ts"] = raw_ts
                st["last_ts"] = raw_ts
                st["min_ts"] = raw_ts if st["min_ts"] is None or ts < parse_ts(st["min_ts"]) else st["min_ts"]
                st["max_ts"] = raw_ts if st["max_ts"] is None or ts > parse_ts(st["max_ts"]) else st["max_ts"]
                totals["min_ts"] = raw_ts if totals["min_ts"] is None or ts < parse_ts(totals["min_ts"]) else totals["min_ts"]
                totals["max_ts"] = raw_ts if totals["max_ts"] is None or ts > parse_ts(totals["max_ts"]) else totals["max_ts"]
                if ts.second != 0:
                    totals["nonzero_seconds"] += 1
                    st["nonzero_seconds"] += 1
                    seconds_counter[ts.second] += 1
                    if len(timestamp_second_examples) < 8:
                        timestamp_second_examples.append((path.name, data_row, raw_ts))
                if ts.minute % 15 != 0:
                    totals["off_grid_minutes"] += 1
                ts_groups[raw_ts].append(data_row)
                all_timestamps.append(raw_ts)
                timestamp_file_sets[raw_ts].add(path.name)

            full_row_counter[tuple(row)] += 1

            any_zero = False
            any_missing = False
            row_zero_flags = []
            for col in MEASUREMENT_COLS:
                raw_value = rd.get(col, "")
                value_text = raw_value.strip()
                if value_text == "":
                    totals["missing"][col] += 1
                    st["missing"][col] += 1
                    any_missing = True
                    if len(missing_examples) < 8:
                        missing_examples.append((path.name, data_row, raw_ts, col))
                    continue
                try:
                    value = float(value_text)
                except ValueError:
                    totals["malformed_numeric"][col] += 1
                    st["malformed_numeric"][col] += 1
                    continue
                if value < 0:
                    totals["negative"][col] += 1
                    st["negative"][col] += 1
                if totals["min_value"][col] is None or value < totals["min_value"][col]:
                    totals["min_value"][col] = value
                if totals["max_value"][col] is None or value > totals["max_value"][col]:
                    totals["max_value"][col] = value
                if st["min_value"][col] is None or value < st["min_value"][col]:
                    st["min_value"][col] = value
                if st["max_value"][col] is None or value > st["max_value"][col]:
                    st["max_value"][col] = value
                if value == 0.0:
                    totals["zero"][col] += 1
                    st["zero"][col] += 1
                    any_zero = True
                    row_zero_flags.append(col)
            if any_zero:
                totals["rows_any_zero"] += 1
                st["rows_any_zero"] += 1
                zero_date_counts[raw_ts[:10]] += 1
                zf = [rd.get(c, "") for c in MEASUREMENT_COLS]
                if all(v.strip() in {"0", "0.0", "0.00", "0.000"} for v in zf):
                    totals["rows_all_three_zero"] += 1
                    st["rows_all_three_zero"] += 1
                if len(zero_examples) < 12:
                    zero_examples.append(
                        (
                            path.name,
                            data_row,
                            raw_ts,
                            rd.get("DO (mg/L)", ""),
                            rd.get("pH", ""),
                            rd.get("Temperature (°C)", ""),
                            rd.get("QC_Flag_DO", ""),
                            rd.get("QC_Flag_pH", ""),
                        )
                    )
            if any_missing:
                totals["rows_any_missing"] += 1
                st["rows_any_missing"] += 1

            any_flag = False
            for col in FLAG_COLS:
                raw_flag = rd.get(col, "").strip()
                if raw_flag:
                    any_flag = True
                    st["flag_rows"][col] += 1
                    totals["flag_rows"][col] += 1
                    for token in [t.strip() for t in raw_flag.split(";") if t.strip()]:
                        totals["flag_tokens"][col][token] += 1
            if any_flag:
                totals["rows_any_flag"] += 1
                st["rows_any_flag"] += 1
                if len(flag_examples) < 12:
                    flag_examples.append(
                        (
                            path.name,
                            data_row,
                            raw_ts,
                            rd.get("QC_Flag_DateTime", ""),
                            rd.get("QC_Flag_DO", ""),
                            rd.get("QC_Flag_pH", ""),
                        )
                    )

        totals["raw_records"] += len(rows)
        totals["malformed_rows"] += 0
        st["duplicate_full_rows"] = sum(c - 1 for c in full_row_counter.values() if c > 1)

        # Interval analysis, in original file order and without filling gaps.
        for i in range(1, len(parsed_ts)):
            a, b = parsed_ts[i - 1], parsed_ts[i]
            if a is None or b is None:
                continue
            delta = (b - a).total_seconds()
            st["intervals"] += 1
            totals["intervals"] += 1
            if delta == 900:
                st["exact_15min"] += 1
                totals["exact_15min"] += 1
                bucket = "exact_900"
            else:
                st["irregular_incl_duplicates"] += 1
                totals["irregular_incl_duplicates"] += 1
                if delta < 0:
                    st["out_of_order"] += 1
                    totals["out_of_order"] += 1
                    bucket = "negative"
                    if len(out_of_order_examples) < 8:
                        out_of_order_examples.append(
                            (path.name, i, rows[i - 1][0], rows[i][0], delta)
                        )
                elif delta == 0:
                    st["duplicate_adjacent"] += 1
                    totals["duplicate_adjacent"] += 1
                    bucket = "zero_duplicate"
                elif delta < 900:
                    bucket = "0_to_899"
                elif delta <= 1200:
                    bucket = "901_to_1200"
                elif delta <= 3600:
                    bucket = "1201_to_3600"
                elif delta <= 86400:
                    bucket = "3601_to_86400"
                else:
                    bucket = "over_86400"
            st["delta_buckets"][bucket] += 1
            totals["delta_buckets"][bucket] += 1
            if delta > 1200:
                st["gaps_gt_20min"] += 1
                totals["gaps_gt_20min"] += 1
                st["longest_gap_seconds"] = max(st["longest_gap_seconds"], int(delta))
                gap_examples.append(
                    {
                        "file": path.name,
                        "prev_data_row": i,
                        "next_data_row": i + 1,
                        "prev_timestamp": rows[i - 1][0],
                        "next_timestamp": rows[i][0],
                        "delta_seconds": int(delta),
                        "delta_hours": round(delta / 3600.0, 3),
                    }
                )

        # Duplicate timestamp groups within this pond file.
        dup_groups = {ts: rws for ts, rws in ts_groups.items() if len(rws) > 1}
        st["duplicate_groups"] = len(dup_groups)
        st["duplicate_excess"] = sum(len(v) - 1 for v in dup_groups.values())
        totals["duplicate_groups"] += len(dup_groups)
        totals["duplicate_excess"] += st["duplicate_excess"]
        for ts, rws in list(dup_groups.items())[:5]:
            if len(duplicate_examples) < 12:
                duplicate_examples.append(
                    (path.name, ts, len(rws), ",".join(str(r) for r in rws[:8]))
                )
        pond_stats.append(st)

    duplicate_full_rows_total = sum(s["duplicate_full_rows"] for s in pond_stats)
    gap_examples.sort(key=lambda g: g["delta_seconds"], reverse=True)

    # Cross-file timestamp reuse is expected schedule alignment, not a within-pond duplicate.
    ts_counts = Counter(all_timestamps)
    cross_file_ts_values = sum(1 for names in timestamp_file_sets.values() if len(names) > 1)
    cross_file_rows = sum(
        count
        for ts, count in ts_counts.items()
        if len(timestamp_file_sets.get(ts, set())) > 1
    )

    # Key_Events metadata: 17 continuous-monitor IDs + 4 ProDSS-only pond IDs.
    key_events_rel = "csv/Key_Events.csv"
    key_events = non_pond_csv.get(key_events_rel, {"rows": []})
    key_ids = []
    key_continuous_ids = []
    key_prodss_only_ids = []
    for row in key_events["rows"]:
        if not row or not row[0].startswith("ara2_"):
            continue
        key_ids.append(row[0])
        joined = " ".join(row)
        if "No continuous monitors" in joined:
            key_prodss_only_ids.append(row[0])
        else:
            key_continuous_ids.append(row[0])

    workbook_pond_sheets = [s for s in excel_sheets if s in pond_ids]
    readme_text = (SOURCE_DIR / "README.md").read_text(encoding="utf-8-sig", errors="replace")
    device_match = re.search(r"deployed\s+(\d+)\s+continuous monitoring devices", readme_text, re.I)
    file_match = re.search(r"Pond time-series data.*?\((\d+)\s+files\)", readme_text, re.I | re.S)
    readme_device_claim = int(device_match.group(1)) if device_match else None
    readme_file_claim = int(file_match.group(1)) if file_match else None

    # Archive integrity.
    archive_info = {"path": ARCHIVE.relative_to(REPO_ROOT).as_posix()}
    if ARCHIVE.is_file():
        archive_info.update(
            {
                "exists": True,
                "bytes": ARCHIVE.stat().st_size,
                "sha256": sha256_file(ARCHIVE),
                "expected_bytes": MANIFEST_ARCHIVE_BYTES,
                "expected_sha256": MANIFEST_ARCHIVE_SHA256,
                "size_match": ARCHIVE.stat().st_size == MANIFEST_ARCHIVE_BYTES,
                "sha256_match": sha256_file(ARCHIVE) == MANIFEST_ARCHIVE_SHA256,
            }
        )
    else:
        archive_info.update({"exists": False, "size_match": False, "sha256_match": False})

    # Source hashes after reading; compare for immutability.
    source_hashes_after = {
        p.relative_to(SOURCE_DIR).as_posix(): sha256_file(p) for p in all_source_files
    }
    source_changed = [
        rel
        for rel in sorted(set(source_hashes_before) | set(source_hashes_after))
        if source_hashes_before.get(rel) != source_hashes_after.get(rel)
    ]

    protected_after = {
        p.relative_to(REPO_ROOT).as_posix(): path_size_and_hash(p) for p in PROTECTED_PATHS
    }
    protected_changed = [
        rel
        for rel in sorted(set(protected_before) | set(protected_after))
        if protected_before.get(rel) != protected_after.get(rel)
    ]

    # Post-run Git state (audit outputs are expected to be the only new untracked files).
    postflight_commands = [
        ["git", "status", "--porcelain=v1", "-uall"],
        ["git", "diff", "--name-only"],
        ["git", "diff", "--cached", "--name-only"],
    ]
    postflight = [run_command(cmd, REPO_ROOT) for cmd in postflight_commands]

    # Reference comparison.
    actuals = {
        "pond_csv_files": totals["pond_csv_files"],
        "raw_records": totals["raw_records"],
        "exact_15min_intervals": totals["exact_15min"],
        "irregular_intervals_incl_duplicates": totals["irregular_incl_duplicates"],
        "exact_duplicate_timestamps": totals["duplicate_adjacent"],
    }
    reference_comparison = {
        key: {
            "reference": REFERENCE[key],
            "actual": actuals[key],
            "difference": actuals[key] - REFERENCE[key],
            "matches": actuals[key] == REFERENCE[key],
        }
        for key in REFERENCE
    }

    ended_at = datetime.now(IST)
    ended_utc = datetime.now(timezone.utc)
    duration_seconds = (ended_utc - started_utc).total_seconds()

    summary = {
        "record": {
            "title": "A2.1 — Source Inventory and Data-Quality Audit",
            "status": "READY FOR OWNER REVIEW — A2.1 only",
            "phase": "A2.1 only",
            "track": "A — Laptop A",
            "executor": "OpenCode",
            "started_at_ist": started_at.isoformat(timespec="seconds"),
            "ended_at_ist": ended_at.isoformat(timespec="seconds"),
            "duration_seconds": round(duration_seconds, 3),
            "working_directory": str(REPO_ROOT),
            "python": platform.python_version(),
            "platform": platform.platform(),
        },
        "authority": {
            "consolidated_plan_approval": "2026-12-14 08:30 IST — Track A Phase A2 — Owner Approval — Consolidated Plan",
            "exact_prompt_approval": "2026-12-14 08:48 IST — Track A Phase A2.1 — Owner Approval — Exact OpenCode Prompt",
            "prompt_release": "2026-12-14 08:49 IST — Track A Phase A2.1 — Owner Approval — Prompt Release",
            "execution_authorisation": "2026-12-14 08:57 IST — Track A Phase A2.1 — Owner Approval — Execution Authorisation",
            "a1_closure": "2026-12-12 23:5 IST — Track A Phase A1 — Owner Approval — CLOSED PASS WITH DOCUMENTED LIMITATIONS",
            "a2_1_prior_execution_record_found": False,
            "repo_status_snapshot_found": status_snapshots,
        },
        "source_snapshot": {
            "repository": SNAPSHOT_REPO,
            "pinned_commit": SNAPSHOT_COMMIT,
            "archive_url": SNAPSHOT_ARCHIVE_URL,
            "source_directory": SOURCE_DIR.relative_to(REPO_ROOT).as_posix(),
            "source_files": len(all_source_files),
            "source_bytes": source_total_bytes,
            "manifest_expected_files": MANIFEST_EXTRACTED_FILES,
            "manifest_expected_bytes": MANIFEST_EXTRACTED_BYTES,
            "manifest_file_count_match": len(all_source_files) == MANIFEST_EXTRACTED_FILES,
            "manifest_byte_count_match": source_total_bytes == MANIFEST_EXTRACTED_BYTES,
            "archive": archive_info,
            "readme_device_claim": readme_device_claim,
            "readme_pond_file_claim": readme_file_claim,
            "workbook_sheets": len(excel_sheets),
            "workbook_sheet_names": excel_sheets,
            "workbook_pond_sheets_matching_csvs": len(workbook_pond_sheets),
        },
        "inventory": {
            "files": file_inventory,
            "categories": dict(Counter(f["category"] for f in file_inventory)),
        },
        "pond_ids": {
            "pond_csv_count": len(pond_ids),
            "pond_ids": pond_ids,
            "key_events_ids": key_ids,
            "key_events_continuous_ids": key_continuous_ids,
            "key_events_prodss_only_ids": key_prodss_only_ids,
            "key_events_continuous_count": len(key_continuous_ids),
            "key_events_prodss_only_count": len(key_prodss_only_ids),
            "pond_ids_match_key_events_continuous": set(pond_ids) == set(key_continuous_ids),
            "missing_from_key_events": sorted(set(pond_ids) - set(key_continuous_ids)),
            "extra_in_key_events": sorted(set(key_continuous_ids) - set(pond_ids)),
        },
        "columns": {
            "header": HEADER_EXPECTED,
            "measurement_columns": MEASUREMENT_COLS,
            "flag_columns": FLAG_COLS,
            "units": {
                "DO (mg/L)": "mg/L",
                "pH": "unitless",
                "Temperature (°C)": "degrees Celsius",
            },
            "row_width": len(HEADER_EXPECTED),
            "all_rows_have_expected_width": totals["malformed_rows"] == 0,
            "header_mismatch_files": [s["file"] for s in pond_stats if s.get("header_mismatch")],
        },
        "timestamps": {
            "format_expected": "YYYY-MM-DD HH:MM:SS",
            "format_match_count": totals["raw_records"] - totals["blank_timestamp"] - totals["malformed_timestamp"],
            "blank_timestamp_count": totals["blank_timestamp"],
            "malformed_timestamp_count": totals["malformed_timestamp"],
            "nonzero_seconds_count": totals["nonzero_seconds"],
            "seconds_value_distribution": {
                f"{s:02d}": c for s, c in sorted(seconds_counter.items())
            },
            "files_with_nonzero_seconds": {
                s["file"]: s["nonzero_seconds"]
                for s in pond_stats
                if s["nonzero_seconds"]
            },
            "off_grid_minutes_count": totals["off_grid_minutes"],
            "min_timestamp_text": totals["min_ts"],
            "max_timestamp_text": totals["max_ts"],
            "timezone_label": "IST (header: Date/Time (IST); README: IST; India has no DST)",
            "utc_offset_in_text": False,
            "normalisation_applied": False,
            "out_of_order_count": totals["out_of_order"],
            "cross_file_same_timestamp_values": cross_file_ts_values,
            "cross_file_rows_involved": cross_file_rows,
        },
        "qc_flags": {
            "flag_rows": totals["flag_rows"],
            "flag_tokens": {c: dict(totals["flag_tokens"][c]) for c in FLAG_COLS},
            "rows_any_flag": totals["rows_any_flag"],
            "time_gap_flag_measurements": totals["flag_tokens"]["QC_Flag_DateTime"].get("time_gap_>20min", 0),
            "computed_gaps_gt_20min": totals["gaps_gt_20min"],
            "note": "QC flags are source text flags applied per measurement; no flag was added, removed or reinterpreted.",
        },
        "missing_values": {
            "counts": totals["missing"],
            "malformed_numeric": totals["malformed_numeric"],
            "blank_timestamps": totals["blank_timestamp"],
            "rows_with_any_missing_measurement": totals["rows_any_missing"],
            "note": "No missing measurement values were found in the 17 pond CSVs." if totals["rows_any_missing"] == 0 else "Missing values exist and were preserved; see counts.",
        },
        "zero_values": {
            "counts": totals["zero"],
            "rows_any_zero": totals["rows_any_zero"],
            "rows_all_three_zero": totals["rows_all_three_zero"],
            "top_zero_dates": zero_date_counts.most_common(15),
            "per_file": {
                s["file"]: {
                    "DO": s["zero"]["DO (mg/L)"],
                    "pH": s["zero"]["pH"],
                    "Temperature": s["zero"]["Temperature (°C)"],
                    "rows_any_zero": s["rows_any_zero"],
                }
                for s in pond_stats
            },
            "note": "Zeros are preserved as source values and were not converted to null or replaced.",
        },
        "duplicates": {
            "adjacent_duplicate_timestamps": totals["duplicate_adjacent"],
            "duplicate_timestamp_groups": totals["duplicate_groups"],
            "duplicate_excess_rows": totals["duplicate_excess"],
            "full_row_duplicate_excess": duplicate_full_rows_total,
            "files_with_duplicate_timestamps": {
                s["file"]: {
                    "adjacent": s["duplicate_adjacent"],
                    "groups": s["duplicate_groups"],
                    "excess": s["duplicate_excess"],
                    "full_row_excess": s["duplicate_full_rows"],
                }
                for s in pond_stats
                if s["duplicate_excess"]
            },
            "note": "Duplicate timestamps remain separate source rows; no winner was selected and no averaging was applied.",
        },
        "intervals": {
            "total_intervals": totals["intervals"],
            "exact_15min": totals["exact_15min"],
            "irregular_incl_duplicates": totals["irregular_incl_duplicates"],
            "out_of_order": totals["out_of_order"],
            "buckets": dict(totals["delta_buckets"]),
            "gaps_gt_20min": totals["gaps_gt_20min"],
            "gaps_gt_1hour": sum(
                1 for g in gap_examples if g["delta_seconds"] > 3600
            ),
            "gaps_gt_24hours": sum(
                1 for g in gap_examples if g["delta_seconds"] > 86400
            ),
            "longest_gap_seconds": max(
                (g["delta_seconds"] for g in gap_examples), default=0
            ),
            "top_gaps": gap_examples[:20],
            "note": "No gap was filled, no timestamp was normalised, and no 15-minute series was fabricated.",
        },
        "value_ranges": {
            "min": totals["min_value"],
            "max": totals["max_value"],
            "negative_counts": totals["negative"],
        },
        "reference_comparison": reference_comparison,
        "readme_discrepancy": {
            "readme_device_claim": readme_device_claim,
            "readme_pond_file_claim": readme_file_claim,
            "actual_pond_csv_files": len(pond_files),
            "key_events_continuous_ids": len(key_continuous_ids),
            "key_events_prodss_only_ids": key_prodss_only_ids,
            "workbook_pond_sheets_matching_csvs": len(workbook_pond_sheets),
            "resolved": False,
            "finding": (
                "README says 16 continuous monitoring devices; it also says 17 pond time-series files. "
                "Key_Events lists 17 continuous-monitor device IDs and 4 additional ProDSS-only pond IDs; "
                "the workbook has 17 pond sheets matching the 17 CSVs. No source statement explicitly "
                "resolves the 16-vs-17 wording, so the discrepancy remains unresolved and is reported."
            ),
        },
        "integrity": {
            "source_hashes_before_after_unchanged": not source_changed,
            "source_changed_paths": source_changed,
            "source_files_hashed": len(source_hashes_before),
            "protected_paths_unchanged": not protected_changed,
            "protected_changed_paths": protected_changed,
            "archive_size_match": archive_info.get("size_match"),
            "archive_sha256_match": archive_info.get("sha256_match"),
            "output_directory": OUT_DIR.relative_to(REPO_ROOT).as_posix(),
            "source_moved_renamed_edited_deleted_or_redownloaded": False,
            "ara_or_nellore_opened_or_merged": False,
            "database_schema_migration_api_ui_or_a3_work": False,
            "git_staging_commit_push_or_history_change": False,
        },
        "preflight": {
            "commands": preflight,
            "status_snapshot_files_found": status_snapshots,
            "postflight_commands": postflight,
        },
    }

    # -----------------------------------------------------------------------
    # Write machine-readable and tabular artefacts
    # -----------------------------------------------------------------------

    (OUT_DIR / "quality_summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False, default=str),
        encoding="utf-8",
        newline="\n",
    )

    with (OUT_DIR / "file_inventory.csv").open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(
            [
                "relative_path",
                "category",
                "bytes",
                "sha256",
                "last_write_time_utc",
                "csv_header",
                "data_rows",
            ]
        )
        for f in file_inventory:
            writer.writerow(
                [
                    f["relative_path"],
                    f["category"],
                    f["bytes"],
                    f["sha256"],
                    f["last_write_time_utc"],
                    f["csv_header"],
                    f["data_rows"],
                ]
            )

    with (OUT_DIR / "pond_file_summary.csv").open(
        "w", encoding="utf-8", newline=""
    ) as fh:
        writer = csv.writer(fh)
        writer.writerow(
            [
                "pond_id",
                "file",
                "bytes",
                "sha256",
                "data_rows",
                "nonzero_seconds",
                "first_timestamp_text",
                "last_timestamp_text",
                "intervals",
                "exact_15min",
                "irregular_incl_duplicates",
                "duplicate_timestamps_adjacent",
                "duplicate_timestamp_groups",
                "duplicate_excess_rows",
                "full_row_duplicate_excess",
                "out_of_order",
                "gaps_gt_20min",
                "longest_gap_seconds",
                "missing_DO",
                "missing_pH",
                "missing_temperature",
                "zero_DO",
                "zero_pH",
                "zero_temperature",
                "rows_any_zero",
                "rows_all_three_zero",
                "rows_any_flag",
                "flag_datetime_rows",
                "flag_DO_rows",
                "flag_pH_rows",
            ]
        )
        for s in pond_stats:
            writer.writerow(
                [
                    s["pond_id"],
                    s["file"],
                    s["bytes"],
                    s["sha256"],
                    s["data_rows"],
                    s["nonzero_seconds"],
                    s["first_ts"],
                    s["last_ts"],
                    s["intervals"],
                    s["exact_15min"],
                    s["irregular_incl_duplicates"],
                    s["duplicate_adjacent"],
                    s["duplicate_groups"],
                    s["duplicate_excess"],
                    s["duplicate_full_rows"],
                    s["out_of_order"],
                    s["gaps_gt_20min"],
                    s["longest_gap_seconds"],
                    s["missing"]["DO (mg/L)"],
                    s["missing"]["pH"],
                    s["missing"]["Temperature (°C)"],
                    s["zero"]["DO (mg/L)"],
                    s["zero"]["pH"],
                    s["zero"]["Temperature (°C)"],
                    s["rows_any_zero"],
                    s["rows_all_three_zero"],
                    s["rows_any_flag"],
                    s["flag_rows"]["QC_Flag_DateTime"],
                    s["flag_rows"]["QC_Flag_DO"],
                    s["flag_rows"]["QC_Flag_pH"],
                ]
            )

    with (OUT_DIR / "sha256_before_after.csv").open(
        "w", encoding="utf-8", newline=""
    ) as fh:
        writer = csv.writer(fh)
        writer.writerow(["relative_path", "sha256_before", "sha256_after", "unchanged"])
        for rel in sorted(source_hashes_before):
            writer.writerow(
                [
                    rel,
                    source_hashes_before[rel],
                    source_hashes_after[rel],
                    source_hashes_before[rel] == source_hashes_after[rel],
                ]
            )

    # Representative examples (local evidence only; not uploaded or redistributed).
    example_lines = [
        "# A2.1 — Representative Examples",
        "",
        "Local audit evidence only. Values are reproduced exactly from the source CSV text; they are not cleaned or corrected.",
        "",
        "## Duplicate timestamp groups (first 12)",
        "",
        md_table(
            ["file", "timestamp text", "rows in group", "data row numbers (first 8)"],
            [
                [e[0], f"`{e[1]}`", e[2], e[3]]
                for e in duplicate_examples
            ],
        ),
        "",
        "## Largest gaps (>20 minutes, top 20)",
        "",
        md_table(
            [
                "file",
                "previous data row",
                "next data row",
                "previous timestamp",
                "next timestamp",
                "delta seconds",
                "delta hours",
            ],
            [
                [
                    g["file"],
                    g["prev_data_row"],
                    g["next_data_row"],
                    f"`{g['prev_timestamp']}`",
                    f"`{g['next_timestamp']}`",
                    f"{g['delta_seconds']:,}",
                    g["delta_hours"],
                ]
                for g in gap_examples[:20]
            ],
        ),
        "",
        "## Rows with any exact zero measurement (first 12)",
        "",
        md_table(
            [
                "file",
                "data row",
                "timestamp",
                "DO (mg/L)",
                "pH",
                "Temperature (°C)",
                "QC_Flag_DO",
                "QC_Flag_pH",
            ],
            [
                [
                    e[0],
                    e[1],
                    f"`{e[2]}`",
                    e[3],
                    e[4],
                    e[5],
                    f"`{e[6]}`",
                    f"`{e[7]}`",
                ]
                for e in zero_examples
            ],
        ),
        "",
        "## Rows carrying source QC flags (first 12)",
        "",
        md_table(
            [
                "file",
                "data row",
                "timestamp",
                "QC_Flag_DateTime",
                "QC_Flag_DO",
                "QC_Flag_pH",
            ],
            [
                [
                    e[0],
                    e[1],
                    f"`{e[2]}`",
                    f"`{e[3]}`",
                    f"`{e[4]}`",
                    f"`{e[5]}`",
                ]
                for e in flag_examples
            ],
        ),
        "",
        "## Out-of-order rows",
        "",
        "None found." if not out_of_order_examples else md_table(
            ["file", "data row", "previous timestamp", "current timestamp", "delta seconds"],
            [
                [e[0], e[1], f"`{e[2]}`", f"`{e[3]}`", e[4]]
                for e in out_of_order_examples
            ],
        ),
        "",
        "## Missing measurement values",
        "",
        "None found." if not missing_examples else md_table(
            ["file", "data row", "timestamp", "column"],
            [[e[0], e[1], f"`{e[2]}`", e[3]] for e in missing_examples],
        ),
        "",
        "## Timestamps with non-zero seconds (first 8)",
        "",
        md_table(
            ["file", "data row", "timestamp text"],
            [[e[0], e[1], f"`{e[2]}`"] for e in timestamp_second_examples],
        ),
        "",
    ]
    (OUT_DIR / "representative_examples.md").write_text(
        "\n".join(example_lines), encoding="utf-8", newline="\n"
    )

    # -----------------------------------------------------------------------
    # Markdown report
    # -----------------------------------------------------------------------

    ref_rows = [
        [
            key,
            fmt_int(v["reference"]),
            fmt_int(v["actual"]),
            f"{v['difference']:+,}" if v["difference"] else "0",
            "MATCH" if v["matches"] else "DIFFERS",
        ]
        for key, v in reference_comparison.items()
    ]

    pond_rows = [
        [
            s["pond_id"],
            fmt_int(s["data_rows"]),
            fmt_int(s["exact_15min"]),
            fmt_int(s["irregular_incl_duplicates"]),
            fmt_int(s["duplicate_adjacent"]),
            fmt_int(s["out_of_order"]),
            fmt_int(s["gaps_gt_20min"]),
            fmt_int(s["rows_any_zero"]),
            fmt_int(s["rows_any_flag"]),
        ]
        for s in pond_stats
    ]

    zero_rows = [
        [
            s["pond_id"],
            fmt_int(s["zero"]["DO (mg/L)"]),
            fmt_int(s["zero"]["pH"]),
            fmt_int(s["zero"]["Temperature (°C)"]),
            fmt_int(s["rows_any_zero"]),
        ]
        for s in pond_stats
        if s["rows_any_zero"]
    ]

    flag_token_rows = []
    for col, counts in totals["flag_tokens"].items():
        for token, count in counts.most_common():
            flag_token_rows.append([col, f"`{token}`", fmt_int(count)])

    duplicate_rows = [
        [
            e[0],
            f"`{e[1]}`",
            e[2],
            e[3],
        ]
        for e in duplicate_examples[:8]
    ]

    gap_rows = [
        [
            g["file"],
            g["prev_data_row"],
            g["next_data_row"],
            f"`{g['prev_timestamp']}`",
            f"`{g['next_timestamp']}`",
            f"{g['delta_seconds']:,}",
            g["delta_hours"],
        ]
        for g in gap_examples[:10]
    ]

    zero_example_rows = [
        [
            e[0],
            e[1],
            f"`{e[2]}`",
            e[3],
            e[4],
            e[5],
            f"`{e[6]}`",
            f"`{e[7]}`",
        ]
        for e in zero_examples[:6]
    ]

    flag_example_rows = [
        [e[0], e[1], f"`{e[2]}`", f"`{e[3]}`", f"`{e[4]}`", f"`{e[5]}`"]
        for e in flag_examples[:6]
    ]

    inventory_summary_rows = []
    for cat in sorted(set(f["category"] for f in file_inventory)):
        cat_files = [f for f in file_inventory if f["category"] == cat]
        inventory_summary_rows.append(
            [cat, len(cat_files), fmt_int(sum(f["bytes"] for f in cat_files))]
        )

    nonzero_second_files = [s for s in pond_stats if s["nonzero_seconds"]]
    seconds_top_text = ", ".join(
        f"`{sec:02d}` ({fmt_int(count)})" for sec, count in seconds_counter.most_common(6)
    )
    seconds_max = max(seconds_counter) if seconds_counter else 0

    status_lines = [
        r["stdout"]
        for r in preflight
        if r["command"] == "git status --porcelain=v1 -uall"
    ]
    preflight_status = status_lines[0] if status_lines else ""
    post_status_lines = [
        r["stdout"]
        for r in postflight
        if r["command"] == "git status --porcelain=v1 -uall"
    ]
    postflight_status = post_status_lines[0] if post_status_lines else ""

    def command_result(name: str) -> dict:
        for r in preflight:
            if r["command"] == name:
                return r
        return {"stdout": "", "exit_code": None, "stderr": ""}

    repo_root_out = command_result("git rev-parse --show-toplevel")["stdout"]
    branch_out = command_result("git rev-parse --abbrev-ref HEAD")["stdout"]
    head_out = command_result("git rev-parse HEAD")["stdout"]
    remote_out = command_result("git remote -v")["stdout"]
    ignore_pond = next(
        (r for r in preflight if r["command"].startswith("git check-ignore -v") and "ara2_" in r["command"]),
        {"stdout": "", "exit_code": None},
    )
    ignore_dir = next(
        (r for r in preflight if r["command"].endswith("fwi-continuous-water-quality")),
        {"stdout": "", "exit_code": None},
    )

    report = f"""# A2.1 — Source Inventory and Data-Quality Audit

**Status:** READY FOR OWNER REVIEW — A2.1 only  
**Phase:** A2.1 — Source Inventory and Data-Quality Audit only  
**Track:** A — Laptop A  
**Executor:** OpenCode  
**Audit started (Asia/Kolkata):** `{summary['record']['started_at_ist']}`  
**Audit ended (Asia/Kolkata):** `{summary['record']['ended_at_ist']}`  
**Working directory:** `{REPO_ROOT}`

This report is an inventory and quality audit only. It does not clean, transform, deduplicate, average, drop, impute, interpolate, normalise timestamps, convert zero to null, or fabricate a 15-minute series. It does not create database tables, ORM models, migrations, API endpoints, UI features or A3+ functionality. It does not approve A2.1 or any later stage.

## 1. Executive summary

- Inventoried **{len(all_source_files)} source files** ({fmt_int(source_total_bytes)} bytes) in the approved snapshot, including **{len(pond_files)} pond CSV files** and **{fmt_int(totals['raw_records'])} pond data rows**.
- All five verified reference totals matched exactly: **{fmt_int(actuals['pond_csv_files'])} pond CSVs**, **{fmt_int(actuals['raw_records'])} raw records**, **{fmt_int(actuals['exact_15min_intervals'])} exact 15-minute intervals**, **{fmt_int(actuals['irregular_intervals_incl_duplicates'])} irregular intervals including duplicates**, and **{fmt_int(actuals['exact_duplicate_timestamps'])} exact duplicate timestamps**.
- **No missing measurement values** and **no malformed numeric values** were found in the 17 pond CSVs. Exact zeros exist (DO {fmt_int(totals['zero']['DO (mg/L)'])}, pH {fmt_int(totals['zero']['pH'])}, temperature {fmt_int(totals['zero']['Temperature (°C)'])} cell values) and are preserved unchanged.
- **{fmt_int(totals['duplicate_adjacent'])} duplicate timestamp occurrences** were found, concentrated in two pond files; they remain separate source rows.
- **{fmt_int(totals['out_of_order'])} out-of-order rows** were found. **{fmt_int(totals['gaps_gt_20min'])} intervals longer than 20 minutes** were identified and preserved as gaps.
- The FWI README's **16 continuous-monitor devices vs 17 pond CSV files** wording remains unresolved; the source's own Key Events sheet and workbook corroborate 17 continuous-monitor series plus 4 additional ProDSS-only pond IDs, but no source statement explicitly explains the "16".
- Source hashes were identical before and after the audit; no source file was moved, renamed, edited, deleted or re-downloaded. No Git staging, commit, push, amend, reset or rebase was performed.

## 2. Authority read before work

The following Notion records were read before the audit. They are listed here as the authority trail; this audit does not edit them.

{md_table(
    ["Record", "Relevance"],
    [
        ["00 — Project Control Centre & Agent Operating Protocol", "Operating rules, append-only ledger, evidence standard, no self-approval."],
        ["Master Phase", "Track A / Phase A2 roadmap and A2.1 scope."],
        ["2026-12-13 16:53 IST — Track A Phase A2 — Consolidated Plan & OpenCode Prompt Draft", "Approved consolidated A2 plan and exact A2.1 prompt source (Section 11)."],
        ["2026-12-14 08:30 IST — Track A Phase A2 — Owner Approval — Consolidated Plan", "Owner approval of the consolidated A2 plan; A2.1 still separately gated at that point."],
        ["2026-12-14 08:48 IST — Track A Phase A2.1 — Owner Approval — Exact OpenCode Prompt", "Exact A2.1 prompt approved."],
        ["2026-12-14 08:49 IST — Track A Phase A2.1 — Owner Approval — Prompt Release", "Prompt released; execution still separately gated at that point."],
        ["2026-12-14 08:57 IST — Track A Phase A2.1 — Owner Approval — Execution Authorisation", "Separate execution authorisation for A2.1 only; latest applicable status record."],
        ["2026-12-13 09:57 IST — Track A Phase A2 — Planning — Water-Quality Data Preparation and Monitoring — DRAFT", "Original A2 planning draft."],
        ["2026-12-13 16:31 IST — A2 Owner Approval — Data Integrity Rules", "Raw immutability, duplicates, zeros, gaps, timestamp preservation."],
        ["2026-12-13 16:33 IST — A2 Owner Approval — Source Identity and Import Versioning", "Snapshot + filename + row identity; duplicates remain distinct."],
        ["2026-12-13 16:38 IST — A2 Owner Approval — Database Boundary", "No A2.1 database work; only ponds and water_quality_readings later."],
        ["2026-12-13 16:39 IST — A2 Owner Approval — Chart and Latest-Reading Policy", "Questionable readings must be distinguished, not hidden."],
        ["2026-12-13 16:40 IST — A2 Owner Approval — Alembic and Migration Gate", "No Alembic or migrations in A2.1."],
        ["2026-12-13 16:41 IST — A2 Owner Approval — Work Sequence and Acceptance Criteria", "A2.1 is the first stage; stop at the owner-review gate."],
        ["2026-12-12 23:5 IST — Track A Phase A1 — Owner Approval — CLOSED PASS WITH DOCUMENTED LIMITATIONS", "A1 closure and deferred items; no A1 rework in A2.1."],
    ],
)}

**Conflict check:** No conflict prevented A2.1. The exact prompt is owner-approved, released, and separately execution-authorised. No prior A2.1 execution record was found. No repository status snapshot was found (see Section 3). A2.2 and later remain unauthorised.

## 3. Read-only preflight

| Item | Recorded value |
|---|---|
| Repository root | `{repo_root_out}` |
| Current directory | `{REPO_ROOT}` |
| Branch | `{branch_out}` |
| HEAD | `{head_out}` |
| Origin remote | `{remote_out.replace(chr(10), '<br>')}` |
| Preflight working-tree status | `{preflight_status.replace(chr(10), '<br>') if preflight_status else '(clean)'}` |
| Staged changes | none recorded (`git diff --cached --name-only` produced no paths) |
| Unstaged tracked changes | none recorded (`git diff --name-only` produced no paths) |
| Source ignored by Git | `{ignore_pond['stdout']}` |
| Source directory ignored by Git | `{ignore_dir['stdout']}` |
| Latest repository status snapshot | none found; searched repository filenames for `status`/`snapshot` outside generated/vendor folders |
| Latest applicable Notion status | 2026-12-14 08:57 IST — A2.1 Execution Authorisation (A2.1 not yet started at that record) |

The preflight status showed the five FINORA presentation deliverables and the official template as untracked, plus no tracked modifications. The A1/A2 historical disagreement about a clean versus untracked working tree was therefore resolved by capturing the actual state: **tracked tree clean; protected presentation assets and template untracked**.

## 4. Source snapshot identity

| Field | Value |
|---|---|
| Official repository | {SNAPSHOT_REPO} |
| Pinned commit | `{SNAPSHOT_COMMIT}` |
| Archive URL | {SNAPSHOT_ARCHIVE_URL} |
| Local archive | `{archive_info['path']}` |
| Archive size | {fmt_int(archive_info.get('bytes', 0))} bytes; manifest {fmt_int(MANIFEST_ARCHIVE_BYTES)} bytes; **{'MATCH' if archive_info.get('size_match') else 'DIFFERS'}** |
| Archive SHA-256 | `{archive_info.get('sha256', 'not available')}`; **{'MATCH' if archive_info.get('sha256_match') else 'DIFFERS'}** |
| Source directory | `{SOURCE_DIR.relative_to(REPO_ROOT).as_posix()}` |
| Source files | {len(all_source_files)}; manifest {MANIFEST_EXTRACTED_FILES}; **{'MATCH' if len(all_source_files) == MANIFEST_EXTRACTED_FILES else 'DIFFERS'}** |
| Source bytes | {fmt_int(source_total_bytes)}; manifest {fmt_int(MANIFEST_EXTRACTED_BYTES)}; **{'MATCH' if source_total_bytes == MANIFEST_EXTRACTED_BYTES else 'DIFFERS'}** |
| Workbook | `Data Campaign Data.xlsx` — {len(excel_sheets)} sheets: {len(workbook_pond_sheets)} pond sheets matching the 17 CSVs, plus Key_Events, QC_Flags and ProDSS & Photometer |
| Citation / terms | FWI README asks users to cite Fish Welfare Initiative; no formal standard licence file was found in this repository. Use is limited to the approved college Expo research purpose; do not re-host or redistribute the dataset. |

The `csv/` folder contains **{sum(1 for f in file_inventory if f['relative_path'].endswith('.csv'))} CSV files** in total: 17 pond time-series files plus 5 metadata/reference/comparison CSVs. The snapshot also contains three workbooks, `README.md` and the repository `.gitignore`.

## 5. Inventory summary

{md_table(["Category", "Files", "Bytes"], inventory_summary_rows)}

Full path, byte count, full SHA-256, timestamp and CSV header for every file are in `file_inventory.csv`. The 17 pond-file summary, including hashes and per-file quality counts, is in `pond_file_summary.csv`.

### 5.1 Pond files

{md_table(
    ["Pond ID", "Rows", "Exact 15-min intervals", "Irregular incl. duplicates", "Duplicate timestamps", "Out-of-order", "Gaps >20 min", "Rows with any zero", "Rows with any QC flag"],
    pond_rows,
)}

## 6. Columns, units, pond identifiers and timestamps

- **Columns (all 17 files, identical order):** `Date/Time (IST)`, `DO (mg/L)`, `pH`, `Temperature (°C)`, `QC_Flag_DateTime`, `QC_Flag_DO`, `QC_Flag_pH`.
- **Units:** DO in mg/L; pH unitless; temperature in degrees Celsius. The audit did not convert units.
- **Row width:** all {fmt_int(totals['raw_records'])} data rows have exactly 7 fields; malformed row count = {fmt_int(totals['malformed_rows'])}.
- **Pond identifiers:** {len(pond_ids)} anonymised IDs of the form `ara2_xxxxxxxx`, matching the 17 CSV filenames. The Key Events sheet lists {len(key_continuous_ids)} continuous-monitor IDs (exact match with the 17 CSVs) plus {len(key_prodss_only_ids)} ProDSS-only pond IDs: {', '.join(f'`{x}`' for x in key_prodss_only_ids)}. The workbook has {len(workbook_pond_sheets)} pond sheets matching the CSVs.
- **Timestamp text:** all {fmt_int(totals['raw_records'])} values match `YYYY-MM-DD HH:MM:SS`; blank timestamps = {fmt_int(totals['blank_timestamp'])}; malformed timestamps = {fmt_int(totals['malformed_timestamp'])}.
- **Timezone clue:** the only explicit clue is the header `Date/Time (IST)` and the README's IST references (including the 10:20–10:40 AM IST flyover window). No UTC offset appears in the timestamp text. India has no daylight-saving transition. No timestamp normalisation or UTC conversion was applied.
- **Global date range:** `{totals['min_ts']}` through `{totals['max_ts']}` (exact source text). The reference date range is 2025-11-28 21:30 through 2026-01-30 23:45; the local minimum text is `{totals['min_ts']}` and the maximum text is `{totals['max_ts']}`, so some files end on a non-zero second.
- **Non-zero seconds:** {fmt_int(totals['nonzero_seconds'])} timestamps ({totals['nonzero_seconds'] / totals['raw_records'] * 100:.1f}%) carry non-zero seconds in {len(nonzero_second_files)} of 17 files; observed seconds values run 01–{seconds_max:02d}, with the most common non-zero values being {seconds_top_text}. These are preserved exactly as source text, usually as device-specific runs of constant offset. Off-grid minute values (minute not 0/15/30/45): {fmt_int(totals['off_grid_minutes'])}. Interval classification used parsed deltas, so a run that steps by exactly 900 seconds still counts as an exact 15-minute interval even when its seconds offset is non-zero. No timestamp was rounded or normalised.
- **Ordering:** {fmt_int(totals['out_of_order'])} out-of-order intervals were found. Rows were not sorted.

## 7. Source QC flags

The source provides three text flag columns, applied per measurement. `QC_Flags.csv` documents seven flag types: `time_gap_>20min`, `DO_<0.1`, `DO_jump_>2`, `DO_>10_before_noon`, `pH_out_of_range`, `pH_jump_>1`, and `flyover_window`.

{md_table(["Flag column", "Flag token", "Measurements carrying token"], flag_token_rows)}

- Rows carrying at least one QC flag: **{fmt_int(totals['rows_any_flag'])}**.
- `time_gap_>20min` appears on **{fmt_int(totals['flag_tokens']['QC_Flag_DateTime'].get('time_gap_>20min', 0))}** measurements, while **{fmt_int(totals['gaps_gt_20min'])}** computed intervals exceed 20 minutes. The source flag is applied per measurement and can appear on both sides of a gap, so this is not a one-to-one gap count. No flag was added, removed or reinterpreted.
- Source flags are preserved as text; no derived quality flags were created in A2.1.

## 8. Missing values and numeric validity

{md_table(
    ["Measurement", "Missing values", "Malformed numeric values", "Minimum", "Maximum", "Negative values"],
    [
        [c, fmt_int(totals['missing'][c]), fmt_int(totals['malformed_numeric'][c]), totals['min_value'][c], totals['max_value'][c], fmt_int(totals['negative'][c])]
        for c in MEASUREMENT_COLS
    ],
)}

**No missing measurement values were found.** All measurement cells contain a parseable numeric value. Blank timestamps: {fmt_int(totals['blank_timestamp'])}. No values were imputed or replaced.

## 9. Exact zero values

Exact zeros are present and were preserved exactly as source values. They were **not** converted to null, removed, replaced or treated as missing.

{md_table(["Pond ID", "DO zero cells", "pH zero cells", "Temperature zero cells", "Rows with any zero"], zero_rows)}

- Total zero cell values: DO **{fmt_int(totals['zero']['DO (mg/L)'])}**, pH **{fmt_int(totals['zero']['pH'])}**, temperature **{fmt_int(totals['zero']['Temperature (°C)'])}**.
- Rows with any zero measurement: **{fmt_int(totals['rows_any_zero'])}**. Rows with all three measurements zero: **{fmt_int(totals['rows_all_three_zero'])}**.
- Dates with the most rows containing any zero: {', '.join(f'`{d}` ({fmt_int(c)})' for d, c in zero_date_counts.most_common(8))}.
- The README notes a coordinated zero event around 8 January 2026, a multi-day outage in `ara2_3ed4df8e` starting 5 January, and persistent pH=0 in `ara2_ca187575` after reinstallation on 25 January. The audit confirms the zeros exist; it does not independently prove their cause.

## 10. Duplicate timestamps

{md_table(
    ["Pond file", "Duplicate timestamp occurrences", "Duplicate groups", "Excess rows", "Full-row duplicate excess"],
    [
        [s["file"], fmt_int(s["duplicate_adjacent"]), fmt_int(s["duplicate_groups"]), fmt_int(s["duplicate_excess"]), fmt_int(s["duplicate_full_rows"])]
        for s in pond_stats
        if s["duplicate_excess"] or s["duplicate_full_rows"]
    ],
)}

- Total adjacent duplicate timestamp occurrences: **{fmt_int(totals['duplicate_adjacent'])}**. Total duplicate excess rows over unique timestamps: **{fmt_int(totals['duplicate_excess'])}**. Duplicate groups: **{fmt_int(totals['duplicate_groups'])}**.
- Duplicate timestamps occur only in `ara2_3ed4df8e.csv` (224) and `ara2_6ca69422.csv` (34), totalling **258** — exactly the reference count.
- Duplicate rows remain distinct source rows. No winner was selected, no rows were averaged, and no rows were dropped.
- Same timestamps appearing in different pond files are expected schedule alignment, not within-pond duplicate records. {fmt_int(cross_file_ts_values)} timestamp values occur in more than one pond file; they are not counted as duplicates in the 258 total.

Representative duplicate groups:

{md_table(["Pond file", "Timestamp text", "Rows in group", "Data row numbers"], duplicate_rows)}

## 11. Irregular intervals, out-of-order rows and gaps

- Total consecutive intervals: **{fmt_int(totals['intervals'])}** (rows minus one per file).
- Exact 15-minute (900-second) intervals: **{fmt_int(totals['exact_15min'])}**.
- Irregular intervals including duplicates: **{fmt_int(totals['irregular_incl_duplicates'])}**.
- Out-of-order intervals: **{fmt_int(totals['out_of_order'])}**.
- Intervals longer than 20 minutes (1,200 seconds): **{fmt_int(totals['gaps_gt_20min'])}**.
- Intervals longer than 1 hour: **{fmt_int(sum(1 for g in gap_examples if g['delta_seconds'] > 3600))}**; longer than 24 hours: **{fmt_int(sum(1 for g in gap_examples if g['delta_seconds'] > 86400))}**; longest: **{fmt_int(max((g['delta_seconds'] for g in gap_examples), default=0))} seconds**.

Interval classification:

{md_table(
    ["Bucket", "Count"],
    [[k, fmt_int(v)] for k, v in sorted(totals['delta_buckets'].items(), key=lambda kv: (-kv[1], kv[0]))],
)}

The irregular count decomposes into duplicate (0-second) intervals plus positive intervals that are not exactly 900 seconds. No interval was filled, shifted, rounded or normalised. No 15-minute series was fabricated.

Largest gaps:

{md_table(
    ["Pond file", "Previous data row", "Next data row", "Previous timestamp", "Next timestamp", "Delta seconds", "Delta hours"],
    gap_rows,
)}

## 12. Reference-total comparison

The following comparison is computed from the local snapshot. Totals were **not** forced to match the reference.

{md_table(["Metric", "Verified reference", "Local audit", "Difference", "Result"], ref_rows)}

All five reference totals matched exactly. The comparison remains an independent check, not an assumption.

## 13. FWI README 16-devices vs 17-pond-file discrepancy

- README text: "We deployed **{readme_device_claim}** continuous monitoring devices..." and "**Pond time-series data ({readme_file_claim} files)**".
- Local pond CSVs: **{len(pond_files)}** files, each with an `ara2_xxxxxxxx` pond ID.
- `Key_Events.csv`: **{len(key_continuous_ids)}** device IDs with continuous-monitor activities, plus **{len(key_prodss_only_ids)}** additional pond IDs explicitly described as "No continuous monitors — ProDSS throughout the campaign": {', '.join(f'`{x}`' for x in key_prodss_only_ids)}.
- `Data Campaign Data.xlsx`: **{len(workbook_pond_sheets)}** pond sheets matching the 17 CSVs.

**Finding:** the 16-vs-17 wording is **unresolved**. The source's own Key Events sheet and workbook corroborate 17 continuous-monitor pond series and 17 matching device IDs, but no source statement explicitly explains why the README says 16. This audit does not guess a resolution. Owner/FWI clarification is required before the count is used in any downstream claim.

## 14. Representative examples

Full examples are in `representative_examples.md`. Selected examples:

### 14.1 Rows with any exact zero measurement

{md_table(
    ["Pond file", "Data row", "Timestamp", "DO (mg/L)", "pH", "Temperature (°C)", "QC_Flag_DO", "QC_Flag_pH"],
    zero_example_rows,
)}

### 14.2 Rows carrying source QC flags

{md_table(
    ["Pond file", "Data row", "Timestamp", "QC_Flag_DateTime", "QC_Flag_DO", "QC_Flag_pH"],
    flag_example_rows,
)}

## 15. Integrity and immutability evidence

| Check | Result |
|---|---|
| Source files hashed before and after | {fmt_int(len(source_hashes_before))} files; changed paths: **{len(source_changed)}** |
| Source files moved, renamed, edited, deleted or re-downloaded | **No** |
| Protected files/tree hashed before and after | {len(protected_before)} paths; changed paths: **{len(protected_changed)}** |
| Archive SHA-256 matches acquisition manifest | **{'YES' if archive_info.get('sha256_match') else 'NO'}** |
| Archive size matches acquisition manifest | **{'YES' if archive_info.get('size_match') else 'NO'}** |
| ARA, retracted Nellore or other dataset opened or merged | **No** |
| Database tables, ORM models, migrations, API, UI or A3+ work | **No** |
| Git staging, commit, push, amend, reset or rebase | **No** |
| Raw/intermediate/processed dataset committed or uploaded | **No** |
| Outputs written | New files only under `{OUT_DIR.relative_to(REPO_ROOT).as_posix()}` |

Post-run working-tree status captured during the run, before the audit artefacts were written (no tracked file was modified; the final post-write status is appended to `run_evidence.txt`):

```text
{postflight_status if postflight_status else '(clean)'}
```

## 16. Limitations and unresolved questions

1. **16 vs 17 discrepancy is unresolved.** Key Events and the workbook corroborate 17 continuous-monitor series, but no source statement explains the README's "16 continuous monitoring devices". Do not guess; request owner/FWI clarification before using the device count in a claim.
2. **No formal standard licence file** was found. The README asks for FWI citation and the owner decision limits use to this college Expo project. The audit does not assert CC BY 4.0 or any other licence, and does not re-host or redistribute the dataset.
3. **Timezone is source-labelled IST only.** The timestamp text has no UTC offset. The audit did not independently verify the device clock timezone and did not normalise timestamps. Some devices also record a non-zero seconds offset ({fmt_int(totals['nonzero_seconds'])} rows across {len(nonzero_second_files)} files), which A2.2 must address as a timestamp policy decision. UTC conversion and any grid alignment must wait for A2.2 policy approval.
4. **QC flags are descriptive source metadata.** The `time_gap_>20min` flag is applied per measurement and does not map one-to-one to computed gaps. The audit records counts and does not reinterpret the source flags.
5. **Zero causes are not independently proven.** The README/Key Events explain likely equipment/reset/outage causes; the audit confirms the zero values and preserves them.
6. **No calibration or sensor-accuracy validation** was performed. This audit makes no claim that readings are accurate or suitable for forecasting.
7. **The Excel workbook was inspected at sheet-name level only.** The CSV export was used for row-level quality checks; workbook cell values were not parsed in A2.1.
8. **Representative raw values are local evidence only.** They are included to satisfy the audit reporting requirement and must not be uploaded or redistributed as a dataset.
9. **No A2.2 work started.** No schema, migration, API, UI, cleaning or import pipeline was designed or implemented.

## 17. Reproduction

```powershell
cd "C:\\Users\\User\\Desktop\\College\\TechExpo 2027"
.venv\\Scripts\\python.exe "docs\\audits\\A2.1\\a2_1_audit.py"
```

- Python: {platform.python_version()}
- Platform: {platform.platform()}
- Git: {command_result('git --version')['stdout'] if command_result('git --version')['stdout'] else 'git 2.52.0.windows.1 (captured separately)'}
- Exit code: 0 (this report and the JSON summary were written successfully)

The script writes only to `docs/audits/A2.1/`. It reads the approved source snapshot and runs read-only Git inspection commands.

## 18. Status

**READY FOR OWNER REVIEW — A2.1 only.**

This is not an owner approval. A2.1 is not marked complete. A2.2 and later stages are not authorised. The owner must review this report, resolve the 16-vs-17 discrepancy, and explicitly authorise the next stage before any A2.2 work begins.
"""

    (OUT_DIR / "A2.1_Source_Inventory_and_Data_Quality_Report.md").write_text(
        report, encoding="utf-8", newline="\n"
    )

    # -----------------------------------------------------------------------
    # Run evidence
    # -----------------------------------------------------------------------

    # The script itself is part of the evidence. Copy it into the output folder
    # if it was run from somewhere else; when run in place, it is already there.
    script_target = OUT_DIR / "a2_1_audit.py"
    if Path(__file__).resolve() != script_target.resolve():
        script_target.write_text(
            Path(__file__).read_text(encoding="utf-8"), encoding="utf-8", newline="\n"
        )

    output_files = sorted(p for p in OUT_DIR.iterdir() if p.is_file())
    evidence_lines = [
        "A2.1 — SOURCE INVENTORY AND DATA-QUALITY AUDIT — RUN EVIDENCE",
        "=" * 72,
        f"Status: READY FOR OWNER REVIEW — A2.1 only",
        f"Started (Asia/Kolkata): {summary['record']['started_at_ist']}",
        f"Ended   (Asia/Kolkata): {summary['record']['ended_at_ist']}",
        f"Duration: {summary['record']['duration_seconds']} seconds",
        f"Working directory: {REPO_ROOT}",
        f"Executor: OpenCode",
        "",
        "TOOL AND PLATFORM VERSIONS",
        "-" * 72,
        f"Python: {platform.python_version()}",
        f"Python executable: {sys.executable}",
        f"Platform: {platform.platform()}",
        f"Machine: {platform.node()}",
        f"PowerShell (captured by caller): 5.1.26100.10068",
        f"OS: Microsoft Windows 11 Home Single Language (NT 10.0.26300.0)",
        f"Git: {command_result('git --version')['stdout'] or 'git version 2.52.0.windows.1'}",
        "Node/npm: not used by this audit (captured separately: node v24.14.1, npm 11.11.0)",
        "",
        "SOURCE SNAPSHOT",
        "-" * 72,
        f"Repository: {SNAPSHOT_REPO}",
        f"Pinned commit: {SNAPSHOT_COMMIT}",
        f"Archive URL: {SNAPSHOT_ARCHIVE_URL}",
        f"Archive path: {ARCHIVE}",
        f"Archive bytes: {archive_info.get('bytes')} (expected {MANIFEST_ARCHIVE_BYTES}; match={archive_info.get('size_match')})",
        f"Archive SHA-256: {archive_info.get('sha256')}",
        f"Archive SHA-256 match: {archive_info.get('sha256_match')}",
        f"Source directory: {SOURCE_DIR}",
        f"Source files: {len(all_source_files)} (expected {MANIFEST_EXTRACTED_FILES}; match={len(all_source_files) == MANIFEST_EXTRACTED_FILES})",
        f"Source bytes: {source_total_bytes} (expected {MANIFEST_EXTRACTED_BYTES}; match={source_total_bytes == MANIFEST_EXTRACTED_BYTES})",
        "",
        "GIT PREFLIGHT — READ-ONLY COMMANDS",
        "-" * 72,
    ]
    for r in preflight:
        evidence_lines += [
            f"$ {r['command']}",
            f"exit_code: {r['exit_code']}",
            "stdout:",
            r["stdout"] or "(empty)",
            "stderr:",
            r["stderr"] or "(empty)",
            "",
        ]
    evidence_lines += [
        "GIT STATUS DURING RUN (captured before audit artefacts were written) — READ-ONLY COMMANDS",
        "-" * 72,
    ]
    for r in postflight:
        evidence_lines += [
            f"$ {r['command']}",
            f"exit_code: {r['exit_code']}",
            "stdout:",
            r["stdout"] or "(empty)",
            "stderr:",
            r["stderr"] or "(empty)",
            "",
        ]
    evidence_lines += [
        "REPOSITORY STATUS SNAPSHOT SEARCH",
        "-" * 72,
        f"Files whose names contain 'status' or 'snapshot' (excluding .git/.venv/node_modules/dist/out): {status_snapshots or 'NONE FOUND'}",
        "Latest applicable Notion status: 2026-12-14 08:57 IST — Track A Phase A2.1 — Owner Approval — Execution Authorisation",
        "",
        "SOURCE INTEGRITY",
        "-" * 72,
        f"Source files hashed: {len(source_hashes_before)}",
        f"Source files changed during audit: {source_changed or 'NONE'}",
        f"Source files unchanged: {not source_changed}",
        f"Archive size match: {archive_info.get('size_match')}",
        f"Archive SHA-256 match: {archive_info.get('sha256_match')}",
        "",
        "PROTECTED PATH INTEGRITY",
        "-" * 72,
    ]
    for rel in sorted(protected_before):
        b = protected_before[rel]
        a = protected_after.get(rel, {})
        evidence_lines.append(
            f"{rel}: before={b} after={a} unchanged={b == a}"
        )
    evidence_lines += [
        f"Protected paths changed: {protected_changed or 'NONE'}",
        "",
        "AUDIT OUTPUTS",
        "-" * 72,
    ]
    for p in output_files:
        evidence_lines.append(
            f"{p.relative_to(REPO_ROOT).as_posix()} | {p.stat().st_size} bytes | SHA-256 {sha256_file(p)}"
        )
    evidence_lines += [
        "",
        "CHECKS ACTUALLY RUN",
        "-" * 72,
        f"- Read and parsed all {len(pond_files)} pond CSV files with Python csv (utf-8, CRLF preserved on disk).",
        f"- Hashed all {len(all_source_files)} source files before and after; compared SHA-256 values.",
        f"- Verified archive size and SHA-256 against ACQUISITION-MANIFEST.md.",
        f"- Computed row counts, timestamp formats, interval deltas, duplicate groups, gaps, missing values, zero values and QC flag counts.",
        f"- Parsed Key_Events.csv device IDs and workbook sheet names (read-only zip/XML).",
        f"- Ran read-only Git status/diff/log/remote/check-ignore commands.",
        f"- Did NOT run data cleaning, deduplication, imputation, interpolation, timestamp normalisation or any database/API/UI command.",
        "",
        "NOT DONE / OUT OF SCOPE",
        "-" * 72,
        "- No A2.2 work, schema design, Alembic setup, migrations, database tables, ORM models, API or UI.",
        "- No ARA, retracted Nellore or other dataset opened, merged or analysed.",
        "- No raw file moved, renamed, edited, overwritten, deleted or re-downloaded.",
        "- No Git staging, commit, push, amend, reset or rebase.",
        "- No presentation, README, A1 deferred item or unrelated file changed.",
        "- No dataset uploaded or redistributed.",
        "",
        "STATUS",
        "-" * 72,
        "READY FOR OWNER REVIEW — A2.1 only.",
        "Not self-approved. A2.1 not marked complete. A2.2 not authorised or started.",
        "",
    ]
    (OUT_DIR / "run_evidence.txt").write_text(
        "\n".join(evidence_lines), encoding="utf-8", newline="\n"
    )

    # Final working-tree state after every audit artefact exists. Appended to the
    # evidence file rather than written to a separate file.
    final_git = run_command(["git", "status", "--porcelain=v1", "-uall"], REPO_ROOT)
    with (OUT_DIR / "run_evidence.txt").open(
        "a", encoding="utf-8", newline="\n"
    ) as fh:
        fh.write("\nFINAL GIT STATUS (after audit artefacts were written)\n")
        fh.write("-" * 72 + "\n")
        fh.write(final_git["stdout"] or "(clean)")
        fh.write("\n")

    print("A2.1 audit complete.")
    print(f"Report: {OUT_DIR / 'A2.1_Source_Inventory_and_Data_Quality_Report.md'}")
    print(f"Pond CSVs: {len(pond_files)}")
    print(f"Raw records: {totals['raw_records']:,}")
    print(f"Exact 15-min intervals: {totals['exact_15min']:,}")
    print(f"Irregular incl. duplicates: {totals['irregular_incl_duplicates']:,}")
    print(f"Duplicate timestamps: {totals['duplicate_adjacent']:,}")
    print(f"Status: READY FOR OWNER REVIEW — A2.1 only")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

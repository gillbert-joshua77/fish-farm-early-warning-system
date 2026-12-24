"""Trusted historical completeness verification and proofs for A4.2.

This module performs read-only verification of the approved FINORA historical
evidence root: the pinned FWI archive, the acquisition manifest and the A2.1
source inventory. It generates a deterministic canonical record-set hash from
every preserved source row and issues signed completeness proofs tied to that
verified evidence.

Trust boundary
--------------
The trust root is fixed in this module: the approved relative evidence paths
and the pinned manifest, archive and inventory SHA-256 values. Public
verification functions accept only a repository root and derive the approved
paths themselves. Caller-supplied archive, manifest or inventory files cannot
issue an accepted proof unless they match the pinned evidence exactly.

Python code running in the same process with write access to module state can
change any Python value. This framework does not defend against hostile
in-process code. Private function names give no security isolation. A proof is
signed only inside ``verify_historical_completeness`` from the results of its
own verification of the pinned archive, manifest, inventory and pond CSVs; no
module function signs caller-supplied proof contents. The process-local HMAC
key stops proof replay after a process restart; it is not a hardware-backed
security boundary.

No database, network, migration or import behaviour happens here. The
canonical record-set hash has no independently pinned expected value and cannot
prove source authenticity by itself. It is not the archive SHA-256, a CSV
SHA-256, the prepared JSONL hash or the summary JSON hash.
"""

from __future__ import annotations

import csv
import hashlib
import hmac
import io
import json
import re
import secrets
import zipfile
import zlib
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path

from app.models.qc_rules import evaluate_measurement_qc

EVIDENCE_DOMAIN_HISTORICAL = "historical_archive"
EXPECTED_MEMBER_COUNT = 27
EXPECTED_CSV_COUNT = 22
EXPECTED_POND_CSV_COUNT = 17
EXPECTED_CSV_HEADER: tuple[str, ...] = (
    "Date/Time (IST)",
    "DO (mg/L)",
    "pH",
    "Temperature (°C)",
    "QC_Flag_DateTime",
    "QC_Flag_DO",
    "QC_Flag_pH",
)

# Approved FINORA source evidence root. These values are taken from the
# approved acquisition manifest and A2.1 source inventory.
APPROVED_ARCHIVE_RELATIVE_PATH = Path(
    "data/raw/_source-archives/"
    "Data-Campaign-Data-4cfa138e725db541e7ae14b89170909bef7dafb1.zip"
)
APPROVED_MANIFEST_RELATIVE_PATH = Path("data/raw/ACQUISITION-MANIFEST.md")
APPROVED_INVENTORY_RELATIVE_PATH = Path("docs/audits/A2.1/file_inventory.csv")
EXPECTED_ARCHIVE_SIZE_BYTES = 2_294_435
EXPECTED_ARCHIVE_SHA256 = (
    "B13E8DA14B14A339F1ACD13A7F3658150E4E96E8E01AD5C728BB0A49EABDDE52"
)
EXPECTED_MANIFEST_SHA256 = (
    "F8497F29027325009B9AF9EC421939EA5B404B08DC02B00612B98CF36A39FA48"
)
EXPECTED_INVENTORY_SHA256 = (
    "F2EA5B8FAC567ECA31B414EF5BA8064451D57CCD39ECB55881069ABE8C4A5973"
)

CANONICAL_HASH_PREFIX = b"FINORA-CANONICAL-RECORD-SET-V2\n"
PROOF_LIMITATIONS: tuple[str, ...] = (
    "The canonical record-set SHA-256 has no independently pinned expected value "
    "in FINORA evidence. It proves repeatability and internal consistency of the "
    "preserved record set only.",
    "The canonical record-set SHA-256 is not the original archive SHA-256, an "
    "individual CSV SHA-256, the prepared JSONL SHA-256 or the summary JSON SHA-256.",
    "This proof covers verified historical archive records only. It does not "
    "establish real sensor completeness before hardware and a trusted sequence "
    "source exist.",
    "The proof trust boundary is this Python process and the pinned evidence "
    "constants in this module. Hostile code running in the same process is "
    "outside the trust boundary.",
)
_PROOF_SIGNING_KEY = secrets.token_bytes(32)


class HistoricalVerificationError(ValueError):
    """Raised when archive, manifest, inventory or member verification fails."""


@dataclass(frozen=True)
class ManifestArchivePin:
    """Archive pin parsed from the acquisition manifest."""

    archive_size_bytes: int
    archive_sha256: str


@dataclass(frozen=True)
class InventoryEntry:
    """One pinned source-inventory row."""

    relative_path: str
    category: str
    size_bytes: int
    sha256: str
    data_rows: int | None

    @property
    def is_csv(self) -> bool:
        return self.relative_path.lower().endswith(".csv")

    @property
    def is_pond_timeseries(self) -> bool:
        return self.category == "pond_timeseries"


@dataclass(frozen=True)
class ArchiveMemberEvidence:
    """Expected and actual verification evidence for one archive member."""

    relative_path: str
    archive_member_name: str
    category: str
    is_csv: bool
    is_pond_timeseries: bool
    expected_size_bytes: int
    actual_size_bytes: int
    expected_sha256: str
    actual_sha256: str
    size_match: bool
    sha256_match: bool


@dataclass(frozen=True)
class ArchiveVerificationResult:
    """Read-only verification result for the pinned archive and inventory."""

    archive_path: str
    manifest_path: str
    inventory_csv_path: str
    manifest_sha256: str
    expected_archive_size_bytes: int
    actual_archive_size_bytes: int
    expected_archive_sha256: str
    actual_archive_sha256: str
    archive_size_match: bool
    archive_sha256_match: bool
    inventory_sha256: str
    member_count: int
    csv_member_count: int
    pond_csv_member_count: int
    pond_csv_names: tuple[str, ...]
    total_uncompressed_bytes: int
    members: tuple[ArchiveMemberEvidence, ...]


@dataclass(frozen=True)
class CompletenessProof:
    """Signed proof tied to verified historical archive evidence.

    The signature prevents callers from fabricating a proof by constructing the
    dataclass or editing fields. Only this module issues a valid proof after
    pinned evidence, approved paths and canonical record-set verification.
    """

    evidence_domain: str
    archive_sha256: str
    manifest_sha256: str
    inventory_sha256: str
    canonical_record_set_sha256: str
    record_count: int
    pond_csv_count: int
    pond_ids: tuple[str, ...]
    per_pond_record_counts: tuple[tuple[str, int], ...]
    per_pond_series_sha256: tuple[tuple[str, str], ...]
    has_independent_external_pin: bool
    limitations: tuple[str, ...]
    signature: str = field(default="", repr=False, compare=False)


@dataclass(frozen=True)
class HistoricalCompletenessVerification:
    """Complete verification evidence for the pinned historical dataset."""

    archive: ArchiveVerificationResult
    canonical_record_set_sha256: str
    record_count: int
    pond_csv_count: int
    pond_ids: tuple[str, ...]
    per_pond_record_counts: tuple[tuple[str, int], ...]
    per_pond_series_sha256: tuple[tuple[str, str], ...]
    duplicate_timestamp_keys: int
    duplicate_timestamp_occurrences: int
    limitations: tuple[str, ...]
    proof: CompletenessProof


@dataclass(frozen=True)
class VerifiedHistoricalPondSeries:
    """Immutable same-pass verified records and proof for one pond.

    ``records`` are canonical snapshots of the exact series that produced
    ``proof`` during one verification pass. The archive is never re-read or
    re-parsed after verification to obtain them.
    """

    pond_id: str
    records: tuple[CanonicalRecordSnapshot, ...]
    proof: CompletenessProof
    verification: HistoricalCompletenessVerification


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest().upper()


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest().upper()


def _continuous_manifest_section(text: str) -> str:
    start = text.find("## 1. Continuous Water Quality Campaign")
    if start == -1:
        raise HistoricalVerificationError(
            "Acquisition manifest is missing the continuous water-quality section"
        )
    end = text.find("\n## 2.", start)
    return text[start:] if end == -1 else text[start:end]


def _normalize_relative_path(raw: object, label: str) -> str:
    if raw is None:
        raise HistoricalVerificationError(f"Invalid {label} relative path: {raw!r}")
    text = str(raw).strip()
    text = text.replace("\\", "/")
    if text.startswith("./"):
        text = text[2:]
    parts = text.split("/")
    if (
        not text
        or text.startswith("/")
        or "\x00" in text
        or ":" in text
        or any(part in ("", ".", "..") for part in parts)
    ):
        raise HistoricalVerificationError(f"Invalid {label} relative path: {raw!r}")
    return text


def default_historical_paths(repo_root: str | Path) -> dict[str, Path]:
    """Return the approved historical evidence paths under a repository root."""
    root = Path(repo_root)
    return {
        "archive_path": root / APPROVED_ARCHIVE_RELATIVE_PATH,
        "manifest_path": root / APPROVED_MANIFEST_RELATIVE_PATH,
        "inventory_csv": root / APPROVED_INVENTORY_RELATIVE_PATH,
    }


def _approved_evidence_paths(repo_root: str | Path) -> dict[str, Path]:
    """Return and validate the approved evidence paths under a repository root."""
    root = Path(repo_root)
    paths = default_historical_paths(root)
    expected = {
        "archive_path": root / APPROVED_ARCHIVE_RELATIVE_PATH,
        "manifest_path": root / APPROVED_MANIFEST_RELATIVE_PATH,
        "inventory_csv": root / APPROVED_INVENTORY_RELATIVE_PATH,
    }
    for key, expected_path in expected.items():
        if paths[key] != expected_path:
            raise HistoricalVerificationError(
                f"Evidence path is not an approved FINORA path: {paths[key]}"
            )
        path = paths[key]
        try:
            root_resolved = root.resolve()
            path_resolved = path.resolve()
            path_resolved.relative_to(root_resolved)
        except (OSError, ValueError) as exc:
            raise HistoricalVerificationError(
                f"Approved evidence path escapes repository root: {path}"
            ) from exc
        if not path.is_file():
            raise HistoricalVerificationError(
                f"Approved evidence file not found: {path}"
            )
    return paths


def _parse_manifest_file(manifest_path: Path) -> ManifestArchivePin:
    try:
        text = manifest_path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        raise HistoricalVerificationError(
            f"Cannot read acquisition manifest: {manifest_path}"
        ) from exc

    section = _continuous_manifest_section(text)
    size_match = re.search(
        r"\|\s*Archive size\s*\|\s*([0-9,]+)\s*bytes\b", section, re.IGNORECASE
    )
    sha_match = re.search(
        r"\|\s*Archive SHA-256\s*\|\s*`?([0-9A-Fa-f]{64})`?", section
    )
    if size_match is None or sha_match is None:
        raise HistoricalVerificationError(
            "Acquisition manifest is missing the pinned archive size or SHA-256"
        )

    try:
        size_bytes = int(size_match.group(1).replace(",", ""))
    except ValueError as exc:
        raise HistoricalVerificationError(
            "Acquisition manifest archive size is not an integer"
        ) from exc
    parsed = ManifestArchivePin(
        archive_size_bytes=size_bytes,
        archive_sha256=sha_match.group(1).upper(),
    )
    if (
        parsed.archive_size_bytes != EXPECTED_ARCHIVE_SIZE_BYTES
        or parsed.archive_sha256 != EXPECTED_ARCHIVE_SHA256
    ):
        raise HistoricalVerificationError(
            "Acquisition manifest archive pin does not match the approved FINORA pin"
        )
    return parsed


def parse_acquisition_manifest(repo_root: str | Path) -> ManifestArchivePin:
    """Parse the pinned archive size and SHA-256 from the approved manifest."""
    paths = _approved_evidence_paths(repo_root)
    manifest_path = paths["manifest_path"]
    try:
        manifest_sha = _sha256_file(manifest_path)
    except OSError as exc:
        raise HistoricalVerificationError(
            f"Cannot read acquisition manifest: {manifest_path}"
        ) from exc
    if manifest_sha != EXPECTED_MANIFEST_SHA256:
        raise HistoricalVerificationError(
            "Acquisition manifest SHA-256 mismatch: expected "
            f"{EXPECTED_MANIFEST_SHA256}, got {manifest_sha}"
        )
    return _parse_manifest_file(manifest_path)


def _load_inventory_file(inventory_path: Path) -> tuple[InventoryEntry, ...]:
    try:
        with inventory_path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            required = {"relative_path", "category", "bytes", "sha256", "data_rows"}
            fieldnames = set(reader.fieldnames or [])
            if not required.issubset(fieldnames):
                raise HistoricalVerificationError(
                    "Source inventory is missing required columns: "
                    f"{sorted(required - fieldnames)}"
                )
            entries: list[InventoryEntry] = []
            for row_number, row in enumerate(reader, start=2):
                relative_path = _normalize_relative_path(
                    row.get("relative_path"), f"inventory row {row_number}"
                )
                category = (row.get("category") or "").strip()
                if not category:
                    raise HistoricalVerificationError(
                        f"Inventory row {row_number} has an empty category"
                    )
                size_text = (row.get("bytes") or "").strip()
                sha_text = (row.get("sha256") or "").strip()
                rows_text = (row.get("data_rows") or "").strip()
                try:
                    size_bytes = int(size_text)
                    data_rows = int(rows_text) if rows_text else None
                except ValueError as exc:
                    raise HistoricalVerificationError(
                        f"Inventory row {row_number} has a non-integer size or row count"
                    ) from exc
                if size_bytes < 0 or (data_rows is not None and data_rows < 0):
                    raise HistoricalVerificationError(
                        f"Inventory row {row_number} has a negative size or row count"
                    )
                if not re.fullmatch(r"[0-9A-Fa-f]{64}", sha_text):
                    raise HistoricalVerificationError(
                        f"Inventory row {row_number} has an invalid SHA-256"
                    )
                entries.append(
                    InventoryEntry(
                        relative_path=relative_path,
                        category=category,
                        size_bytes=size_bytes,
                        sha256=sha_text.upper(),
                        data_rows=data_rows,
                    )
                )
    except HistoricalVerificationError:
        raise
    except (OSError, UnicodeError, csv.Error) as exc:
        raise HistoricalVerificationError(
            f"Cannot read source inventory: {inventory_path}"
        ) from exc

    paths = [entry.relative_path for entry in entries]
    if len(set(paths)) != len(paths):
        raise HistoricalVerificationError("Source inventory contains duplicate paths")
    entries.sort(key=lambda entry: entry.relative_path)

    if len(entries) != EXPECTED_MEMBER_COUNT:
        raise HistoricalVerificationError(
            f"Expected {EXPECTED_MEMBER_COUNT} inventory members, got {len(entries)}"
        )
    csv_entries = [entry for entry in entries if entry.is_csv]
    pond_entries = [entry for entry in entries if entry.is_pond_timeseries]
    if len(csv_entries) != EXPECTED_CSV_COUNT:
        raise HistoricalVerificationError(
            f"Expected {EXPECTED_CSV_COUNT} CSV inventory entries, got {len(csv_entries)}"
        )
    if len(pond_entries) != EXPECTED_POND_CSV_COUNT:
        raise HistoricalVerificationError(
            f"Expected {EXPECTED_POND_CSV_COUNT} pond-timeseries CSVs, "
            f"got {len(pond_entries)}"
        )
    for entry in pond_entries:
        if not entry.is_csv or entry.data_rows is None:
            raise HistoricalVerificationError(
                f"Pond-timeseries entry lacks CSV row data: {entry.relative_path}"
            )
    pond_ids = [Path(entry.relative_path).stem for entry in pond_entries]
    if len(set(pond_ids)) != len(pond_ids):
        raise HistoricalVerificationError("Source inventory contains duplicate pond IDs")
    return tuple(entries)


def load_source_inventory(repo_root: str | Path) -> tuple[InventoryEntry, ...]:
    """Load and validate the approved A2.1 source inventory."""
    paths = _approved_evidence_paths(repo_root)
    inventory_path = paths["inventory_csv"]
    try:
        inventory_sha = _sha256_file(inventory_path)
    except OSError as exc:
        raise HistoricalVerificationError(
            f"Cannot read source inventory: {inventory_path}"
        ) from exc
    if inventory_sha != EXPECTED_INVENTORY_SHA256:
        raise HistoricalVerificationError(
            "Source inventory SHA-256 mismatch: expected "
            f"{EXPECTED_INVENTORY_SHA256}, got {inventory_sha}"
        )
    return _load_inventory_file(inventory_path)


def _normalized_archive_file_paths(
    infos: Sequence[zipfile.ZipInfo],
) -> dict[str, str]:
    """Validate all ZIP entries and map file entries to expected relative paths.

    Strict policy: every normalized entry path must be unique, including
    directory entries. Duplicate directory entries, directory/file path
    collisions, duplicate file members, unsafe paths and empty paths are
    rejected.
    """
    if not isinstance(infos, Sequence) or isinstance(infos, (str, bytes)):
        raise HistoricalVerificationError("Archive member list is invalid")
    entries: list[tuple[str, str, bool]] = []
    seen_normalized: set[str] = set()
    for info in infos:
        raw = getattr(info, "filename", None)
        if not isinstance(raw, str):
            raise HistoricalVerificationError(
                f"Archive member name is not text: {raw!r}"
            )
        name = raw.replace("\\", "/")
        is_dir = bool(info.is_dir()) or name.endswith("/")
        candidate = name[:-1] if is_dir and name.endswith("/") else name
        normalized = _normalize_relative_path(candidate, "archive member")
        if normalized in seen_normalized:
            raise HistoricalVerificationError(
                f"Archive contains duplicate member path: {normalized}"
            )
        seen_normalized.add(normalized)
        entries.append((raw, name, is_dir))

    file_entries = [
        (raw, name) for raw, name, is_dir in entries if not is_dir
    ]
    file_names = [name for _, name in file_entries]

    first_segments = {name.split("/", 1)[0] for name in file_names if "/" in name}
    if (
        first_segments
        and len(first_segments) == 1
        and all("/" in name for name in file_names)
    ):
        relative_by_name = {
            name: name.split("/", 1)[1] for name in file_names
        }
    else:
        relative_by_name = {name: name for name in file_names}

    mapping: dict[str, str] = {}
    relative_seen: set[str] = set()
    for raw, name in file_entries:
        relative = _normalize_relative_path(
            relative_by_name[name], f"archive member {raw!r}"
        )
        if relative in relative_seen:
            raise HistoricalVerificationError(
                f"Archive contains duplicate member path: {relative}"
            )
        relative_seen.add(relative)
        mapping[raw] = relative
    return mapping


def _read_zip_member(archive_zip: zipfile.ZipFile, info: zipfile.ZipInfo) -> bytes:
    try:
        return archive_zip.read(info)
    except (
        zipfile.BadZipFile,
        OSError,
        RuntimeError,
        ValueError,
        EOFError,
        zlib.error,
    ) as exc:
        raise HistoricalVerificationError(
            f"Cannot read archive member safely: {info.filename}"
        ) from exc


def verify_pinned_archive(repo_root: str | Path) -> ArchiveVerificationResult:
    """Verify the approved archive pin, ZIP member set and every member hash/size.

    Verification fails on an unapproved path, any manifest/archive/inventory
    identity mismatch, duplicate or unsafe member path (including duplicate
    normalized directory entries), missing or unexpected member, or any
    size/SHA-256 mismatch. It is strictly read-only.
    """
    paths = _approved_evidence_paths(repo_root)
    archive = paths["archive_path"]
    manifest = paths["manifest_path"]
    inventory_path = paths["inventory_csv"]

    pins = parse_acquisition_manifest(repo_root)
    entries = load_source_inventory(repo_root)

    try:
        manifest_sha_before = _sha256_file(manifest)
        inventory_sha_before = _sha256_file(inventory_path)
        archive_size_before = archive.stat().st_size
        archive_sha_before = _sha256_file(archive)
    except OSError as exc:
        raise HistoricalVerificationError(
            "Cannot read approved historical evidence files"
        ) from exc

    if archive_size_before != EXPECTED_ARCHIVE_SIZE_BYTES:
        raise HistoricalVerificationError(
            "Pinned archive size mismatch: "
            f"expected {EXPECTED_ARCHIVE_SIZE_BYTES}, got {archive_size_before}"
        )
    if archive_sha_before != EXPECTED_ARCHIVE_SHA256:
        raise HistoricalVerificationError(
            "Pinned archive SHA-256 mismatch: "
            f"expected {EXPECTED_ARCHIVE_SHA256}, got {archive_sha_before}"
        )
    if manifest_sha_before != EXPECTED_MANIFEST_SHA256:
        raise HistoricalVerificationError(
            "Acquisition manifest SHA-256 mismatch: expected "
            f"{EXPECTED_MANIFEST_SHA256}, got {manifest_sha_before}"
        )
    if inventory_sha_before != EXPECTED_INVENTORY_SHA256:
        raise HistoricalVerificationError(
            "Source inventory SHA-256 mismatch: expected "
            f"{EXPECTED_INVENTORY_SHA256}, got {inventory_sha_before}"
        )

    expected_by_path = {entry.relative_path: entry for entry in entries}
    try:
        with zipfile.ZipFile(archive, "r") as archive_zip:
            all_infos = archive_zip.infolist()
            name_map = _normalized_archive_file_paths(all_infos)
            info_by_relative = {
                name_map[info.filename]: info
                for info in all_infos
                if info.filename in name_map
            }
            actual_paths = set(info_by_relative)
            expected_paths = set(expected_by_path)
            missing = sorted(expected_paths - actual_paths)
            unexpected = sorted(actual_paths - expected_paths)
            if missing or unexpected:
                raise HistoricalVerificationError(
                    "Archive member set mismatch: "
                    f"missing={missing}, unexpected={unexpected}"
                )

            members: list[ArchiveMemberEvidence] = []
            total_uncompressed = 0
            for entry in entries:
                info = info_by_relative[entry.relative_path]
                data = _read_zip_member(archive_zip, info)
                actual_size = len(data)
                actual_sha = _sha256_bytes(data)
                total_uncompressed += actual_size
                size_ok = actual_size == entry.size_bytes
                sha_ok = actual_sha == entry.sha256
                members.append(
                    ArchiveMemberEvidence(
                        relative_path=entry.relative_path,
                        archive_member_name=info.filename,
                        category=entry.category,
                        is_csv=entry.is_csv,
                        is_pond_timeseries=entry.is_pond_timeseries,
                        expected_size_bytes=entry.size_bytes,
                        actual_size_bytes=actual_size,
                        expected_sha256=entry.sha256,
                        actual_sha256=actual_sha,
                        size_match=size_ok,
                        sha256_match=sha_ok,
                    )
                )
                if not size_ok or not sha_ok:
                    raise HistoricalVerificationError(
                        "Archive member mismatch for "
                        f"{entry.relative_path}: expected size={entry.size_bytes} "
                        f"sha256={entry.sha256}; actual size={actual_size} "
                        f"sha256={actual_sha}"
                    )
    except HistoricalVerificationError:
        raise
    except (zipfile.BadZipFile, OSError, RuntimeError, ValueError) as exc:
        raise HistoricalVerificationError(
            f"Archive is not a readable ZIP file: {archive}"
        ) from exc

    try:
        archive_after = _sha256_file(archive)
        inventory_after = _sha256_file(inventory_path)
        manifest_after = _sha256_file(manifest)
    except OSError as exc:
        raise HistoricalVerificationError(
            "Cannot re-read approved historical evidence files"
        ) from exc
    if (
        archive_after != archive_sha_before
        or inventory_after != inventory_sha_before
        or manifest_after != manifest_sha_before
    ):
        raise HistoricalVerificationError(
            "Source evidence changed during read-only verification"
        )

    csv_members = [member for member in members if member.is_csv]
    pond_members = [member for member in members if member.is_pond_timeseries]
    if len(members) != EXPECTED_MEMBER_COUNT:
        raise HistoricalVerificationError(
            f"Expected {EXPECTED_MEMBER_COUNT} file members, got {len(members)}"
        )
    if len(csv_members) != EXPECTED_CSV_COUNT:
        raise HistoricalVerificationError(
            f"Expected {EXPECTED_CSV_COUNT} CSV members, got {len(csv_members)}"
        )
    if len(pond_members) != EXPECTED_POND_CSV_COUNT:
        raise HistoricalVerificationError(
            f"Expected {EXPECTED_POND_CSV_COUNT} pond-timeseries CSVs, "
            f"got {len(pond_members)}"
        )

    return ArchiveVerificationResult(
        archive_path=str(archive),
        manifest_path=str(manifest),
        inventory_csv_path=str(inventory_path),
        manifest_sha256=manifest_sha_before,
        expected_archive_size_bytes=pins.archive_size_bytes,
        actual_archive_size_bytes=archive_size_before,
        expected_archive_sha256=pins.archive_sha256,
        actual_archive_sha256=archive_sha_before,
        archive_size_match=True,
        archive_sha256_match=True,
        inventory_sha256=inventory_sha_before,
        member_count=len(members),
        csv_member_count=len(csv_members),
        pond_csv_member_count=len(pond_members),
        pond_csv_names=tuple(
            sorted(member.relative_path for member in pond_members)
        ),
        total_uncompressed_bytes=total_uncompressed,
        members=tuple(members),
    )


def _canonical_measurement(value: object) -> str | None:
    if value is None:
        return None
    text = str(value)
    return None if text.strip() == "" else text


def _canonical_text(value: object) -> str:
    return "" if value is None else str(value)


def _canonical_record(
    *,
    source_pond_id: object,
    pond_id: object,
    source_timestamp_text: object,
    timestamp: object,
    dissolved_oxygen_mg_l: object,
    ph: object,
    temperature_c: object,
    qc_flag_datetime_raw: object,
    qc_flag_do_raw: object,
    qc_flag_ph_raw: object,
    qc_datetime_status: object,
    qc_do_status: object,
    qc_ph_status: object,
    data_mode: object,
) -> dict[str, object]:
    return {
        "source_pond_id": _canonical_text(source_pond_id),
        "pond_id": _canonical_text(pond_id),
        "source_timestamp_text": _canonical_text(source_timestamp_text),
        "timestamp": _canonical_text(timestamp),
        "dissolved_oxygen_mg_l": _canonical_measurement(dissolved_oxygen_mg_l),
        "ph": _canonical_measurement(ph),
        "temperature_c": _canonical_measurement(temperature_c),
        "qc_flag_datetime_raw": _canonical_text(qc_flag_datetime_raw),
        "qc_flag_do_raw": _canonical_text(qc_flag_do_raw),
        "qc_flag_ph_raw": _canonical_text(qc_flag_ph_raw),
        "qc_datetime_status": _canonical_text(qc_datetime_status),
        "qc_do_status": _canonical_text(qc_do_status),
        "qc_ph_status": _canonical_text(qc_ph_status),
        "data_mode": _canonical_text(data_mode),
    }


def _canonical_record_from_mapping(
    record: Mapping[str, object], pond_id: str
) -> dict[str, object]:
    if not isinstance(record, Mapping):
        raise TypeError("Record must be a Mapping")
    return _canonical_record(
        source_pond_id=record.get("source_pond_id"),
        pond_id=record.get("pond_id"),
        source_timestamp_text=record.get("source_timestamp_text"),
        timestamp=record.get("timestamp"),
        dissolved_oxygen_mg_l=record.get("dissolved_oxygen_mg_l"),
        ph=record.get("ph"),
        temperature_c=record.get("temperature_c"),
        qc_flag_datetime_raw=record.get("qc_flag_datetime_raw"),
        qc_flag_do_raw=record.get("qc_flag_do_raw"),
        qc_flag_ph_raw=record.get("qc_flag_ph_raw"),
        qc_datetime_status=record.get("qc_datetime_status"),
        qc_do_status=record.get("qc_do_status"),
        qc_ph_status=record.get("qc_ph_status"),
        data_mode=record.get("data_mode"),
    )


def _canonical_record_from_csv_row(
    row: Sequence[str], pond_id: str
) -> dict[str, object]:
    if len(row) != len(EXPECTED_CSV_HEADER):
        raise HistoricalVerificationError(
            f"Pond CSV row has {len(row)} fields; expected {len(EXPECTED_CSV_HEADER)}"
        )
    raw_dt, raw_do, raw_ph = row[4], row[5], row[6]
    dt_qc = evaluate_measurement_qc("datetime", raw_dt)
    do_qc = evaluate_measurement_qc("do", raw_do)
    ph_qc = evaluate_measurement_qc("ph", raw_ph)
    return _canonical_record(
        source_pond_id=pond_id,
        pond_id="",
        source_timestamp_text=row[0],
        timestamp="",
        dissolved_oxygen_mg_l=row[1],
        ph=row[2],
        temperature_c=row[3],
        qc_flag_datetime_raw=raw_dt,
        qc_flag_do_raw=raw_do,
        qc_flag_ph_raw=raw_ph,
        qc_datetime_status=dt_qc.status,
        qc_do_status=do_qc.status,
        qc_ph_status=ph_qc.status,
        data_mode="historical_replay",
    )


CANONICAL_FIELDS: tuple[str, ...] = (
    "source_pond_id",
    "pond_id",
    "source_timestamp_text",
    "timestamp",
    "dissolved_oxygen_mg_l",
    "ph",
    "temperature_c",
    "qc_flag_datetime_raw",
    "qc_flag_do_raw",
    "qc_flag_ph_raw",
    "qc_datetime_status",
    "qc_do_status",
    "qc_ph_status",
    "data_mode",
)


@dataclass(frozen=True)
class CanonicalRecordSnapshot(Mapping[str, object]):
    """Immutable canonical copy of one source record.

    Every evaluator-critical field is read from the caller's object exactly
    once, converted to text (or ``None`` for an absent measurement) and stored
    here. Proof comparison and alert evaluation both use this snapshot, so a
    mutable or stateful caller object can not change a value after validation.
    """

    source_pond_id: str = ""
    pond_id: str = ""
    source_timestamp_text: str = ""
    timestamp: str = ""
    dissolved_oxygen_mg_l: str | None = None
    ph: str | None = None
    temperature_c: str | None = None
    qc_flag_datetime_raw: str = ""
    qc_flag_do_raw: str = ""
    qc_flag_ph_raw: str = ""
    qc_datetime_status: str = ""
    qc_do_status: str = ""
    qc_ph_status: str = ""
    data_mode: str = ""

    def __getitem__(self, key: str) -> object:
        if key not in CANONICAL_FIELDS:
            raise KeyError(key)
        return getattr(self, key)

    def __iter__(self):
        return iter(CANONICAL_FIELDS)

    def __len__(self) -> int:
        return len(CANONICAL_FIELDS)

    def as_canonical_dict(self) -> dict[str, object]:
        """Return the exact canonical dictionary used by the record-set hash."""
        return {name: getattr(self, name) for name in CANONICAL_FIELDS}


def snapshot_record(record: Mapping[str, object]) -> CanonicalRecordSnapshot:
    """Read every evaluator-critical field of one record exactly once.

    Raises ``TypeError`` when the object is not a mapping or when reading a
    field fails. Callers must treat that as untrusted data, never as an alert.
    """
    if not isinstance(record, Mapping):
        raise TypeError("Record must be a Mapping")
    try:
        canonical = _canonical_record(
            source_pond_id=record.get("source_pond_id"),
            pond_id=record.get("pond_id"),
            source_timestamp_text=record.get("source_timestamp_text"),
            timestamp=record.get("timestamp"),
            dissolved_oxygen_mg_l=record.get("dissolved_oxygen_mg_l"),
            ph=record.get("ph"),
            temperature_c=record.get("temperature_c"),
            qc_flag_datetime_raw=record.get("qc_flag_datetime_raw"),
            qc_flag_do_raw=record.get("qc_flag_do_raw"),
            qc_flag_ph_raw=record.get("qc_flag_ph_raw"),
            qc_datetime_status=record.get("qc_datetime_status"),
            qc_do_status=record.get("qc_do_status"),
            qc_ph_status=record.get("qc_ph_status"),
            data_mode=record.get("data_mode"),
        )
    except Exception as exc:  # a stateful mapping may raise at any read
        raise TypeError("Record fields could not be read") from exc
    return CanonicalRecordSnapshot(**canonical)


def snapshot_records(
    records: Sequence[Mapping[str, object]],
) -> tuple[CanonicalRecordSnapshot, ...]:
    """Read a whole record series once into immutable canonical snapshots."""
    if isinstance(records, (str, bytes)) or not isinstance(records, Sequence):
        raise TypeError("records must be a sequence of record mappings")
    return tuple(snapshot_record(record) for record in records)


def _canonical_dict_of(record: Mapping[str, object]) -> dict[str, object]:
    if isinstance(record, CanonicalRecordSnapshot):
        return record.as_canonical_dict()
    return _canonical_record_from_mapping(record, "")


def canonical_records_sha256(records: Sequence[Mapping[str, object]]) -> str:
    """Hash a canonical record sequence deterministically.

    Every canonical field used by data quality, eligibility and alert decisions
    is included. All records are included, including duplicate timestamps.
    Record order is preserved as supplied. There is no independent external
    expected value.
    """
    payload = json.dumps(
        [_canonical_dict_of(record) for record in records],
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return _sha256_bytes(CANONICAL_HASH_PREFIX + payload)


def _parse_pond_csv_bytes(data: bytes, entry: InventoryEntry) -> list[dict[str, object]]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeError as exc:
        raise HistoricalVerificationError(
            f"Pond CSV is not valid UTF-8: {entry.relative_path}"
        ) from exc
    reader = csv.reader(io.StringIO(text))
    try:
        header = tuple(next(reader))
    except StopIteration as exc:
        raise HistoricalVerificationError(
            f"Pond CSV is empty: {entry.relative_path}"
        ) from exc
    if header != EXPECTED_CSV_HEADER:
        raise HistoricalVerificationError(
            f"Pond CSV header mismatch for {entry.relative_path}: {header!r}"
        )
    pond_id = Path(entry.relative_path).stem
    records: list[dict[str, object]] = []
    try:
        for row in reader:
            records.append(_canonical_record_from_csv_row(row, pond_id))
    except csv.Error as exc:
        raise HistoricalVerificationError(
            f"Pond CSV cannot be parsed: {entry.relative_path}"
        ) from exc
    if entry.data_rows is not None and len(records) != entry.data_rows:
        raise HistoricalVerificationError(
            f"Pond CSV row count mismatch for {entry.relative_path}: "
            f"expected {entry.data_rows}, got {len(records)}"
        )
    return records


def _read_archive_pond_series(
    archive_path: Path, entries: Sequence[InventoryEntry]
) -> dict[str, list[dict[str, object]]]:
    pond_entries = [entry for entry in entries if entry.is_pond_timeseries]
    series: dict[str, list[dict[str, object]]] = {}
    try:
        with zipfile.ZipFile(archive_path, "r") as archive_zip:
            all_infos = archive_zip.infolist()
            name_map = _normalized_archive_file_paths(all_infos)
            info_by_relative = {
                name_map[info.filename]: info
                for info in all_infos
                if info.filename in name_map
            }
            for entry in sorted(pond_entries, key=lambda item: item.relative_path):
                info = info_by_relative.get(entry.relative_path)
                if info is None:
                    raise HistoricalVerificationError(
                        f"Pond CSV member is missing: {entry.relative_path}"
                    )
                data = _read_zip_member(archive_zip, info)
                pond_id = Path(entry.relative_path).stem
                series[pond_id] = _parse_pond_csv_bytes(data, entry)
    except HistoricalVerificationError:
        raise
    except (zipfile.BadZipFile, OSError, RuntimeError, ValueError) as exc:
        raise HistoricalVerificationError(
            f"Archive is not a readable ZIP file: {archive_path}"
        ) from exc
    return series


def _proof_payload(proof: CompletenessProof) -> bytes:
    """Serialise proof contents. This helper does not sign anything."""
    payload = {
        "evidence_domain": proof.evidence_domain,
        "archive_sha256": proof.archive_sha256,
        "manifest_sha256": proof.manifest_sha256,
        "inventory_sha256": proof.inventory_sha256,
        "canonical_record_set_sha256": proof.canonical_record_set_sha256,
        "record_count": proof.record_count,
        "pond_csv_count": proof.pond_csv_count,
        "pond_ids": list(proof.pond_ids),
        "per_pond_record_counts": [
            [pond_id, count] for pond_id, count in proof.per_pond_record_counts
        ],
        "per_pond_series_sha256": [
            [pond_id, digest] for pond_id, digest in proof.per_pond_series_sha256
        ],
        "has_independent_external_pin": proof.has_independent_external_pin,
        "limitations": list(proof.limitations),
    }
    return json.dumps(
        payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")


def _proof_signature_matches(proof: CompletenessProof) -> bool:
    """Return True only when the proof carries this process's signature.

    This helper returns a boolean. It does not return a signature, so it can
    not be used to sign caller-supplied proof contents.
    """
    try:
        expected = hmac.new(
            _PROOF_SIGNING_KEY, _proof_payload(proof), hashlib.sha256
        ).hexdigest().upper()
    except (TypeError, ValueError, AttributeError, OverflowError):
        return False
    return hmac.compare_digest(expected, proof.signature.upper())


def _verify_historical_completeness_with_snapshots(
    repo_root: str | Path,
) -> tuple[
    HistoricalCompletenessVerification,
    dict[str, tuple[CanonicalRecordSnapshot, ...]],
]:
    """Run one verification pass and retain immutable snapshots per pond.

    This is the single implementation behind the existing
    ``verify_historical_completeness`` function and the additive A4.3 public
    accessor. Every proof and trust rule below is unchanged; retaining the
    snapshots only lets the accessor return the exact records that were hashed
    and signed in this same pass.
    """
    paths = _approved_evidence_paths(repo_root)
    archive_path = paths["archive_path"]
    manifest_path = paths["manifest_path"]
    inventory_path = paths["inventory_csv"]

    archive_result = verify_pinned_archive(repo_root)
    entries = load_source_inventory(repo_root)
    series = _read_archive_pond_series(archive_path, entries)

    try:
        archive_after = _sha256_file(archive_path)
        inventory_after = _sha256_file(inventory_path)
        manifest_after = _sha256_file(manifest_path)
    except OSError as exc:
        raise HistoricalVerificationError(
            "Cannot re-read approved historical evidence files"
        ) from exc
    if archive_after != archive_result.actual_archive_sha256:
        raise HistoricalVerificationError(
            "Archive changed after read-only verification"
        )
    if inventory_after != archive_result.inventory_sha256:
        raise HistoricalVerificationError(
            "Source inventory changed during verification"
        )
    if manifest_after != archive_result.manifest_sha256:
        raise HistoricalVerificationError(
            "Acquisition manifest changed during verification"
        )

    pond_ids = tuple(sorted(series))
    per_pond_record_counts = tuple(
        (pond_id, len(series[pond_id])) for pond_id in pond_ids
    )
    per_pond_series_sha256 = tuple(
        (pond_id, canonical_records_sha256(series[pond_id])) for pond_id in pond_ids
    )
    all_records: list[Mapping[str, object]] = [
        record for pond_id in pond_ids for record in series[pond_id]
    ]
    canonical_hash = canonical_records_sha256(all_records)
    timestamp_counts = Counter(
        (pond_id, str(record["source_timestamp_text"]))
        for pond_id in pond_ids
        for record in series[pond_id]
    )
    duplicate_keys = sum(1 for count in timestamp_counts.values() if count > 1)
    duplicate_occurrences = sum(
        count - 1 for count in timestamp_counts.values() if count > 1
    )

    # Sign the proof from the results of this verification only. No helper
    # accepts caller-chosen hashes, counts or pond identities.
    unsigned_proof = CompletenessProof(
        evidence_domain=EVIDENCE_DOMAIN_HISTORICAL,
        archive_sha256=archive_result.actual_archive_sha256.upper(),
        manifest_sha256=archive_result.manifest_sha256.upper(),
        inventory_sha256=archive_result.inventory_sha256.upper(),
        canonical_record_set_sha256=canonical_hash.upper(),
        record_count=len(all_records),
        pond_csv_count=len(pond_ids),
        pond_ids=pond_ids,
        per_pond_record_counts=per_pond_record_counts,
        per_pond_series_sha256=per_pond_series_sha256,
        has_independent_external_pin=False,
        limitations=PROOF_LIMITATIONS,
    )
    proof = replace(
        unsigned_proof,
        signature=hmac.new(
            _PROOF_SIGNING_KEY, _proof_payload(unsigned_proof), hashlib.sha256
        ).hexdigest().upper(),
    )
    verification = HistoricalCompletenessVerification(
        archive=archive_result,
        canonical_record_set_sha256=canonical_hash,
        record_count=len(all_records),
        pond_csv_count=len(pond_ids),
        pond_ids=pond_ids,
        per_pond_record_counts=per_pond_record_counts,
        per_pond_series_sha256=per_pond_series_sha256,
        duplicate_timestamp_keys=duplicate_keys,
        duplicate_timestamp_occurrences=duplicate_occurrences,
        limitations=PROOF_LIMITATIONS,
        proof=proof,
    )
    # Freeze each verified series exactly once, inside the same pass that
    # produced ``proof``. No archive member is read again after this point.
    snapshots_by_pond = {
        pond: snapshot_records(series[pond]) for pond in pond_ids
    }
    return verification, snapshots_by_pond


def verify_historical_completeness(
    repo_root: str | Path,
) -> HistoricalCompletenessVerification:
    """Verify approved historical evidence and issue a signed completeness proof."""
    verification, _ = _verify_historical_completeness_with_snapshots(repo_root)
    return verification


def _is_nonnegative_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def _is_hex64(value: object) -> bool:
    return isinstance(value, str) and re.fullmatch(r"[0-9A-Fa-f]{64}", value) is not None


def _is_str_tuple(value: object) -> bool:
    return (
        isinstance(value, tuple)
        and all(isinstance(item, str) and item.strip() for item in value)
    )


def _is_count_pair_tuple(value: object) -> bool:
    if not isinstance(value, tuple):
        return False
    for pair in value:
        if not isinstance(pair, tuple) or len(pair) != 2:
            return False
        pond_id, count = pair
        if not isinstance(pond_id, str) or not pond_id.strip():
            return False
        if not _is_nonnegative_int(count):
            return False
    return True


def _is_digest_pair_tuple(value: object) -> bool:
    if not isinstance(value, tuple):
        return False
    for pair in value:
        if not isinstance(pair, tuple) or len(pair) != 2:
            return False
        pond_id, digest = pair
        if not isinstance(pond_id, str) or not pond_id.strip():
            return False
        if not _is_hex64(digest):
            return False
    return True


def is_valid_completeness_proof(proof: object) -> bool:
    """Return True only for a structurally valid, signed proof from this module."""
    if not isinstance(proof, CompletenessProof):
        return False
    if proof.evidence_domain != EVIDENCE_DOMAIN_HISTORICAL:
        return False
    if not _is_hex64(proof.archive_sha256):
        return False
    if not _is_hex64(proof.manifest_sha256):
        return False
    if not _is_hex64(proof.inventory_sha256):
        return False
    if not _is_hex64(proof.canonical_record_set_sha256):
        return False
    if proof.archive_sha256.upper() != EXPECTED_ARCHIVE_SHA256:
        return False
    if proof.manifest_sha256.upper() != EXPECTED_MANIFEST_SHA256:
        return False
    if proof.inventory_sha256.upper() != EXPECTED_INVENTORY_SHA256:
        return False
    if not _is_nonnegative_int(proof.record_count):
        return False
    if not _is_nonnegative_int(proof.pond_csv_count):
        return False
    if not _is_str_tuple(proof.pond_ids):
        return False
    if not _is_count_pair_tuple(proof.per_pond_record_counts):
        return False
    if not _is_digest_pair_tuple(proof.per_pond_series_sha256):
        return False
    if proof.has_independent_external_pin is not False:
        return False
    if not _is_str_tuple(proof.limitations):
        return False
    if not isinstance(proof.signature, str):
        return False
    if re.fullmatch(r"[0-9A-Fa-f]{64}", proof.signature) is None:
        return False
    if len(proof.pond_ids) != proof.pond_csv_count:
        return False
    if len(proof.per_pond_record_counts) != proof.pond_csv_count:
        return False
    if len(proof.per_pond_series_sha256) != proof.pond_csv_count:
        return False
    if sum(count for _, count in proof.per_pond_record_counts) != proof.record_count:
        return False
    if len(set(proof.pond_ids)) != proof.pond_csv_count:
        return False
    if {pond_id for pond_id, _ in proof.per_pond_record_counts} != set(proof.pond_ids):
        return False
    if {pond_id for pond_id, _ in proof.per_pond_series_sha256} != set(proof.pond_ids):
        return False
    return _proof_signature_matches(proof)


def proof_matches_canonical_snapshots(
    proof: object,
    pond_id: str,
    snapshots: Sequence[CanonicalRecordSnapshot],
) -> bool:
    """Check that verified snapshots exactly match the signed pond series.

    Proof comparison and alert evaluation use the same snapshot sequence, so
    no caller object is read again after snapshot creation.
    """
    if not is_valid_completeness_proof(proof):
        return False
    assert isinstance(proof, CompletenessProof)
    if not isinstance(pond_id, str) or not pond_id.strip():
        return False
    if pond_id not in proof.pond_ids:
        return False
    expected_counts = dict(proof.per_pond_record_counts)
    expected_hashes = dict(proof.per_pond_series_sha256)
    expected_count = expected_counts.get(pond_id)
    expected_hash = expected_hashes.get(pond_id)
    if expected_count is None or expected_hash is None:
        return False
    if not isinstance(snapshots, Sequence) or isinstance(snapshots, (str, bytes)):
        return False
    if len(snapshots) != expected_count:
        return False
    if any(not isinstance(item, CanonicalRecordSnapshot) for item in snapshots):
        return False
    try:
        return canonical_records_sha256(list(snapshots)) == expected_hash
    except (TypeError, ValueError):
        return False


def proof_matches_historical_series(
    proof: object,
    pond_id: str,
    records: Sequence[Mapping[str, object]],
) -> bool:
    """Snapshot supplied records once, then match them against the proof."""
    if not is_valid_completeness_proof(proof):
        return False
    if not isinstance(pond_id, str) or not pond_id.strip():
        return False
    if (
        not isinstance(records, Sequence)
        or isinstance(records, (str, bytes))
    ):
        return False
    try:
        snapshots = snapshot_records(records)
    except TypeError:
        return False
    return proof_matches_canonical_snapshots(proof, pond_id, snapshots)


def get_verified_historical_pond_series(
    repo_root: str | Path,
    pond_id: str,
) -> VerifiedHistoricalPondSeries | None:
    """Return immutable same-pass records and proof for one verified pond.

    This additive A4.3 seam runs exactly one verification pass. The returned
    snapshots are taken from the same series that produced the signed proof in
    that pass and are checked against it before being returned. The archive is
    never re-read or re-parsed to obtain records, and no proof rule, path pin
    or signing behaviour is changed.

    ``None`` means the pond identifier is blank or the pond is not part of the
    verified historical evidence. A verification failure still raises
    ``HistoricalVerificationError`` so callers can fail safely.
    """
    if not isinstance(pond_id, str) or not pond_id.strip():
        return None
    verification, snapshots_by_pond = _verify_historical_completeness_with_snapshots(
        repo_root
    )
    snapshots = snapshots_by_pond.get(pond_id)
    if snapshots is None:
        return None
    proof = verification.proof
    if not proof_matches_canonical_snapshots(proof, pond_id, snapshots):
        raise HistoricalVerificationError(
            "Verified pond records do not match the signed completeness proof"
        )
    return VerifiedHistoricalPondSeries(
        pond_id=pond_id,
        records=snapshots,
        proof=proof,
        verification=verification,
    )


__all__ = [
    "EVIDENCE_DOMAIN_HISTORICAL",
    "PROOF_LIMITATIONS",
    "APPROVED_ARCHIVE_RELATIVE_PATH",
    "APPROVED_MANIFEST_RELATIVE_PATH",
    "APPROVED_INVENTORY_RELATIVE_PATH",
    "EXPECTED_ARCHIVE_SIZE_BYTES",
    "EXPECTED_ARCHIVE_SHA256",
    "EXPECTED_MANIFEST_SHA256",
    "EXPECTED_INVENTORY_SHA256",
    "ArchiveMemberEvidence",
    "ArchiveVerificationResult",
    "CANONICAL_FIELDS",
    "CanonicalRecordSnapshot",
    "CompletenessProof",
    "HistoricalCompletenessVerification",
    "HistoricalVerificationError",
    "InventoryEntry",
    "ManifestArchivePin",
    "VerifiedHistoricalPondSeries",
    "canonical_records_sha256",
    "default_historical_paths",
    "get_verified_historical_pond_series",
    "is_valid_completeness_proof",
    "load_source_inventory",
    "parse_acquisition_manifest",
    "proof_matches_canonical_snapshots",
    "proof_matches_historical_series",
    "snapshot_record",
    "snapshot_records",
    "verify_historical_completeness",
    "verify_pinned_archive",
]

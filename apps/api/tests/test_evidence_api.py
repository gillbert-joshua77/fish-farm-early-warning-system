"""Focused tests for the A6-MVP-01 local Insurance Evidence Log API."""

from __future__ import annotations

import base64
import hashlib
import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.evidence.config import EVIDENCE_DIR_ENV, default_evidence_dir, resolve_evidence_dir
from app.evidence.errors import EvidenceConfigError
from app.evidence.store import (
    ATTACHMENTS_DIR,
    LOG_NAME,
    MANIFEST_NAME,
    MAX_ATTACHMENT_BYTES,
    STORE_FORMAT,
    STORE_VERSION,
)
from app.live.config import LIVE_DB_ENV
from app.main import app
from app.schemas.evidence import EVIDENCE_DISCLAIMER

POND_A = "pond_alpha_01"
POND_B = "pond_beta_02"


@pytest.fixture()
def evidence_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    target = tmp_path / "evidence-log"
    monkeypatch.setenv(EVIDENCE_DIR_ENV, str(target))
    return target


@pytest.fixture()
def client(
    evidence_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[TestClient]:
    # Keep the conftest-pinned settings cache and disposable app database intact.
    # Removing the live database URL prevents live schema initialization. The
    # monkeypatch fixture restores both environment values after each test.
    monkeypatch.delenv(LIVE_DB_ENV, raising=False)
    monkeypatch.delenv("FINORA_LIVE_STREAM_ENABLED", raising=False)
    with TestClient(app) as test_client:
        yield test_client


def record_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "pond_id": POND_A,
        "record_type": "incident",
        "description": "Observed fish gathering near the pond inlet at dawn.",
        "event_at": "2027-01-05T08:15:00+05:30",
        "context_references": [],
    }
    payload.update(overrides)
    return payload


def pond_reading_reference(**overrides: object) -> dict[str, object]:
    reference: dict[str, object] = {
        "context_type": "pond_reading",
        "source_identity": "SIMULATED DEMO SENSOR STREAM",
        "source_timestamp": "2027-01-05T08:10:00+05:30",
        "data_mode": "simulated_demo",
        "provenance": "FINORA simulated demo live stream",
        "parameter": "dissolved_oxygen_mg_l",
        "value": 4.2,
        "unit": "mg/L",
        "quality_status": "ok",
    }
    reference.update(overrides)
    return reference


def create_record(client: TestClient, **overrides: object) -> dict:
    response = client.post("/api/v1/evidence/records", json=record_payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def upload_attachment(
    client: TestClient,
    evidence_id: str,
    *,
    filename: str = "pond-photo.jpg",
    media_type: str = "image/jpeg",
    data: bytes = b"\xff\xd8\xff\xe0pond-photo-bytes",
) -> dict:
    response = client.post(
        f"/api/v1/evidence/records/{evidence_id}/attachments",
        json={
            "filename": filename,
            "media_type": media_type,
            "content_base64": base64.b64encode(data).decode("ascii"),
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


# ---------------------------------------------------------------------------
# Record creation and required metadata
# ---------------------------------------------------------------------------


def test_create_record_preserves_required_metadata(client: TestClient, evidence_dir: Path) -> None:
    payload = record_payload(
        context_references=[
            pond_reading_reference(),
            {
                "context_type": "weather",
                "source_identity": "WeatherAPI.com",
                "source_timestamp": "2027-01-05T08:00:00+05:30",
                "data_mode": "external_weather",
                "provenance": "WeatherAPI.com current conditions",
                "parameter": "air_temperature_c",
                "value": 26.5,
                "unit": "°C",
            },
            {
                "context_type": "forecast",
                "source_identity": "FINORA experimental forecast",
                "source_timestamp": "2027-01-05T08:05:00+05:30",
                "data_mode": "experimental_forecast",
                "provenance": "Persistence baseline, experimental only",
                "parameter": "dissolved_oxygen_mg_l",
                "value": 4.8,
                "unit": "mg/L",
            },
            {
                "context_type": "alert",
                "source_identity": "FINORA historical alert preview",
                "source_timestamp": "2027-01-05T07:50:00+05:30",
                "data_mode": "historical_replay",
                "provenance": "Historical replay summary",
                "summary": "THRESHOLD_NOT_CONFIGURED; preview only",
            },
            {
                "context_type": "historical_context",
                "source_identity": "FINORA historical replay",
                "source_timestamp": "2027-01-04T08:00:00+05:30",
                "data_mode": "historical_replay",
                "provenance": "Approved historical dataset replay",
                "parameter": "ph",
                "value": 7.4,
                "unit": "pH",
                "quality_status": "NO_FLAG_RECORDED",
            },
            {
                "context_type": "scenario_context",
                "source_identity": "FINORA scenario selector",
                "source_timestamp": "2027-01-05T08:12:00+05:30",
                "data_mode": "scenario_context",
                "provenance": "Visual scenario only; not a measurement",
                "summary": "Cyclone visual scenario",
            },
            {
                "context_type": "pond_reading",
                "source_identity": "No reading available",
                "source_timestamp": None,
                "data_mode": "unavailable",
                "provenance": "No reading was available at entry time",
            },
        ]
    )
    response = client.post("/api/v1/evidence/records", json=payload)
    assert response.status_code == 201, response.text
    record = response.json()

    assert record["evidence_id"]
    assert record["pond_id"] == POND_A
    assert record["record_type"] == "incident"
    assert record["description"] == payload["description"]
    assert record["event_at"] == "2027-01-05T08:15:00+05:30"
    assert record["event_at_utc"] == "2027-01-05T02:45:00Z"
    assert record["event_timezone"] == "+05:30"
    assert record["recorded_at"].endswith("Z")
    assert record["recorded_timezone"] == "+00:00"
    assert record["amendment_count"] == 0
    assert record["attachment_count"] == 0
    assert record["amendments"] == []
    assert record["attachments"] == []

    references = record["context_references"]
    assert len(references) == 7
    assert len({reference["reference_id"] for reference in references}) == 7
    simulated = references[0]
    assert simulated["context_type"] == "pond_reading"
    assert simulated["data_mode"] == "simulated_demo"
    assert simulated["unit"] == "mg/L"
    assert simulated["quality_status"] == "ok"
    assert simulated["source_identity"] == "SIMULATED DEMO SENSOR STREAM"
    assert simulated["source_timestamp"] == "2027-01-05T08:10:00+05:30"
    assert simulated["source_timezone"] == "+05:30"
    assert simulated["provenance"] == "FINORA simulated demo live stream"
    assert references[6]["data_mode"] == "unavailable"
    assert references[6]["value"] is None
    assert references[6]["source_timestamp"] is None

    manifest = json.loads((evidence_dir / MANIFEST_NAME).read_text(encoding="utf-8"))
    assert manifest["store_format"] == STORE_FORMAT
    assert manifest["store_version"] == STORE_VERSION
    lines = (evidence_dir / LOG_NAME).read_text(encoding="utf-8").splitlines()
    assert len(lines) == 1
    event = json.loads(lines[0])
    assert event["event_version"] == 1
    assert event["event_type"] == "record_created"
    assert event["payload"]["evidence_id"] == record["evidence_id"]


def test_record_creation_rejects_invalid_or_missing_metadata(client: TestClient) -> None:
    assert client.post("/api/v1/evidence/records", json={}).status_code == 422
    for bad_pond in ["", "   ", "../pond", "pond/one", "a" * 65, "pond..one"]:
        response = client.post(
            "/api/v1/evidence/records", json=record_payload(pond_id=bad_pond)
        )
        assert response.status_code == 422, bad_pond
    assert (
        client.post(
            "/api/v1/evidence/records", json=record_payload(record_type="insurance_claim")
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/evidence/records", json=record_payload(description="   ")
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/evidence/records", json=record_payload(event_at="2027-01-05T08:15:00")
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/evidence/records", json=record_payload(event_at="not-a-time")
        ).status_code
        == 422
    )
    # Unknown fields are rejected (for example an unsupported claim amount).
    assert (
        client.post(
            "/api/v1/evidence/records", json=record_payload(claim_amount_rupees=50000)
        ).status_code
        == 422
    )
    # Context provenance fields are required.
    bad_reference = pond_reading_reference()
    del bad_reference["provenance"]
    assert (
        client.post(
            "/api/v1/evidence/records",
            json=record_payload(context_references=[bad_reference]),
        ).status_code
        == 422
    )
    # Sources stay separate: a weather reference cannot claim forecast mode.
    mismatched = {
        "context_type": "weather",
        "source_identity": "WeatherAPI.com",
        "source_timestamp": "2027-01-05T08:00:00+05:30",
        "data_mode": "experimental_forecast",
        "provenance": "Wrong mode",
    }
    assert (
        client.post(
            "/api/v1/evidence/records",
            json=record_payload(context_references=[mismatched]),
        ).status_code
        == 422
    )
    # An unavailable source cannot carry fabricated values.
    fabricated = pond_reading_reference(data_mode="unavailable")
    assert (
        client.post(
            "/api/v1/evidence/records",
            json=record_payload(context_references=[fabricated]),
        ).status_code
        == 422
    )
    # Pond reading provenance requires unit, quality status and value.
    incomplete = pond_reading_reference()
    del incomplete["unit"]
    assert (
        client.post(
            "/api/v1/evidence/records",
            json=record_payload(context_references=[incomplete]),
        ).status_code
        == 422
    )


# ---------------------------------------------------------------------------
# Duplicate events, identical timestamps, chronological ordering, pond isolation
# ---------------------------------------------------------------------------


def test_duplicate_events_and_identical_timestamps_are_distinct_records(
    client: TestClient,
) -> None:
    payload = record_payload(event_at="2027-01-05T08:15:00+05:30")
    first = client.post("/api/v1/evidence/records", json=payload)
    second = client.post("/api/v1/evidence/records", json=payload)
    third = client.post(
        "/api/v1/evidence/records",
        json=record_payload(event_at="2027-01-05T08:15:00+05:30", description="Second event"),
    )
    assert first.status_code == second.status_code == third.status_code == 201
    ids = {first.json()["evidence_id"], second.json()["evidence_id"], third.json()["evidence_id"]}
    assert len(ids) == 3
    listed = client.get("/api/v1/evidence/records", params={"pond_id": POND_A}).json()
    assert listed["count"] == 3
    assert len({record["evidence_id"] for record in listed["records"]}) == 3
    assert all(
        record["event_at_utc"] == "2027-01-05T02:45:00Z" for record in listed["records"]
    )


def test_list_is_chronological_by_event_time_and_filterable(client: TestClient) -> None:
    late = create_record(client, event_at="2027-01-07T09:00:00+05:30", description="Late")
    early = create_record(client, event_at="2027-01-05T09:00:00+05:30", description="Early")
    middle = create_record(client, event_at="2027-01-06T09:00:00+05:30", description="Middle")

    listed = client.get("/api/v1/evidence/records", params={"pond_id": POND_A}).json()
    assert [record["evidence_id"] for record in listed["records"]] == [
        early["evidence_id"],
        middle["evidence_id"],
        late["evidence_id"],
    ]
    assert listed["order"] == "chronological"

    filtered = client.get(
        "/api/v1/evidence/records",
        params={
            "pond_id": POND_A,
            "from_timestamp": "2027-01-06T09:00:00+05:30",
            "to_timestamp": "2027-01-06T09:00:00+05:30",
        },
    ).json()
    assert filtered["count"] == 1
    assert filtered["records"][0]["evidence_id"] == middle["evidence_id"]

    bad_order = client.get(
        "/api/v1/evidence/records",
        params={
            "pond_id": POND_A,
            "from_timestamp": "2027-01-07T00:00:00+05:30",
            "to_timestamp": "2027-01-05T00:00:00+05:30",
        },
    )
    assert bad_order.status_code == 422
    naive = client.get(
        "/api/v1/evidence/records",
        params={"pond_id": POND_A, "from_timestamp": "2027-01-06T09:00:00"},
    )
    assert naive.status_code == 422
    assert (
        client.get("/api/v1/evidence/records", params={"pond_id": "../bad"}).status_code
        == 422
    )


def test_ponds_are_isolated_in_listing_and_export(client: TestClient) -> None:
    record_a = create_record(client, pond_id=POND_A, description="Pond A spillway check")
    record_b = create_record(client, pond_id=POND_B, description="Pond B pump check")

    listed_a = client.get("/api/v1/evidence/records", params={"pond_id": POND_A}).json()
    listed_b = client.get("/api/v1/evidence/records", params={"pond_id": POND_B}).json()
    assert [record["evidence_id"] for record in listed_a["records"]] == [
        record_a["evidence_id"]
    ]
    assert [record["evidence_id"] for record in listed_b["records"]] == [
        record_b["evidence_id"]
    ]

    export_a = client.get("/api/v1/evidence/export/json", params={"pond_id": POND_A})
    assert export_a.status_code == 200
    body = export_a.json()
    assert body["pond"]["pond_id"] == POND_A
    assert body["record_count"] == 1
    assert body["records"][0]["evidence_id"] == record_a["evidence_id"]
    assert record_b["evidence_id"] not in export_a.text
    assert "Pond B pump check" not in export_a.text


# ---------------------------------------------------------------------------
# Amendments preserving originals
# ---------------------------------------------------------------------------


def test_amendments_are_appended_and_preserve_the_original(
    client: TestClient, evidence_dir: Path
) -> None:
    record = create_record(client, description="Original description text")
    evidence_id = record["evidence_id"]
    log_before = (evidence_dir / LOG_NAME).read_bytes()

    first = client.post(
        f"/api/v1/evidence/records/{evidence_id}/amendments",
        json={
            "correction_text": "Corrected time wording: the observation was near noon.",
            "reason": "Typo in original description",
        },
    )
    assert first.status_code == 201, first.text
    assert first.json()["amendment_seq"] == 1
    assert first.json()["preserves_original_record"] is True

    second = client.post(
        f"/api/v1/evidence/records/{evidence_id}/amendments",
        json={"correction_text": "Added that the aerator was running."},
    )
    assert second.status_code == 201
    assert second.json()["amendment_seq"] == 2

    log_after = (evidence_dir / LOG_NAME).read_bytes()
    assert log_after.startswith(log_before)
    assert len(log_after.splitlines()) == 3

    detail = client.get(f"/api/v1/evidence/records/{evidence_id}").json()
    assert detail["description"] == "Original description text"
    assert detail["event_at"] == record["event_at"]
    assert detail["recorded_at"] == record["recorded_at"]
    assert detail["amendment_count"] == 2
    assert [item["amendment_seq"] for item in detail["amendments"]] == [1, 2]
    assert detail["amendments"][0]["correction_text"].startswith("Corrected time wording")
    assert detail["amendments"][0]["reason"] == "Typo in original description"
    assert detail["amendments"][1]["reason"] is None

    # Blank corrections and unknown records are rejected.
    assert (
        client.post(
            f"/api/v1/evidence/records/{evidence_id}/amendments",
            json={"correction_text": "   "},
        ).status_code
        == 422
    )
    unknown = "00000000-0000-4000-8000-000000000000"
    assert (
        client.post(
            f"/api/v1/evidence/records/{unknown}/amendments",
            json={"correction_text": "No record"},
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/v1/evidence/records/not-a-uuid/amendments",
            json={"correction_text": "Bad id"},
        ).status_code
        == 422
    )


# ---------------------------------------------------------------------------
# Attachments
# ---------------------------------------------------------------------------


def test_attachment_copy_integrity_and_sha256(client: TestClient, evidence_dir: Path) -> None:
    record = create_record(client)
    evidence_id = record["evidence_id"]
    original_bytes = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"
    attachment = upload_attachment(
        client,
        evidence_id,
        filename="Insurance Form (signed).PDF",
        media_type="Application/PDF",
        data=original_bytes,
    )

    expected_sha = hashlib.sha256(original_bytes).hexdigest()
    assert attachment["status"] == "stored"
    assert attachment["original_filename"] == "Insurance Form (signed).PDF"
    assert attachment["media_type"] == "application/pdf"
    assert attachment["size_bytes"] == len(original_bytes)
    assert attachment["sha256"] == expected_sha
    assert attachment["file_available"] is True
    assert attachment["integrity"] == "verified"
    assert attachment["storage_name"] != attachment["original_filename"]
    assert attachment["storage_name"].startswith(attachment["attachment_id"])
    assert attachment["storage_name"].endswith(".pdf")

    stored_path = evidence_dir / ATTACHMENTS_DIR / attachment["storage_name"]
    assert stored_path.is_file()
    assert stored_path.read_bytes() == original_bytes

    detail = client.get(f"/api/v1/evidence/records/{evidence_id}").json()
    assert detail["attachment_count"] == 1
    assert detail["attachments"][0]["sha256"] == expected_sha
    assert detail["attachments"][0]["integrity"] == "verified"
    assert detail["attachments"][0]["file_available"] is True


def test_attachment_rejects_unsafe_filenames_traversal_and_bad_media(
    client: TestClient, evidence_dir: Path
) -> None:
    record = create_record(client)
    evidence_id = record["evidence_id"]
    log_path = evidence_dir / LOG_NAME
    log_size_before = log_path.stat().st_size

    unsafe_names = [
        "../evil.txt",
        "..\\evil.txt",
        "sub/dir/photo.jpg",
        "C:\\Windows\\temp\\photo.jpg",
        "CON.txt",
        "photo.jpg.",
        " photo.jpg",
        "photo\x00.jpg",
        "photo<>.jpg",
        "..",
    ]
    for filename in unsafe_names:
        response = client.post(
            f"/api/v1/evidence/records/{evidence_id}/attachments",
            json={
                "filename": filename,
                "media_type": "image/jpeg",
                "content_base64": base64.b64encode(b"x").decode("ascii"),
            },
        )
        assert response.status_code == 422, filename

    bad_media = client.post(
        f"/api/v1/evidence/records/{evidence_id}/attachments",
        json={
            "filename": "photo.jpg",
            "media_type": "not a media type",
            "content_base64": base64.b64encode(b"x").decode("ascii"),
        },
    )
    assert bad_media.status_code == 422

    bad_base64 = client.post(
        f"/api/v1/evidence/records/{evidence_id}/attachments",
        json={
            "filename": "photo.jpg",
            "media_type": "image/jpeg",
            "content_base64": "***not-base64***",
        },
    )
    assert bad_base64.status_code == 422

    assert log_path.stat().st_size == log_size_before
    attachments_dir = evidence_dir / ATTACHMENTS_DIR
    assert not attachments_dir.exists() or list(attachments_dir.iterdir()) == []


def test_attachment_size_limit_is_enforced(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.evidence.store.MAX_ATTACHMENT_BYTES", 64)
    record = create_record(client)
    response = client.post(
        f"/api/v1/evidence/records/{record['evidence_id']}/attachments",
        json={
            "filename": "large.jpg",
            "media_type": "image/jpeg",
            "content_base64": base64.b64encode(b"a" * 65).decode("ascii"),
        },
    )
    assert response.status_code == 413
    assert response.json()["detail"] == "Attachment exceeds the maximum size of 64 bytes."


def test_declared_missing_attachment_is_preserved_as_missing(client: TestClient) -> None:
    record = create_record(client)
    evidence_id = record["evidence_id"]
    response = client.post(
        f"/api/v1/evidence/records/{evidence_id}/attachments/missing",
        json={
            "filename": "damaged-net-photo.jpg",
            "note": "Photo was on a phone that no longer works.",
        },
    )
    assert response.status_code == 201, response.text
    attachment = response.json()
    assert attachment["status"] == "missing"
    assert attachment["original_filename"] == "damaged-net-photo.jpg"
    assert attachment["storage_name"] is None
    assert attachment["sha256"] is None
    assert attachment["size_bytes"] is None
    assert attachment["media_type"] is None
    assert attachment["file_available"] is False
    assert attachment["integrity"] == "declared_missing"
    assert attachment["note"] == "Photo was on a phone that no longer works."

    detail = client.get(f"/api/v1/evidence/records/{evidence_id}").json()
    assert detail["attachments"][0]["status"] == "missing"
    assert detail["attachments"][0]["sha256"] is None

    export = client.get("/api/v1/evidence/export/html", params={"pond_id": POND_A})
    assert export.status_code == 200
    assert "damaged-net-photo.jpg" in export.text
    assert "Declared missing; no file was provided" in export.text


def test_missing_or_modified_attachment_file_is_reported_honestly(
    client: TestClient, evidence_dir: Path
) -> None:
    record = create_record(client)
    evidence_id = record["evidence_id"]
    attachment = upload_attachment(client, evidence_id, data=b"original-photo-bytes")
    stored_path = evidence_dir / ATTACHMENTS_DIR / attachment["storage_name"]

    # File modified outside the system: SHA-256 mismatch is reported.
    stored_path.write_bytes(b"changed-photo-bytes")
    detail = client.get(f"/api/v1/evidence/records/{evidence_id}").json()
    assert detail["attachments"][0]["file_available"] is True
    assert detail["attachments"][0]["integrity"] == "hash_mismatch"
    assert detail["attachments"][0]["sha256"] == attachment["sha256"]

    # File deleted outside the system: kept as missing, metadata not invented.
    stored_path.unlink()
    detail = client.get(f"/api/v1/evidence/records/{evidence_id}").json()
    stored_attachment = detail["attachments"][0]
    assert stored_attachment["status"] == "stored"
    assert stored_attachment["file_available"] is False
    assert stored_attachment["integrity"] == "file_missing"
    assert stored_attachment["sha256"] == attachment["sha256"]
    assert stored_attachment["size_bytes"] == len(b"original-photo-bytes")

    html = client.get("/api/v1/evidence/export/html", params={"pond_id": POND_A}).text
    assert "Attachment file is missing from local storage" in html


# ---------------------------------------------------------------------------
# Export: JSON and HTML consistency, escaping, disclaimer
# ---------------------------------------------------------------------------


def test_export_json_and_html_are_consistent_and_escape_html(
    client: TestClient, evidence_dir: Path
) -> None:
    first = create_record(
        client,
        description='<script>alert("xss")</script> nets checked & photographed',
        event_at="2027-01-05T08:15:00+05:30",
        context_references=[
            pond_reading_reference(
                summary='<img src=x onerror="alert(1)"> simulated oxygen 4.2 mg/L'
            )
        ],
    )
    second = create_record(
        client,
        description="Farmer action: cleaned inlet screen.",
        record_type="farmer_action",
        event_at="2027-01-06T08:15:00+05:30",
    )
    first_id = first["evidence_id"]
    second_id = second["evidence_id"]
    amendment = client.post(
        f"/api/v1/evidence/records/{first_id}/amendments",
        json={
            "correction_text": 'Corrected note: <b>not</b> "net damage".',
            "reason": "Clarification <test>",
        },
    ).json()
    attachment = upload_attachment(
        client, first_id, filename="pond-evidence-photo.jpg", data=b"photo-bytes"
    )

    json_response = client.get("/api/v1/evidence/export/json", params={"pond_id": POND_A})
    assert json_response.status_code == 200
    report = json_response.json()
    assert report["export_version"] == "1.0"
    assert report["disclaimer"] == EVIDENCE_DISCLAIMER
    assert report["is_evidence_organising_only"] is True
    assert report["pond"] == {"pond_id": POND_A, "display_name": "POND ALPHA 01"}
    assert report["record_count"] == 2
    assert report["amendment_count"] == 1
    assert report["attachment_count"] == 1
    assert [record["evidence_id"] for record in report["records"]] == [first_id, second_id]
    assert report["records"][0]["amendments"][0]["amendment_id"] == amendment["amendment_id"]
    assert report["records"][0]["attachments"][0]["attachment_id"] == attachment["attachment_id"]
    assert report["records"][0]["attachments"][0]["integrity"] == "verified"

    html_response = client.get("/api/v1/evidence/export/html", params={"pond_id": POND_A})
    assert html_response.status_code == 200
    assert html_response.headers["content-type"].startswith("text/html")
    html = html_response.text

    assert EVIDENCE_DISCLAIMER in html
    assert EVIDENCE_DISCLAIMER in json_response.text
    assert "<script>alert" not in html
    assert "<img src=x" not in html
    assert "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;" in html
    assert "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;" in html
    assert "&lt;b&gt;not&lt;/b&gt; &quot;net damage&quot;." in html
    assert "Clarification &lt;test&gt;" in html
    for evidence_id in (first_id, second_id):
        assert evidence_id in html
        assert evidence_id in json_response.text
    assert "pond-evidence-photo.jpg" in html
    assert "Corrected note" in html
    assert "Farmer action: cleaned inlet screen." in html
    assert html.index(first_id) < html.index(second_id)
    assert "No context references recorded." in html
    assert "No amendments recorded." in html
    assert "No attachments recorded." in html
    assert "<script" not in html.lower()

    lower_html = html.lower()
    assert "₹" not in html
    assert "mortality" not in lower_html
    assert "disease" not in lower_html
    assert "causation" not in lower_html
    assert "rupee" not in lower_html


def test_export_reports_empty_period_and_filtering(client: TestClient) -> None:
    empty = client.get("/api/v1/evidence/export/json", params={"pond_id": POND_A})
    assert empty.status_code == 200
    empty_body = empty.json()
    assert empty_body["record_count"] == 0
    assert empty_body["records"] == []
    assert empty_body["disclaimer"] == EVIDENCE_DISCLAIMER

    html = client.get("/api/v1/evidence/export/html", params={"pond_id": POND_A})
    assert html.status_code == 200
    assert "No evidence records in the selected period." in html.text
    assert EVIDENCE_DISCLAIMER in html.text

    create_record(client, event_at="2027-01-05T08:15:00+05:30")
    filtered = client.get(
        "/api/v1/evidence/export/json",
        params={
            "pond_id": POND_A,
            "from_timestamp": "2027-02-01T00:00:00Z",
            "to_timestamp": "2027-02-28T00:00:00Z",
        },
    ).json()
    assert filtered["record_count"] == 0
    assert filtered["filters"]["from_timestamp"] == "2027-02-01T00:00:00Z"

    bad = client.get(
        "/api/v1/evidence/export/json",
        params={"pond_id": POND_A, "from_timestamp": "2027-01-01T00:00:00"},
    )
    assert bad.status_code == 422


# ---------------------------------------------------------------------------
# Empty and corrupted stores, configuration safety
# ---------------------------------------------------------------------------


def test_empty_store_lists_and_exports_without_creating_files(
    client: TestClient, evidence_dir: Path
) -> None:
    assert not evidence_dir.exists()
    listed = client.get("/api/v1/evidence/records", params={"pond_id": POND_A})
    assert listed.status_code == 200
    assert listed.json()["count"] == 0
    assert listed.json()["records"] == []
    assert not evidence_dir.exists()

    assert (
        client.get("/api/v1/evidence/export/json", params={"pond_id": POND_A}).status_code
        == 200
    )
    assert not evidence_dir.exists()

    unknown = client.get("/api/v1/evidence/records/00000000-0000-4000-8000-000000000000")
    assert unknown.status_code == 404
    assert unknown.json()["detail"] == "Evidence record not found."
    assert not evidence_dir.exists()


def test_corrupted_manifest_is_rejected_without_overwriting(
    client: TestClient, evidence_dir: Path
) -> None:
    evidence_dir.mkdir(parents=True)
    (evidence_dir / MANIFEST_NAME).write_text("{not json", encoding="utf-8")
    response = client.get("/api/v1/evidence/records", params={"pond_id": POND_A})
    assert response.status_code == 503
    assert response.json()["detail"] == "Evidence store is unavailable or corrupted."

    post = client.post("/api/v1/evidence/records", json=record_payload())
    assert post.status_code == 503
    assert not (evidence_dir / LOG_NAME).exists()
    assert (evidence_dir / MANIFEST_NAME).read_text(encoding="utf-8") == "{not json"


def test_unsupported_store_version_is_reported(
    client: TestClient, evidence_dir: Path
) -> None:
    evidence_dir.mkdir(parents=True)
    (evidence_dir / MANIFEST_NAME).write_text(
        json.dumps({"store_format": STORE_FORMAT, "store_version": 2}),
        encoding="utf-8",
    )
    response = client.get("/api/v1/evidence/records", params={"pond_id": POND_A})
    assert response.status_code == 503
    assert response.json()["detail"] == "Evidence store version is not supported."


def test_corrupted_log_lines_are_rejected_and_never_silently_dropped(
    client: TestClient, evidence_dir: Path
) -> None:
    record = create_record(client)
    log_path = evidence_dir / LOG_NAME
    good_line = log_path.read_text(encoding="utf-8")
    before = log_path.read_bytes()

    corruptions = [
        good_line + "{broken json\n",
        good_line + "\n",
        good_line + json.dumps({"event_version": 2, "event_type": "record_created"}) + "\n",
        good_line
        + json.dumps(
            {
                "event_version": 1,
                "event_type": "amendment_added",
                "appended_at": "2027-01-05T08:00:00Z",
                "payload": {
                    "amendment_id": "00000000-0000-4000-8000-000000000011",
                    "evidence_id": "00000000-0000-4000-8000-000000000012",
                    "pond_id": POND_A,
                    "amendment_seq": 1,
                    "recorded_at": "2027-01-05T08:00:00Z",
                    "recorded_timezone": "+00:00",
                    "correction_text": "Orphan amendment",
                },
            }
        )
        + "\n",
    ]
    for content in corruptions:
        log_path.write_text(content, encoding="utf-8")
        response = client.get("/api/v1/evidence/records", params={"pond_id": POND_A})
        assert response.status_code == 503
        assert response.json()["detail"] == "Evidence store is unavailable or corrupted."
        detail = client.get(f"/api/v1/evidence/records/{record['evidence_id']}")
        assert detail.status_code == 503
        post = client.post("/api/v1/evidence/records", json=record_payload())
        assert post.status_code == 503
        assert log_path.read_text(encoding="utf-8") == content

    # A log without a manifest is refused, not guessed.
    (evidence_dir / MANIFEST_NAME).unlink()
    log_path.write_bytes(before)
    response = client.get("/api/v1/evidence/records", params={"pond_id": POND_A})
    assert response.status_code == 503


def test_evidence_directory_inside_repository_is_refused(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    api_dir = Path(__file__).resolve().parents[1]
    inside_repo = api_dir / "var" / "evidence-should-not-exist"
    monkeypatch.setenv(EVIDENCE_DIR_ENV, str(inside_repo))
    response = client.get("/api/v1/evidence/records", params={"pond_id": POND_A})
    assert response.status_code == 503
    assert response.json()["detail"] == "Evidence store is not safely configured."
    assert not inside_repo.exists()


def test_evidence_directory_cannot_be_the_protected_database_path(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    protected = tmp_path / "protected.db"
    protected.write_bytes(b"")
    monkeypatch.setattr("app.evidence.config.PROTECTED_A1_DB_PATH", protected)
    monkeypatch.setenv(EVIDENCE_DIR_ENV, str(protected))
    with pytest.raises(EvidenceConfigError):
        resolve_evidence_dir()


def test_default_evidence_directory_is_outside_repository(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(EVIDENCE_DIR_ENV, raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    expected = (tmp_path / "FINORA" / "evidence-log").resolve(strict=False)
    assert default_evidence_dir() == expected
    assert resolve_evidence_dir() == expected
    assert not expected.exists()


# ---------------------------------------------------------------------------
# Existing routes remain unchanged
# ---------------------------------------------------------------------------


def test_existing_health_route_still_works(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert "status" in response.json()


def test_max_attachment_constant_is_ten_megabytes() -> None:
    assert MAX_ATTACHMENT_BYTES == 10 * 1024 * 1024


# ---------------------------------------------------------------------------
# Attachment retrieval, request limits and provenance validation
# ---------------------------------------------------------------------------


def test_attachment_download_returns_exact_bytes_and_safe_headers(
    client: TestClient, evidence_dir: Path
) -> None:
    record = create_record(client)
    data = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"
    attachment = upload_attachment(
        client,
        record["evidence_id"],
        filename="Insurance Form (signed).PDF",
        media_type="Application/PDF",
        data=data,
    )
    response = client.get(
        f"/api/v1/evidence/records/{record['evidence_id']}/attachments/"
        f"{attachment['attachment_id']}"
    )
    assert response.status_code == 200
    assert response.content == data
    assert response.headers["content-type"].startswith("application/pdf")
    disposition = response.headers["content-disposition"]
    assert disposition.startswith("attachment;")
    assert 'filename="Insurance Form (signed).PDF"' in disposition
    assert "filename*=UTF-8''" in disposition
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"] == "no-store"
    assert attachment["storage_name"] not in disposition
    assert str(evidence_dir) not in response.headers.get("content-disposition", "")
    assert all(str(evidence_dir) not in value for value in response.headers.values())


def test_attachment_download_enforces_ownership_and_valid_ids(
    client: TestClient,
) -> None:
    record_a = create_record(client, pond_id=POND_A)
    record_b = create_record(client, pond_id=POND_B)
    attachment = upload_attachment(client, record_a["evidence_id"])

    wrong_record = client.get(
        f"/api/v1/evidence/records/{record_b['evidence_id']}/attachments/"
        f"{attachment['attachment_id']}"
    )
    assert wrong_record.status_code == 404
    assert wrong_record.json()["detail"] == "Evidence attachment not found."

    unknown_attachment = client.get(
        f"/api/v1/evidence/records/{record_a['evidence_id']}/attachments/"
        "00000000-0000-4000-8000-000000000000"
    )
    assert unknown_attachment.status_code == 404
    assert unknown_attachment.json()["detail"] == "Evidence attachment not found."

    unknown_record = client.get(
        "/api/v1/evidence/records/00000000-0000-4000-8000-000000000000/"
        f"attachments/{attachment['attachment_id']}"
    )
    assert unknown_record.status_code == 404
    assert unknown_record.json()["detail"] == "Evidence record not found."

    bad_attachment_id = client.get(
        f"/api/v1/evidence/records/{record_a['evidence_id']}/attachments/not-a-uuid"
    )
    assert bad_attachment_id.status_code == 422
    assert bad_attachment_id.json()["detail"] == "Invalid attachment identifier."


def test_attachment_download_reports_missing_corrupt_and_declared_missing(
    client: TestClient, evidence_dir: Path
) -> None:
    record = create_record(client)
    evidence_id = record["evidence_id"]
    stored = upload_attachment(client, evidence_id, data=b"original-bytes")
    stored_path = evidence_dir / ATTACHMENTS_DIR / stored["storage_name"]

    stored_path.unlink()
    missing_file = client.get(
        f"/api/v1/evidence/records/{evidence_id}/attachments/{stored['attachment_id']}"
    )
    assert missing_file.status_code == 404
    assert missing_file.json()["detail"] == "Attachment is not available."
    assert str(evidence_dir) not in missing_file.text

    corrupt = upload_attachment(client, evidence_id, data=b"original-bytes")
    corrupt_path = evidence_dir / ATTACHMENTS_DIR / corrupt["storage_name"]
    corrupt_path.write_bytes(b"changed-bytes")
    corrupt_response = client.get(
        f"/api/v1/evidence/records/{evidence_id}/attachments/{corrupt['attachment_id']}"
    )
    assert corrupt_response.status_code == 409
    assert corrupt_response.json()["detail"] == "Attachment integrity check failed."
    assert "changed-bytes" not in corrupt_response.text
    assert str(evidence_dir) not in corrupt_response.text

    declared_missing = client.post(
        f"/api/v1/evidence/records/{evidence_id}/attachments/missing",
        json={"filename": "damaged-net-photo.jpg"},
    ).json()
    missing_response = client.get(
        f"/api/v1/evidence/records/{evidence_id}/attachments/"
        f"{declared_missing['attachment_id']}"
    )
    assert missing_response.status_code == 404
    assert missing_response.json()["detail"] == "Attachment is not available."


def test_attachment_download_blocks_active_html_and_svg_inline(
    client: TestClient,
) -> None:
    record = create_record(client)
    evidence_id = record["evidence_id"]
    cases = [
        ("report.html", "text/html", b"<html><script>alert(1)</script></html>"),
        (
            "shape.svg",
            "image/svg+xml",
            b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'></svg>",
        ),
    ]
    for filename, media_type, data in cases:
        attachment = upload_attachment(
            client, evidence_id, filename=filename, media_type=media_type, data=data
        )
        response = client.get(
            f"/api/v1/evidence/records/{evidence_id}/attachments/"
            f"{attachment['attachment_id']}"
        )
        assert response.status_code == 200
        assert response.content == data
        assert response.headers["content-type"].startswith("application/octet-stream")
        assert response.headers["content-disposition"].startswith("attachment;")
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["cache-control"] == "no-store"


def test_attachment_download_uses_ascii_safe_disposition_for_unicode_filename(
    client: TestClient,
) -> None:
    record = create_record(client)
    attachment = upload_attachment(
        client,
        record["evidence_id"],
        filename="साक्ष्य;report.pdf",
        media_type="application/pdf",
        data=b"pdf-bytes",
    )
    response = client.get(
        f"/api/v1/evidence/records/{record['evidence_id']}/attachments/"
        f"{attachment['attachment_id']}"
    )
    assert response.status_code == 200
    disposition = response.headers["content-disposition"]
    assert disposition.isascii()
    assert disposition.startswith("attachment;")
    assert 'filename="' in disposition
    assert "filename*=UTF-8''" in disposition
    assert "%3B" in disposition
    assert "साक्ष्य" not in disposition


def test_attachment_partial_write_failure_cleans_up_new_file(
    client: TestClient, evidence_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    record = create_record(client)
    log_path = evidence_dir / LOG_NAME
    log_before = log_path.read_bytes()
    attachments_dir = evidence_dir / ATTACHMENTS_DIR

    def fail_fsync(fd: int) -> None:
        raise OSError("simulated disk failure")

    monkeypatch.setattr("app.evidence.store.os.fsync", fail_fsync)
    response = client.post(
        f"/api/v1/evidence/records/{record['evidence_id']}/attachments",
        json={
            "filename": "photo.jpg",
            "media_type": "image/jpeg",
            "content_base64": base64.b64encode(b"photo-bytes").decode("ascii"),
        },
    )
    assert response.status_code == 503
    assert response.json()["detail"] == "Evidence store is unavailable."
    assert list(attachments_dir.iterdir()) == []
    assert log_path.read_bytes() == log_before


def test_attachment_upload_request_size_guard_rejects_content_length(
    client: TestClient, evidence_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.evidence.body_limit.MAX_ATTACHMENT_REQUEST_BYTES", 64)
    record = create_record(client)
    log_path = evidence_dir / LOG_NAME
    log_before = log_path.read_bytes()
    response = client.post(
        f"/api/v1/evidence/records/{record['evidence_id']}/attachments",
        json={
            "filename": "large.jpg",
            "media_type": "image/jpeg",
            "content_base64": base64.b64encode(b"a" * 200).decode("ascii"),
        },
    )
    assert response.status_code == 413
    assert response.json()["detail"] == (
        "Attachment request exceeds the maximum size of 64 bytes."
    )
    assert list((evidence_dir / ATTACHMENTS_DIR).iterdir()) == []
    assert log_path.read_bytes() == log_before


def test_attachment_upload_request_size_guard_bounds_streamed_body(
    client: TestClient, evidence_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.evidence.body_limit.MAX_ATTACHMENT_REQUEST_BYTES", 128)
    record = create_record(client)
    log_path = evidence_dir / LOG_NAME
    log_before = log_path.read_bytes()

    def body_chunks() -> Iterator[bytes]:
        yield b'{"filename":"large.jpg","media_type":"image/jpeg","content_base64":"'
        yield b"a" * 200
        yield b'"}'

    response = client.post(
        f"/api/v1/evidence/records/{record['evidence_id']}/attachments",
        content=body_chunks(),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413, (response.status_code, response.text)
    assert response.json()["detail"] == (
        "Attachment request exceeds the maximum size of 128 bytes."
    )
    assert list((evidence_dir / ATTACHMENTS_DIR).iterdir()) == []
    assert log_path.read_bytes() == log_before


def test_pond_reading_parameter_is_canonical_and_weather_stays_separate(
    client: TestClient,
) -> None:
    weather = {
        "context_type": "weather",
        "source_identity": "WeatherAPI.com",
        "source_timestamp": "2027-01-05T08:00:00+05:30",
        "data_mode": "external_weather",
        "provenance": "WeatherAPI.com current conditions",
        "parameter": "air_temperature_c",
        "value": 26.5,
        "unit": "°C",
    }
    response = client.post(
        "/api/v1/evidence/records",
        json=record_payload(
            context_references=[
                weather,
                pond_reading_reference(
                    parameter="ph", value=7.2, unit="pH", quality_status="ok"
                ),
                pond_reading_reference(
                    parameter="temperature_c",
                    value=28.0,
                    unit="°C",
                    quality_status="ok",
                ),
            ]
        ),
    )
    assert response.status_code == 201, response.text

    for parameter in ("air_temperature_c", "water_temperature_c"):
        rejected = client.post(
            "/api/v1/evidence/records",
            json=record_payload(
                context_references=[pond_reading_reference(parameter=parameter)]
            ),
        )
        assert rejected.status_code == 422, parameter


def test_stored_record_rejects_event_at_utc_mismatch(
    client: TestClient, evidence_dir: Path
) -> None:
    create_record(client, event_at="2027-01-05T08:15:00+05:30")
    log_path = evidence_dir / LOG_NAME
    event = json.loads(log_path.read_text(encoding="utf-8").splitlines()[0])
    event["payload"]["event_at_utc"] = "2026-01-01T00:00:00Z"
    corrupted = json.dumps(event) + "\n"
    log_path.write_text(corrupted, encoding="utf-8")

    response = client.get("/api/v1/evidence/records", params={"pond_id": POND_A})
    assert response.status_code == 503
    assert response.json()["detail"] == "Evidence store is unavailable or corrupted."
    assert log_path.read_text(encoding="utf-8") == corrupted

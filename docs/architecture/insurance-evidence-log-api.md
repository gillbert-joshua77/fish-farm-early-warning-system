# A6-MVP-01 — Insurance Evidence Log API handoff

**Status:** backend/API ready for Claude UI integration (2026-12-24). Separate desktop UI integration and end-to-end verification are not done.
**Scope:** Track A backend/API only. No Track B change and no existing API or contract change.
**Audience:** desktop UI work (Claude) and reviewers.

This is a local evidence-organising system. It does not approve insurance, decide eligibility or settle claims. It never creates incident records from threshold crossings. Records are created explicitly by the user.

## 1. Base path and storage

All routes are under `/api/v1`. Existing routes are unchanged.

The evidence store is independent of the protected application database and lives outside the repository:

- Default location: `%LOCALAPPDATA%\FINORA\evidence-log\`
- Test isolation override: `FINORA_EVIDENCE_DIR` (must be a directory outside the repository and not the protected database; otherwise the API returns 503).
- Files:
  - `manifest.json` — store format and version (`store_format = "finora-evidence-jsonl"`, `store_version = 1`), written once.
  - `records.jsonl` — append-only event log. One JSON event per line with `event_version = 1`, `event_type`, `appended_at` and `payload`.
  - `attachments/` — copied attachment bytes with unique storage names (`<attachment_id><safe extension>`).
- Original records are never edited or deleted. Amendments and attachment entries are appended and linked to the original record.
- Reads replay the whole log. A corrupt log or unsupported store version returns 503 and is never overwritten or silently truncated.
- Empty-store versus missing-manifest behaviour: no manifest and no log, or an empty log, is an empty store and returns 200. A non-empty log without a manifest, or an invalid or corrupt manifest, returns 503. A valid manifest with no log returns an empty store.
- Missing attachment files and modified attachment files are reported honestly at read time.
- Single-writer-process policy: run one API process with one Uvicorn worker. The writer lock is process-local. Do not run multiple API workers or processes against one evidence directory. There is no cross-process lock or distributed lock.
- A process crash between the attachment copy and the event append can leave an unreferenced file in `attachments/`. Ordinary write failures remove only the new unreferenced copy. The system never deletes possible evidence files.

## 2. Enumerations

Record types (`record_type`):

- `incident`
- `farmer_note`
- `farmer_action`

Context types (`context_type`) and allowed `data_mode` values:

| `context_type` | Allowed `data_mode` |
| --- | --- |
| `pond_reading` | `physical_measurement`, `simulated_demo`, `historical_replay`, `unavailable` |
| `weather` | `external_weather`, `simulated_demo`, `unavailable` |
| `alert` | `historical_replay`, `simulated_demo`, `unavailable` |
| `forecast` | `experimental_forecast`, `unavailable` |
| `historical_context` | `historical_replay`, `unavailable` |
| `scenario_context` | `scenario_context`, `unavailable` |

Attachment status (`status`): `stored`, `missing`.

Read-time attachment integrity (`integrity`):

- `verified` — file present, SHA-256 matches stored value.
- `hash_mismatch` — file present, SHA-256 differs.
- `file_missing` — stored metadata exists, file is absent.
- `declared_missing` — attachment was declared missing; no bytes were provided.
- `not_checked`

## 3. Common rules

- All request bodies reject unknown fields (HTTP 422). There are no loss amounts, claim decisions or causation fields.
- Timestamps must be ISO 8601 with an explicit timezone offset. Naive timestamps are rejected with 422.
- `event_at` keeps the user offset (`event_timezone`, e.g. `+05:30`). `event_at_utc` is the normalised UTC value ending in `Z`. `recorded_at` is server UTC with `recorded_timezone = "+00:00"`.
- `pond_id` accepts 1–64 characters matching `^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$`. Trimming is applied; `..` is rejected.
- `evidence_id`, `amendment_id`, `attachment_id` and `reference_id` are lowercase UUID strings. The server assigns all IDs. Client-supplied `reference_id` values are replaced.
- `event_at_utc` must equal the UTC normalisation of `event_at` to the stored second precision. Replay rejects a stored record where they differ.
- Attachment uploads have two limits: decoded bytes max 10 MiB (10,485,760 bytes), and raw JSON request body max 14,112,088 bytes (base64 expansion plus 128 KiB JSON overhead). Excessive `Content-Length` is rejected before body parsing. Streamed bodies are bounded before full accumulation. Both limits return 413.
- Error response shape is usually `{"detail": "..."}` (FastAPI validation failures use its standard list shape for schema errors). A standard 422 body example is shown below.

### HTTP status codes

| Code | Meaning |
| --- | --- |
| 200 | Read or export succeeded. |
| 201 | Record, amendment or attachment entry created. |
| 404 | Unknown evidence ID, unknown attachment ID, or unavailable attachment (missing file or declared missing). |
| 409 | Attachment file exists but its SHA-256 does not match the stored hash. No bytes are served. |
| 413 | Attachment request body exceeds the raw request limit, or decoded attachment exceeds 10 MiB (10,485,760 bytes). |
| 422 | Validation failure (schema, timestamp, pond ID, non-canonical pond reading parameter, unsafe filename, bad base64, out-of-range filters). |
| 503 | Evidence store not safely configured, unsupported version, corrupted or unavailable. |

Standard 422 shape (illustrative):

```json
{
  "detail": [
    {
      "type": "string_too_short",
      "loc": ["body", "description"],
      "msg": "String should have at least 1 character",
      "input": "",
      "ctx": {"min_length": 1}
    }
  ]
}
```

## 4. Schemas

### 4.1 `ContextReference` (request)

All fields are required unless marked optional. `extra="forbid"`.

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `reference_id` | string | no | Ignored from client; server assigns UUID. |
| `context_type` | enum | yes | See table above. |
| `source_identity` | string | yes | 1–200 chars. |
| `source_timestamp` | string \| null | conditional | Required unless `data_mode = "unavailable"`. Must include timezone. |
| `source_timezone` | string \| null | no | If supplied, must match the offset of `source_timestamp`. Server fills it from the timestamp. |
| `data_mode` | enum | yes | Must be allowed for `context_type`. |
| `provenance` | string | yes | 1–500 chars. |
| `parameter` | string \| null | no | 1–100 chars. Required for non-unavailable `pond_reading`. `pond_reading` allows only `dissolved_oxygen_mg_l`, `ph` and `temperature_c`. |
| `value` | number \| null | conditional | Required for non-unavailable `pond_reading`. Any value requires `unit`. |
| `unit` | string \| null | conditional | 1–50 chars. Required for non-unavailable `pond_reading`. |
| `quality_status` | string \| null | conditional | 1–100 chars. Required for non-unavailable `pond_reading`. |
| `summary` | string \| null | no | Up to 2000 chars. |
| `note` | string \| null | no | Up to 2000 chars. |

Additional rules:

- `data_mode = "unavailable"` must not include `value`, `unit` or `quality_status`. Unavailable pond readings do not require `parameter`, `unit` or `quality_status`.
- For `context_type = "pond_reading"`, `parameter` must be one of `dissolved_oxygen_mg_l`, `ph` or `temperature_c` whenever it is supplied. Weather `air_temperature_c` is not a pond reading parameter and is rejected for `pond_reading`. Weather context keeps `air_temperature_c` separate.
- Numeric thresholds are not used. Context values are references only and are never converted into incidents.

Example:

```json
{
  "context_type": "pond_reading",
  "source_identity": "SIMULATED DEMO SENSOR STREAM",
  "source_timestamp": "2027-01-05T08:10:00+05:30",
  "data_mode": "simulated_demo",
  "provenance": "FINORA simulated demo live stream",
  "parameter": "dissolved_oxygen_mg_l",
  "value": 4.2,
  "unit": "mg/L",
  "quality_status": "ok"
}
```

Response form adds server-assigned `reference_id` and `source_timezone` (for example `"+05:30"`).

### 4.2 `EvidenceRecordCreate` (request)

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `pond_id` | string | yes | 1–64 chars, pattern above. |
| `record_type` | enum | yes | `incident`, `farmer_note`, `farmer_action`. |
| `description` | string | yes | 1–4000 chars, not blank. |
| `event_at` | string | yes | ISO 8601 with timezone. |
| `context_references` | `ContextReference[]` | no | Default `[]`, max 50. |

Example request:

```json
{
  "pond_id": "pond_alpha_01",
  "record_type": "incident",
  "description": "Observed fish gathering near the pond inlet at dawn.",
  "event_at": "2027-01-05T08:15:00+05:30",
  "context_references": []
}
```

### 4.3 `StoredRecord` / `EvidenceRecord`

Immutable record stored in the log. `EvidenceRecord` adds derived counts.

| Field | Type | Notes |
| --- | --- | --- |
| `evidence_id` | string (UUID) | Server assigned. |
| `pond_id` | string | Normalised pond ID. |
| `record_type` | enum | Record type. |
| `description` | string | Original description, never overwritten. |
| `event_at` | string | Original timestamp with original offset. |
| `event_at_utc` | string | UTC timestamp ending in `Z`; must match `event_at` to the stored second precision. |
| `event_timezone` | string | Original offset, e.g. `+05:30`. |
| `recorded_at` | string | Server UTC time when the record was created. |
| `recorded_timezone` | string | `+00:00`. |
| `context_references` | `ContextReference[]` | Stored references with server IDs. |
| `amendment_count` | integer | `EvidenceRecord` only; number of amendments. |
| `attachment_count` | integer | `EvidenceRecord` only; number of attachment entries (stored + missing). |

### 4.4 `AmendmentCreate` (request)

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `correction_text` | string | yes | 1–4000 chars, not blank. |
| `reason` | string \| null | no | 1–500 chars. |

### 4.5 `Amendment` (response)

| Field | Type | Notes |
| --- | --- | --- |
| `amendment_id` | string (UUID) | Server assigned. |
| `evidence_id` | string (UUID) | Original record. |
| `pond_id` | string | Same as original record. |
| `amendment_seq` | integer | Contiguous, starts at 1. |
| `recorded_at` | string | Server UTC time. |
| `recorded_timezone` | string | `+00:00`. |
| `correction_text` | string | Correction text. |
| `reason` | string \| null | Optional reason. |
| `preserves_original_record` | boolean | Always `true`. |

### 4.6 Attachment request schemas

`AttachmentUploadRequest`:

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `filename` | string | yes | 1–255 chars; display filename only. Rejects `..`, `/`, `\`, `:`, `<`, `>`, `"`, `|`, `?`, `*`, control chars, trailing dot, Windows reserved names (`CON`, `NUL`, `COM1`, etc.). |
| `media_type` | string | yes | 1–127 chars, `type/subtype` pattern; normalised to lower case. |
| `content_base64` | string | yes | Strict base64 of the exact source bytes. Decoded size max 10 MiB. |

`AttachmentMissingRequest`:

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `filename` | string | yes | Same filename rules. |
| `note` | string \| null | no | 1–500 chars. |

### 4.7 `StoredAttachment` / `Attachment` (response)

| Field | Type | Notes |
| --- | --- | --- |
| `attachment_id` | string (UUID) | Server assigned. |
| `evidence_id` | string (UUID) | Original record. |
| `pond_id` | string | Same as original record. |
| `status` | enum | `stored` or `missing`. |
| `original_filename` | string | Preserved display filename. |
| `storage_name` | string \| null | Safe unique storage name; `null` for `missing`. |
| `sha256` | string \| null | Lowercase hex SHA-256 of original bytes; `null` for `missing`. |
| `size_bytes` | integer \| null | Original byte size; `null` for `missing`. |
| `media_type` | string \| null | Normalised media type; `null` for `missing`. |
| `recorded_at` | string | Server UTC time. |
| `recorded_timezone` | string | `+00:00`. |
| `note` | string \| null | Note for missing attachments. |
| `file_available` | boolean \| null | `Attachment` only. Read-time check. `false` when missing or file absent. |
| `integrity` | enum | `Attachment` only. Read-time check; see Section 2. |

### 4.8 `EvidenceRecordDetail`

All `EvidenceRecord` fields plus:

| Field | Type | Notes |
| --- | --- | --- |
| `amendments` | `Amendment[]` | In `amendment_seq` order. |
| `attachments` | `Attachment[]` | In append order, with read-time integrity. |

### 4.9 `EvidenceListResponse`

| Field | Type | Notes |
| --- | --- | --- |
| `pond_id` | string | Normalised pond ID. |
| `from_timestamp` | string \| null | Echo of query filter. |
| `to_timestamp` | string \| null | Echo of query filter. |
| `order` | `"chronological"` | Always chronological by `event_at_utc`, then `recorded_at`, then `evidence_id`. |
| `count` | integer | Number of records returned. |
| `records` | `EvidenceRecord[]` | Matching records for this pond only. Each item has `amendment_count` and `attachment_count`, but no `amendments` or `attachments` arrays. Use the detail route for full arrays. |

### 4.10 `EvidenceExport` (JSON export)

| Field | Type | Notes |
| --- | --- | --- |
| `export_version` | `"1.0"` | Fixed. |
| `generated_at` | string | Server UTC time. |
| `pond` | object | `{ "pond_id": string, "display_name": string }`. `display_name` is derived from `pond_id` (underscores to spaces, upper case); it is not stored metadata. |
| `filters` | object | `{ "from_timestamp": string \| null, "to_timestamp": string \| null }`. |
| `record_count` | integer | Records in export. |
| `amendment_count` | integer | Total amendments across records. |
| `attachment_count` | integer | Total attachment entries (stored + missing). |
| `records` | `EvidenceRecordDetail[]` | Chronological records. |
| `disclaimer` | string | Fixed disclaimer text (Section 5). |
| `limitations` | string[] | Fixed limitation list (Section 5). |
| `is_evidence_organising_only` | `true` | Fixed. |

## 5. Fixed report text

Disclaimer:

> Supporting evidence record only. This report does not guarantee insurance eligibility, claim acceptance or settlement, and does not replace insurer assessment or official inspection.

Limitations:

1. Evidence records are entered explicitly by the user. The system does not create incident records automatically from readings or threshold crossings.
2. Simulated demo readings, historical replay readings, experimental forecasts, external weather and scenario context stay separate. They are not physical measurements unless the user explicitly marks them as physical measurements.
3. Unavailable information is shown as unavailable. Missing attachments are kept as missing and are never recreated or replaced.
4. Amendments are appended and linked to the original record. Original record entries are never overwritten or deleted.

Exports never add rupee-loss estimates, disease claims, mortality claims or causation statements.

## 6. Endpoints

### 6.1 Create record

`POST /api/v1/evidence/records`

Request: `EvidenceRecordCreate`.
Response `201`: `EvidenceRecordDetail` (with empty `amendments` and `attachments` arrays).

Example response (abridged):

```json
{
  "evidence_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "pond_id": "pond_alpha_01",
  "record_type": "incident",
  "description": "Observed fish gathering near the pond inlet at dawn.",
  "event_at": "2027-01-05T08:15:00+05:30",
  "event_at_utc": "2027-01-05T02:45:00Z",
  "event_timezone": "+05:30",
  "recorded_at": "2026-12-24T10:00:00Z",
  "recorded_timezone": "+00:00",
  "context_references": [],
  "amendment_count": 0,
  "attachment_count": 0,
  "amendments": [],
  "attachments": []
}
```

### 6.2 List records by pond and time

`GET /api/v1/evidence/records`

Query parameters:

| Name | Type | Required | Notes |
| --- | --- | --- | --- |
| `pond_id` | string | yes | 1–64 chars; validated as above. |
| `from_timestamp` | string | no | ISO 8601 with timezone; inclusive lower bound on `event_at_utc`. |
| `to_timestamp` | string | no | ISO 8601 with timezone; inclusive upper bound. Must not be before `from_timestamp`. |

Response `200`: `EvidenceListResponse`. Empty store or no matching records returns `count = 0` and `records = []`. Reads do not create the store directory.

Example:

```text
GET /api/v1/evidence/records?pond_id=pond_alpha_01&from_timestamp=2027-01-01T00:00:00%2B05:30&to_timestamp=2027-01-31T23:59:59%2B05:30
```

```json
{
  "pond_id": "pond_alpha_01",
  "from_timestamp": "2027-01-01T00:00:00+05:30",
  "to_timestamp": "2027-01-31T23:59:59+05:30",
  "order": "chronological",
  "count": 1,
  "records": [
    {
      "evidence_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      "pond_id": "pond_alpha_01",
      "record_type": "incident",
      "description": "Observed fish gathering near the pond inlet at dawn.",
      "event_at": "2027-01-05T08:15:00+05:30",
      "event_at_utc": "2027-01-05T02:45:00Z",
      "event_timezone": "+05:30",
      "recorded_at": "2026-12-24T10:00:00Z",
      "recorded_timezone": "+00:00",
      "context_references": [],
      "amendment_count": 0,
      "attachment_count": 0
    }
  ]
}
```

### 6.3 Read one record

`GET /api/v1/evidence/records/{evidence_id}`

Response `200`: `EvidenceRecordDetail` with amendments and attachments (including read-time integrity). Unknown ID returns 404; malformed ID returns 422; corrupt store returns 503.

Pond scoping: this individual-record lookup is by server-assigned `evidence_id` only. It is not filtered by `pond_id`. List and export routes are pond-scoped. Treat `evidence_id` as an unguessable local handle and do not use this route to cross-check another pond's records in the UI.

### 6.4 Add amendment

`POST /api/v1/evidence/records/{evidence_id}/amendments`

Request: `AmendmentCreate`.
Response `201`: `Amendment`.

The original record is unchanged. Each amendment gets the next `amendment_seq`. Example:

```json
{
  "amendment_id": "b1c2d3e4-0000-4000-8000-000000000001",
  "evidence_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "pond_id": "pond_alpha_01",
  "amendment_seq": 1,
  "recorded_at": "2026-12-24T10:05:00Z",
  "recorded_timezone": "+00:00",
  "correction_text": "Corrected time wording: the observation was near noon.",
  "reason": "Typo in original description",
  "preserves_original_record": true
}
```

### 6.5 Upload attachment

`POST /api/v1/evidence/records/{evidence_id}/attachments`

Request: `AttachmentUploadRequest`.
Response `201`: `Attachment` with `status = "stored"`, `file_available = true`, `integrity = "verified"`.

Behaviour:

- Bytes are decoded from strict base64 and copied with exclusive create into `attachments/<attachment_id><safe extension>`. The source file is never moved or modified.
- Safe unique storage name is generated; original display filename is preserved.
- Unsafe filenames, path traversal, invalid media type, invalid base64 and oversized files are rejected with 422 or 413 and leave the store unchanged.
- Request body guard: excessive `Content-Length` is rejected early. Streamed bodies are bounded before full accumulation. The decoded 10 MiB limit remains enforced in the store.
- An ordinary write failure removes only the new unreferenced copy. A process crash between file write and event append can leave an unreferenced file; the system never deletes possible evidence files.
- No cloud upload or external storage is used.
- The desktop must read the selected file locally, encode the exact bytes as base64 and send this JSON body.

Example request body (abridged base64):

```json
{
  "filename": "Insurance Form (signed).PDF",
  "media_type": "application/pdf",
  "content_base64": "JVBERi0xLjQK..."
}
```

Example response:

```json
{
  "attachment_id": "d4e5f6a7-0000-4000-8000-000000000002",
  "evidence_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "pond_id": "pond_alpha_01",
  "status": "stored",
  "original_filename": "Insurance Form (signed).PDF",
  "storage_name": "d4e5f6a7-0000-4000-8000-000000000002.pdf",
  "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "size_bytes": 34,
  "media_type": "application/pdf",
  "recorded_at": "2026-12-24T10:07:00Z",
  "recorded_timezone": "+00:00",
  "note": null,
  "file_available": true,
  "integrity": "verified"
}
```

### 6.6 Declare missing attachment

`POST /api/v1/evidence/records/{evidence_id}/attachments/missing`

Request: `AttachmentMissingRequest`.
Response `201`: `Attachment` with `status = "missing"`, `file_available = false`, `integrity = "declared_missing"`, and `storage_name`, `sha256`, `size_bytes`, `media_type` all `null`.

Use this when an attachment is expected but unavailable. Never send placeholder bytes.

Example response:

```json
{
  "attachment_id": "e5f6a7b8-0000-4000-8000-000000000003",
  "evidence_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "pond_id": "pond_alpha_01",
  "status": "missing",
  "original_filename": "damaged-net-photo.jpg",
  "storage_name": null,
  "sha256": null,
  "size_bytes": null,
  "media_type": null,
  "recorded_at": "2026-12-24T10:08:00Z",
  "recorded_timezone": "+00:00",
  "note": "Photo was on a phone that no longer works.",
  "file_available": false,
  "integrity": "declared_missing"
}
```

### 6.7 Download attachment

`GET /api/v1/evidence/records/{evidence_id}/attachments/{attachment_id}`

Returns the stored attachment bytes only after ownership and SHA-256 verification.

Response `200` headers:

- `Content-Type`: stored media type. Active types `text/html`, `application/xhtml+xml` and `image/svg+xml` are forced to `application/octet-stream` so they are not served inline as active content.
- `Content-Disposition`: `attachment; filename="<ascii fallback>"; filename*=UTF-8''<percent-encoded original filename>`. Storage names and filesystem paths are never exposed.
- `X-Content-Type-Options: nosniff`
- `Cache-Control: no-store`

Errors:

- Unknown record: 404 `Evidence record not found.`
- Unknown attachment, or attachment that belongs to another record: 404 `Evidence attachment not found.`
- Declared-missing attachment or stored file absent from disk: 404 `Attachment is not available.`
- Stored file present but SHA-256 mismatch: 409 `Attachment integrity check failed.` No bytes are served.
- Malformed attachment ID: 422 `Invalid attachment identifier.`
- Corrupt store or unreadable store: 503 generic store error.

Response bodies never include the evidence directory or storage path.

### 6.8 Export JSON

`GET /api/v1/evidence/export/json`

Query parameters: `pond_id` (required), `from_timestamp` (optional), `to_timestamp` (optional). Same semantics as listing.
Response `200`: `Content-Type: application/json`, body `EvidenceExport`. The response is inline; there is no `Content-Disposition` header. To save a file, the desktop must fetch the response and create a local download/blob. The export does not create files on the server.

Example (abridged):

```json
{
  "export_version": "1.0",
  "generated_at": "2026-12-24T10:10:00Z",
  "pond": { "pond_id": "pond_alpha_01", "display_name": "POND ALPHA 01" },
  "filters": { "from_timestamp": null, "to_timestamp": null },
  "record_count": 1,
  "amendment_count": 1,
  "attachment_count": 1,
  "records": [
    {
      "evidence_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      "pond_id": "pond_alpha_01",
      "record_type": "incident",
      "description": "Observed fish gathering near the pond inlet at dawn.",
      "event_at": "2027-01-05T08:15:00+05:30",
      "event_at_utc": "2027-01-05T02:45:00Z",
      "event_timezone": "+05:30",
      "recorded_at": "2026-12-24T10:00:00Z",
      "recorded_timezone": "+00:00",
      "context_references": [],
      "amendment_count": 1,
      "attachment_count": 1,
      "amendments": [
        {
          "amendment_id": "b1c2d3e4-0000-4000-8000-000000000001",
          "evidence_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
          "pond_id": "pond_alpha_01",
          "amendment_seq": 1,
          "recorded_at": "2026-12-24T10:05:00Z",
          "recorded_timezone": "+00:00",
          "correction_text": "Corrected time wording: the observation was near noon.",
          "reason": "Typo in original description",
          "preserves_original_record": true
        }
      ],
      "attachments": [
        {
          "attachment_id": "d4e5f6a7-0000-4000-8000-000000000002",
          "evidence_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
          "pond_id": "pond_alpha_01",
          "status": "stored",
          "original_filename": "Insurance Form (signed).PDF",
          "storage_name": "d4e5f6a7-0000-4000-8000-000000000002.pdf",
          "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
          "size_bytes": 34,
          "media_type": "application/pdf",
          "recorded_at": "2026-12-24T10:07:00Z",
          "recorded_timezone": "+00:00",
          "note": null,
          "file_available": true,
          "integrity": "verified"
        }
      ]
    }
  ],
  "disclaimer": "Supporting evidence record only. This report does not guarantee insurance eligibility, claim acceptance or settlement, and does not replace insurer assessment or official inspection.",
  "limitations": ["..."],
  "is_evidence_organising_only": true
}
```

### 6.9 Export printable HTML

`GET /api/v1/evidence/export/html`

Query parameters: same as JSON export.
Response `200`: `Content-Type: text/html; charset=utf-8`, a self-contained printable document built from the same `EvidenceExport` object as the JSON export, so record order, counts, amendments, attachments, provenance and unavailable fields match. The response is inline; there is no `Content-Disposition` header. The desktop can open the HTML response in a new window or fetch it and create a local file for printing.

The HTML includes:

- Pond identity and report summary (generated time, period, counts).
- The full disclaimer and limitation list.
- One section per record in chronological order with event/recorded timestamps and timezones, description, context references (type, data mode, source identity and timestamp, provenance, parameter, value/unit, quality status), amendments and attachments (status, filename, media type, size, SHA-256, integrity, recorded time).
- Explicit "Unavailable" / "Not provided" / "No ... recorded." text for missing information.
- HTML escaping of every dynamic value. Untrusted text is never rendered as markup.
- Print CSS with page-break handling for records.

The renderer adds no rupee amounts, disease or mortality claims, or causation statements.

## 7. Desktop integration notes for Claude

- Keep the UI additive under `apps/desktop/`. Do not change existing panels, contracts or Track A–B payloads.
- Use the existing API client pattern in `apps/desktop/src/api/client.ts` and add functions for the routes above.
- Record creation must be explicit user action. Do not auto-create records from live readings, alert previews, forecasts or scenario state.
- When showing context references, preserve and display `data_mode` and `provenance` clearly. Simulated, historical, forecast, weather and scenario data must stay visually separate from the user's description. Do not label simulated data as a physical measurement.
- Render unavailable fields as unavailable. Do not fill them with guesses.
- For attachments, use local file selection, read exact bytes with `FileReader`/base64, and send the JSON body above. Offer the "declare missing" action separately. Use the download route for preview or Save As; treat `404` as missing and `409` as an integrity warning. Never treat a failed download as proof of a corrupted original file without showing the integrity status.
- Show amendments as corrections linked to the original record. Do not offer edit/delete of originals.
- For export, fetch or open `/api/v1/evidence/export/html` and `/api/v1/evidence/export/json` with the selected pond and optional period. Responses are inline, not file attachments; create a browser download if the UI needs Save As. Use the server disclaimer text as-is.
- All IDs are server-assigned. Do not send IDs except when calling record-scoped routes.

### Claude UI action matrix

| UI action | Allowed backend call | Required UI behaviour |
| --- | --- | --- |
| Select pond and period | `GET /evidence/records` with `pond_id` and optional aware timestamps | Show chronological records for one pond. |
| Open one record | `GET /evidence/records/{evidence_id}` | Show original description, provenance, amendments and attachment metadata. |
| Create incident, note or action | `POST /evidence/records` | Explicit user action only. Never auto-create from readings, alerts, forecasts, thresholds or scenarios. |
| Add correction | `POST /evidence/records/{evidence_id}/amendments` | Append correction. Keep original visible. Never offer edit or delete of original. |
| Attach selected file | `POST /evidence/records/{evidence_id}/attachments` | User selects local file; send exact bytes as base64. Handle 413 size error and 422 validation error. |
| Download stored attachment | `GET /evidence/records/{evidence_id}/attachments/{attachment_id}` | Save or preview as attachment. Show integrity error on 409; show unavailable on 404. |
| Declare attachment missing | `POST /evidence/records/{evidence_id}/attachments/missing` | Record missing status without placeholder bytes. Never invent a file. |
| Export JSON or printable HTML | `GET /evidence/export/json` or `/evidence/export/html` | Filter by one pond and optional period. Create local download if needed. Keep exact disclaimer. |
| Show context reference | Record response fields | Show `context_type`, `data_mode`, `source_identity`, `source_timestamp`, `provenance` and availability exactly. Keep simulated, historical, weather, forecast and scenario data visually separate. |

## 8. Implementation map

- Schemas: `apps/api/app/schemas/evidence.py`
- Store and event replay: `apps/api/app/evidence/store.py`
- Validation and attachment decoding: `apps/api/app/evidence/validation.py`
- Storage path safety: `apps/api/app/evidence/config.py`
- Errors: `apps/api/app/evidence/errors.py`
- HTML renderer: `apps/api/app/evidence/export.py`
- Upload request body guard: `apps/api/app/evidence/body_limit.py`
- Routes: `apps/api/app/api/v1/evidence.py`
- Router registration: `apps/api/app/api/v1/router.py`
- Focused tests: `apps/api/tests/test_evidence_api.py`
- Test-isolation regression check: `apps/api/tests/test_evidence_test_isolation.py`

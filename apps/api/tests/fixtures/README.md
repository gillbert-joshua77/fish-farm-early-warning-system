# Contract fixtures (Track A / Sprint 3.2)

- `pond_display_snapshot_contract_example.json`
  - **CONTRACT EXAMPLE ONLY (Section 5). Not real pond data.**
  - Preserves the approved v1.0.0 Section 5 structure/values (documented placeholders/nulls).
  - Do not treat as measurements or real pond metadata.

- `pond_display_snapshot_historical_sanitized.json`
  - **Sanitized historical snapshot fixture generated from verified historical evidence** (pond `ara2_0677080b`, historical replay).
  - Readings/QC/timestamps come from the verified historical source via the adapter; no readings or metadata were invented.
  - Envelope IDs/timestamps are normalized for fixture stability; source reference is the safe non-sensitive label.
  - Contains no secrets, local paths, archive paths, hashes/proofs, or protected DB details.

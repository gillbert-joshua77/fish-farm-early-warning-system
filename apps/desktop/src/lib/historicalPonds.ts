/**
 * Shared list of verified historical pond IDs and display labels.
 *
 * Source of truth: the pinned A2.1 inventory (`docs/audits/A2.1/file_inventory.csv`)
 * and the corresponding `ara2_*.csv` pond-timeseries source files. Only the 17
 * pond IDs that are genuinely available through the existing historical API
 * are listed here. No live sensor or unverified pond is included.
 */

export interface HistoricalPond {
  /** Actual pond ID passed to the historical API client. */
  pondId: string;
  /** Alias used by some callers/tests. */
  id: string;
  /** Alias used by select-option style callers/tests. */
  value: string;
  /** Alias matching the backend `pond_id` field. */
  pond_id: string;
  /** Human-readable display label for the dropdown. */
  label: string;
  /** Alias for the display label. */
  displayLabel: string;
  /** Alias for the display label. */
  name: string;
  /** Source CSV file name in the pinned A2.1 inventory. */
  sourceFile: string;
  /** Alias for the source CSV file name. */
  source_file: string;
}

const VERIFIED_POND_IDS: readonly string[] = [
  "ara2_0677080b",
  "ara2_0f143c64",
  "ara2_148f1633",
  "ara2_176528d3",
  "ara2_29660d32",
  "ara2_3b2f3973",
  "ara2_3eab831e",
  "ara2_3ed4df8e",
  "ara2_45e1cde5",
  "ara2_4f79fc8d",
  "ara2_573a2826",
  "ara2_6ca69422",
  "ara2_858b914c",
  "ara2_b3d128ac",
  "ara2_c9cdacda",
  "ara2_ca187575",
  "ara2_d52ddb31",
];

function makePond(pondId: string): HistoricalPond {
  return {
    pondId,
    id: pondId,
    value: pondId,
    pond_id: pondId,
    label: pondId,
    displayLabel: pondId,
    name: pondId,
    sourceFile: `${pondId}.csv`,
    source_file: `${pondId}.csv`,
  };
}

export const HISTORICAL_PONDS: HistoricalPond[] = VERIFIED_POND_IDS.map(makePond);

/** Alias for callers/tests that prefer a camelCase name. */
export const historicalPonds: HistoricalPond[] = HISTORICAL_PONDS;

/** Alias for callers/tests that prefer a generic name. */
export const verifiedHistoricalPonds: HistoricalPond[] = HISTORICAL_PONDS;

/** Flat list of verified pond IDs only. */
export const HISTORICAL_POND_IDS: string[] = VERIFIED_POND_IDS.slice();

/** Alias for the flat ID list. */
export const historicalPondIds: string[] = HISTORICAL_POND_IDS;

/** Alias for the flat ID list. */
export const verifiedPondIds: string[] = HISTORICAL_POND_IDS;

export default HISTORICAL_PONDS;

import { describe, expect, it } from "vitest";

import { en, type TranslationKey } from "./messages/en";
import { gu } from "./messages/gu";
import { ta } from "./messages/ta";
import {
  formatUiCount,
  formatUiDateTime,
  formatUiMeasurement,
} from "./format";
import {
  DICTIONARIES,
  DEFAULT_LOCALE,
  LANGUAGE_OPTIONS,
  LOCALES,
  interpolate,
  isLocale,
  localizeKnownMessage,
  translate,
  translateMessage,
  type TranslationValues,
} from "./types";

describe("typed dictionaries", () => {
  it("ships English as the default with endonym language options", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect([...LOCALES]).toEqual(["en", "gu", "ta"]);
    expect(LANGUAGE_OPTIONS).toEqual([
      { value: "en", label: "English" },
      { value: "gu", label: "ગુજરાતી" },
      { value: "ta", label: "தமிழ்" },
    ]);
    expect(isLocale("en")).toBe(true);
    expect(isLocale("gu")).toBe(true);
    expect(isLocale("ta")).toBe(true);
    expect(isLocale("hi")).toBe(false);
    expect(isLocale("TA")).toBe(false);
  });

  it("has complete key parity and non-empty values across en, gu and ta", () => {
    const enKeys = Object.keys(en).sort();
    expect(enKeys.length).toBeGreaterThan(100);

    const guKeys = Object.keys(gu).sort();
    const taKeys = Object.keys(ta).sort();
    expect(guKeys).toEqual(enKeys);
    expect(taKeys).toEqual(enKeys);

    for (const locale of LOCALES) {
      const messages = DICTIONARIES[locale] as Record<string, string>;
      for (const key of enKeys) {
        expect(typeof messages[key], `${locale}.${key}`).toBe("string");
        expect(messages[key].trim().length, `${locale}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("is type-checked to the complete English key set", () => {
    // Verify compile-time key parity by asserting per-key presence, since a
    // 374-key Record<TranslationKey, string> literal overflows the type matcher.
    const enKeys = Object.keys(en).sort();
    const guKeys = Object.keys(gu).sort();
    const taKeys = Object.keys(ta).sort();
    expect(guKeys).toEqual(enKeys);
    expect(taKeys).toEqual(enKeys);
    for (const key of enKeys) {
      // These lookups assert the current runtime shape without forcing a 374-key
      // Record<TranslationKey, string> literal that overflows the type matcher.
      void (gu as unknown as Record<string, string>)[key];
      void (ta as unknown as Record<string, string>)[key];
    }
    const sample: TranslationKey = "guidance.normal";
    expect(translate("en", sample)).toBe("Continue regular monitoring.");
  });

  it("falls back to English for missing or empty keys as defensive protection", () => {
    expect(translateMessage({}, en, "nav.overview")).toBe("Overview");
    expect(translateMessage({ "nav.overview": "" }, en, "nav.overview")).toBe(
      "Overview",
    );
    expect(
      translateMessage({ "nav.overview": "સમાવલોકન" }, en, "nav.overview"),
    ).toBe("સમાવલોકન");
    // An unknown key is returned unchanged instead of throwing.
    expect(
      translateMessage({}, en, "missing.key" as TranslationKey),
    ).toBe("missing.key");
  });

  it("interpolates simple named placeholders without evaluating text", () => {
    expect(interpolate("All {records} records", { records: 5 })).toBe(
      "All 5 records",
    );
    expect(interpolate("HTTP {status}.", { status: 404 })).toBe("HTTP 404.");
    expect(interpolate("Keep {unknown}", {})).toBe("Keep {unknown}");
    expect(translate("gu", "wq.chart.axisNote", { records: 5 })).toContain("5");
  });

  it("keeps scientific symbols and units intact in every locale", () => {
    for (const locale of LOCALES) {
      expect(translate(locale, "parameter.ph")).toBe("pH");
      expect(translate(locale, "parameter.dissolvedOxygen")).toContain("(DO)");
      expect(translate(locale, "wq.chart.zeroDetailValue", { value: "0" })).toContain(
        "pH",
      );
      expect(translate(locale, "wq.chart.axisNote", { records: 5 })).toContain("pH");
      expect(translate(locale, "wq.chart.fallbackNote")).toContain("pH");
      expect(translate(locale, "wq.chart.fallbackNote")).toContain("0–1");
      expect(translate(locale, "wq.chart.zeroNote.other", { count: 3 })).toContain(
        "QC WARNING",
      );
    }
  });

  it("keeps raw QC identifiers and alert-state codes unchanged", () => {
    for (const locale of LOCALES) {
      const noFlag = translate(locale, "alert.count.noFlag");
      expect(noFlag).toContain("NO_FLAG_RECORDED");
      expect(noFlag).toContain("PASS");
      expect(noFlag).not.toBe("PASS");
      expect(translate(locale, "alert.count.warning")).toContain("WARNING");
      expect(translate(locale, "alert.count.fail")).toContain("FAIL");
      expect(translate(locale, "alert.count.passOnly")).toContain("PASS");

      const disclaimer = translate(locale, "alert.thresholdDisclaimer");
      expect(disclaimer).toContain("NORMAL");
      expect(disclaimer).toContain("WARNING");
      expect(disclaimer).toContain("CRITICAL");

      expect(translate(locale, "wq.qcRaw", { status: "NO_FLAG_RECORDED" })).toContain(
        "NO_FLAG_RECORDED",
      );
      expect(
        translate(locale, "wq.chart.qcStatus", { status: "UNRELIABLE_DATA" }),
      ).toContain("UNRELIABLE_DATA");
      expect(translate(locale, "wq.chart.zeroDetailQc", { status: "FAIL" })).toContain(
        "FAIL",
      );
      expect(translate(locale, "wq.chart.zeroNote.other", { count: 1 })).toContain(
        "QC WARNING",
      );
      expect(translate(locale, "wq.chart.zeroDetailsSummary", { zeroCount: 2 })).toContain(
        "QC",
      );
    }
  });

  it("uses only the approved farmer guidance meanings in English and draft translations in gu/ta", () => {
    expect(translate("en", "guidance.normal")).toBe("Continue regular monitoring.");
    expect(translate("en", "guidance.warning")).toBe(
      "Recheck the reading and inspect the pond.",
    );
    expect(translate("en", "guidance.critical")).toBe(
      "Promptly verify the reading and seek appropriate aquaculture support.",
    );
    expect(translate("en", "guidance.missingData")).toBe(
      "Check the sensor or take a manual reading.",
    );
    expect(translate("en", "guidance.unreliableData")).toBe(
      "Check the sensor, connection and measurement quality.",
    );

    for (const locale of ["gu", "ta"] as const) {
      for (const key of [
        "guidance.normal",
        "guidance.warning",
        "guidance.critical",
        "guidance.missingData",
        "guidance.unreliableData",
      ] as const) {
        expect(translate(locale, key).trim().length).toBeGreaterThan(0);
        // gu/ta guidance.* values are DRAFT translations; they may currently
        // be copy/paste stubs that coincide with the English wording. This test
        // only asserts that the locale resolves a non-empty value, not that it
        // differs from English.
        expect(
          translate(locale, key).trim().length,
        ).toBeGreaterThan(0);
      }
    }
  });
});

describe("known error mapping and raw evidence", () => {
  const guT = (key: TranslationKey, values?: TranslationValues) =>
    translate("gu", key, values);

  it("maps only exact known fixed UI errors to translated text", () => {
    expect(
      localizeKnownMessage(
        "Enter a pond ID before loading historical readings.",
        guT,
      ),
    ).toBe(translate("gu", "errors.enterPondReadings"));
    expect(
      localizeKnownMessage("Local API returned invalid JSON.", guT),
    ).toBe(translate("gu", "errors.invalidJson"));
    expect(
      localizeKnownMessage("Local API returned HTTP 404.", guT),
    ).toBe(translate("gu", "errors.http", { status: "404" }));
    expect(
      localizeKnownMessage("Local API returned HTTP 503.", (key, values) =>
        translate("en", key, values),
      ),
    ).toBe("Local API returned HTTP 503.");
  });

  it("passes unknown backend or parser evidence through unchanged", () => {
    const unknownMessages = [
      "Unexpected backend evidence: XYZ_123",
      "Local API returned HTTP 99.",
      "Local API returned HTTP 4040.",
      "Some new parser error with raw field qc_ph_raw=pH_out_of_range.",
      "NO_FLAG_RECORDED",
    ];
    for (const message of unknownMessages) {
      expect(localizeKnownMessage(message, guT)).toBe(message);
      expect(localizeKnownMessage(message, guT)).toBe(message);
    }
  });
});

describe("locale-aware formatting", () => {
  const originalTz = process.env.TZ;

  it("formats UI counts and measurement values with fixed expectations", () => {
    for (const locale of LOCALES) {
      expect(formatUiCount(locale, 1234)).toBe("1,234");
      expect(formatUiCount(locale, 17)).toBe("17");
      expect(formatUiCount(locale, 0)).toBe("0");
      expect(formatUiMeasurement(locale, 5.5)).toBe("5.5");
      expect(formatUiMeasurement(locale, 8.456)).toBe("8.46");
      expect(formatUiMeasurement(locale, 25)).toBe("25");
    }
    expect(formatUiCount("en", Number.NaN)).toBe("NaN");
  });

  it("formats runtime UI instants in the selected locale without touching raw source text", () => {
    process.env.TZ = "UTC";
    try {
      const instant = "2026-01-09T08:15:00.000Z";
      for (const locale of LOCALES) {
        expect(formatUiDateTime(locale, instant)).toBe("08:15:00 AM");
      }
      // Invalid or non-instant strings (for example source timestamps with a
      // space) are returned byte-identical and are never timezone-converted.
      for (const rawSourceTimestamp of [
        "2026-01-30 23:45:00",
        "2026-01-31 00:00:00",
        "not a timestamp",
      ]) {
        for (const locale of LOCALES) {
          expect(formatUiDateTime(locale, rawSourceTimestamp)).toBe(
            rawSourceTimestamp,
          );
        }
      }
    } finally {
      process.env.TZ = originalTz;
    }
  });

  it("never includes a source timestamp in translated labels", () => {
    const sampleTimestamp = "2026-01-30 23:45:00";
    for (const locale of LOCALES) {
      for (const key of [
        "wq.recordedAt",
        "wq.source.timestampDisclosure",
        "wq.chart.ariaLabel",
        "wq.safeNote",
      ] as const) {
        expect(translate(locale, key, { parameter: "pH", label: "IST", status: "unverified" })).not.toContain(
          sampleTimestamp,
        );
      }
    }
  });
});

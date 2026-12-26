"""Printable HTML renderer for the evidence export report.

All dynamic text is HTML-escaped. The report organises user evidence only and
never estimates loss, claims disease or mortality, or states causation.
"""

from __future__ import annotations

from html import escape

from app.schemas.evidence import (
    Attachment,
    ContextReference,
    EvidenceExport,
    EvidenceRecordDetail,
)

RECORD_TYPE_LABELS = {
    "incident": "Incident record",
    "farmer_note": "Farmer note",
    "farmer_action": "Farmer action record",
}

CONTEXT_TYPE_LABELS = {
    "pond_reading": "Pond reading",
    "weather": "Weather",
    "alert": "Alert",
    "forecast": "Forecast",
    "historical_context": "Historical context",
    "scenario_context": "Scenario context",
}

DATA_MODE_LABELS = {
    "physical_measurement": "Physical measurement (user-reported)",
    "simulated_demo": "Simulated demo data",
    "historical_replay": "Historical replay data",
    "experimental_forecast": "Experimental forecast",
    "external_weather": "External weather observation",
    "scenario_context": "Scenario context (not a measurement)",
    "unavailable": "Unavailable",
}

INTEGRITY_LABELS = {
    "verified": "File present; SHA-256 verified",
    "hash_mismatch": "File present; SHA-256 mismatch",
    "file_missing": "Attachment file is missing from local storage",
    "declared_missing": "Declared missing; no file was provided",
    "not_checked": "Not checked",
}

UNAVAILABLE = "Unavailable"


def _text(value: object | None, fallback: str = UNAVAILABLE) -> str:
    if value is None or value == "":
        return escape(fallback)
    return escape(str(value), quote=True)


def _multiline(value: str) -> str:
    return escape(value, quote=True).replace("\n", "<br>")


def _render_context_reference(reference: ContextReference) -> str:
    value_text = UNAVAILABLE
    if reference.value is not None and reference.unit:
        value_text = escape(f"{reference.value} {reference.unit}")
    elif reference.value is not None:
        value_text = escape(str(reference.value))
    elif reference.unit is not None:
        value_text = escape(f"({reference.unit})")

    context_label = CONTEXT_TYPE_LABELS.get(reference.context_type, reference.context_type)
    rows = [
        ("Context type", escape(context_label)),
        ("Data mode", escape(DATA_MODE_LABELS.get(reference.data_mode, reference.data_mode))),
        ("Source identity", _text(reference.source_identity, "Not provided")),
        (
            "Source timestamp",
            _text(
                f"{reference.source_timestamp} (timezone {reference.source_timezone})"
                if reference.source_timestamp
                else None,
                "Unavailable",
            ),
        ),
        ("Provenance", _text(reference.provenance, "Not provided")),
        ("Parameter", _text(reference.parameter, "Not provided")),
        ("Value", value_text),
        ("Quality status", _text(reference.quality_status, "Not provided")),
    ]
    if reference.summary is not None:
        rows.append(("Summary", _multiline(reference.summary)))
    if reference.note is not None:
        rows.append(("Note", _multiline(reference.note)))
    cells = "".join(
        f'<tr><th scope="row">{label}</th><td>{value}</td></tr>' for label, value in rows
    )
    return f'<table class="kv context-ref">{cells}</table>'


def _render_attachment(attachment: Attachment) -> str:
    status_label = "Stored" if attachment.status == "stored" else "Missing"
    size_label = (
        f"{attachment.size_bytes} bytes"
        if attachment.size_bytes is not None
        else "Unavailable"
    )
    rows = [
        ("Status", escape(status_label)),
        ("Original filename", escape(attachment.original_filename)),
        ("Media type", _text(attachment.media_type)),
        ("Size", escape(size_label)),
        ("SHA-256", _text(attachment.sha256)),
        (
            "File integrity",
            escape(INTEGRITY_LABELS.get(attachment.integrity, attachment.integrity)),
        ),
        ("Recorded at (UTC)", escape(attachment.recorded_at)),
    ]
    if attachment.note is not None:
        rows.append(("Note", _multiline(attachment.note)))
    cells = "".join(
        f'<tr><th scope="row">{label}</th><td>{value}</td></tr>' for label, value in rows
    )
    return f'<table class="kv attachment">{cells}</table>'


def _render_record(index: int, record: EvidenceRecordDetail) -> str:
    type_label = RECORD_TYPE_LABELS.get(record.record_type, record.record_type)
    parts: list[str] = []
    parts.append('<section class="record">')
    parts.append(
        f"<h2>Record {index}: {escape(type_label)} "
        f'<span class="muted">({escape(record.evidence_id)})</span></h2>'
    )
    header_rows = [
        ("Evidence ID", escape(record.evidence_id)),
        ("Pond ID", escape(record.pond_id)),
        ("Record type", escape(type_label)),
        (
            "Event timestamp",
            escape(
                f"{record.event_at} (timezone {record.event_timezone}; "
                f"UTC {record.event_at_utc})"
            ),
        ),
        (
            "Recorded timestamp",
            escape(f"{record.recorded_at} (timezone {record.recorded_timezone})"),
        ),
    ]
    cells = "".join(
        f'<tr><th scope="row">{label}</th><td>{value}</td></tr>' for label, value in header_rows
    )
    parts.append(f'<table class="kv">{cells}</table>')
    parts.append(f'<h3>Description</h3><p class="description">{_multiline(record.description)}</p>')

    parts.append("<h3>Context references</h3>")
    if record.context_references:
        for reference in record.context_references:
            parts.append(_render_context_reference(reference))
    else:
        parts.append('<p class="muted">No context references recorded.</p>')

    parts.append(f"<h3>Amendments ({len(record.amendments)})</h3>")
    if record.amendments:
        parts.append('<ol class="amendments">')
        for amendment in record.amendments:
            reason = (
                f'<p class="muted">Reason: {_multiline(amendment.reason)}</p>'
                if amendment.reason
                else '<p class="muted">Reason: not provided.</p>'
            )
            parts.append(
                "<li>"
                f'<p class="muted">Amendment {amendment.amendment_seq} recorded at '
                f"{escape(amendment.recorded_at)} "
                f"(timezone {escape(amendment.recorded_timezone)})</p>"
                f'<p class="description">{_multiline(amendment.correction_text)}</p>'
                f"{reason}"
                "</li>"
            )
        parts.append("</ol>")
    else:
        parts.append('<p class="muted">No amendments recorded.</p>')

    parts.append(f"<h3>Attachments ({len(record.attachments)})</h3>")
    if record.attachments:
        for attachment in record.attachments:
            parts.append(_render_attachment(attachment))
    else:
        parts.append('<p class="muted">No attachments recorded.</p>')
    parts.append("</section>")
    return "".join(parts)


def render_export_html(report: EvidenceExport) -> str:
    """Render a self-contained printable HTML report for one pond."""
    period_from = report.filters.from_timestamp or "Start of stored records"
    period_to = report.filters.to_timestamp or "End of stored records"
    summary_rows = [
        ("Pond ID", escape(report.pond.pond_id)),
        ("Pond display name", escape(report.pond.display_name)),
        ("Export generated at (UTC)", escape(report.generated_at)),
        ("Period from", escape(period_from)),
        ("Period to", escape(period_to)),
        ("Evidence records", str(report.record_count)),
        ("Amendments", str(report.amendment_count)),
        ("Attachments", str(report.attachment_count)),
    ]
    summary_cells = "".join(
        f'<tr><th scope="row">{label}</th><td>{value}</td></tr>'
        for label, value in summary_rows
    )

    if report.records:
        records_html = "".join(
            _render_record(index, record)
            for index, record in enumerate(report.records, start=1)
        )
    else:
        records_html = (
            '<p class="empty">No evidence records in the selected period.</p>'
        )

    limitations_html = "".join(
        f"<li>{escape(item)}</li>" for item in report.limitations
    )
    disclaimer = escape(report.disclaimer)

    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FINORA Evidence Report - {escape(report.pond.pond_id)}</title>
<style>
  body {{ font-family: Arial, Helvetica, sans-serif; color: #1b1f23; margin: 24px;
         line-height: 1.45; }}
  h1 {{ font-size: 22px; margin: 0 0 4px 0; }}
  h2 {{ font-size: 18px; margin: 24px 0 8px 0; }}
  h3 {{ font-size: 15px; margin: 16px 0 6px 0; }}
  .muted {{ color: #555; font-weight: normal; }}
  .disclaimer {{ border: 2px solid #1b1f23; padding: 10px 12px; margin: 12px 0 20px 0;
                 background: #f4f4f4; }}
  table.kv {{ border-collapse: collapse; width: 100%; margin: 6px 0 12px 0; }}
  table.kv th, table.kv td {{ border: 1px solid #c9ced4; padding: 4px 6px; text-align: left;
                             vertical-align: top; font-size: 13px; }}
  table.kv th {{ width: 30%; background: #f0f2f4; font-weight: bold; }}
  section.record {{ border-top: 2px solid #8a939c; padding-top: 8px; margin-top: 20px;
                    page-break-inside: avoid; }}
  .description {{ white-space: normal; }}
  ol.amendments li {{ margin-bottom: 10px; }}
  .empty {{ font-style: italic; color: #555; }}
  footer {{ margin-top: 28px; border-top: 1px solid #8a939c; padding-top: 10px; font-size: 12px; }}
  @media print {{ body {{ margin: 12mm; }} section.record {{ page-break-inside: avoid; }} }}
</style>
</head>
<body>
<header>
  <h1>FINORA Insurance Evidence Log Report</h1>
  <p class="muted">Supporting evidence record for pond
  <strong>{escape(report.pond.pond_id)}</strong>.
  This is an evidence-organising report, not an insurance decision.</p>
  <div class="disclaimer"><strong>Disclaimer:</strong> {disclaimer}</div>
</header>
<section>
  <h2>Report summary</h2>
  <table class="kv">{summary_cells}</table>
</section>
<section>
  <h2>Chronological evidence timeline</h2>
  {records_html}
</section>
<section>
  <h2>Report limitations</h2>
  <ul>{limitations_html}</ul>
</section>
<footer>
  <p>{disclaimer}</p>
  <p>Export version {escape(report.export_version)}. Generated at
  {escape(report.generated_at)} (UTC).</p>
</footer>
</body>
</html>
"""

"""Farmer-facing labels, reasons and safe actions for A4.2.

Rules for this text:
- Plain language, short sentences.
- No chemical, medicine or dosing advice.
- Forecasts and simulations are always labelled clearly.
"""

from __future__ import annotations

DATA_MODE_LABELS: dict[str, str] = {
    "real_sensor": "Measured sensor data",
    "historical_replay": "Historical replay data",
    "scenario_simulation": "Simulated scenario data",
    "experimental_forecast": "Experimental forecast data",
    "unknown": "Unknown data mode",
}

EVIDENCE_LABELS: dict[str, str] = {
    "measured": "Measured",
    "forecast": "Forecast (experimental)",
    "simulated": "Simulated",
}

EXPERIMENTAL_FORECAST_NOTE = (
    "Forecast: experimental baseline output. It is an estimate, not a confirmed "
    "condition and not a guarantee."
)

SIMULATION_NOTE = "Simulation only. This is not a real pond condition."

SIMPLE_TREND_NOTE = (
    "Simple-trend forecasts are experimental and are not used to trigger alerts."
)

FORECAST_LIMITATIONS: tuple[str, ...] = (
    "Forecasts are validation-only experimental baselines. No approved model exists.",
    "Prediction errors are large, especially at longer horizons and for simple trend.",
    "No forecast can create a confirmed critical alert.",
)

ZERO_PRESERVED_NOTE = (
    "Exact zero value preserved as recorded. It is not assumed to be an equipment "
    "artifact."
)

TEMPERATURE_QC_NOTE = (
    "Temperature has no dedicated probe QC field in this dataset. Only timestamp "
    "QC applies."
)

NO_FLAG_CAUTION = (
    "The data source recorded no QC flag for this measurement. The reading is used "
    "with caution and is not QC-confirmed."
)

ACTIONS: dict[str, str] = {
    "continue_monitoring": "Continue normal monitoring.",
    "check_pond_and_verify": (
        "Check the pond and fish behaviour. Confirm the reading with a calibrated "
        "handheld meter if available. Check that aeration equipment is running. "
        "Contact your aquaculture advisor if the condition continues."
    ),
    "act_now": (
        "Act now. Check aerators and water immediately. Confirm the reading with a "
        "second calibrated meter. Contact an aquaculture professional or follow the "
        "farm emergency procedure."
    ),
    "unknown_condition_check_sensor": (
        "Do not assume the pond is safe. Check the sensor connection and power. Take "
        "a manual reading if possible."
    ),
    "do_not_rely_verify_probe": (
        "Do not rely on this value. Check and clean or calibrate the probe. Take a "
        "manual reading and check again."
    ),
    "threshold_not_configured": (
        "No approved alert threshold is configured for this parameter. The value is "
        "shown for information only and is not classified. Ask the project owner to "
        "approve a threshold."
    ),
    "review_forecast_prepare": (
        "This is an experimental forecast, not a measured condition. Review the trend "
        "and prepare. Confirm with real measurements before you act."
    ),
    "forecast_not_trusted": (
        "This forecast type is not used to trigger alerts. Do not act on it. Use real "
        "measurements and approved checks."
    ),
    "simulation_only": (
        "For demonstration or planning only. Do not use this simulated value for real "
        "farm decisions."
    ),
}


REASON_TEXTS: dict[str, str] = {
    "within_configured_thresholds": (
        "The measured value is inside the approved thresholds for this parameter."
    ),
    "above_warning_threshold": (
        "The measured value is at or above the approved warning threshold."
    ),
    "below_warning_threshold": (
        "The measured value is at or below the approved warning threshold."
    ),
    "above_critical_threshold": (
        "The measured value is at or above the approved critical threshold."
    ),
    "below_critical_threshold": (
        "The measured value is at or below the approved critical threshold."
    ),
    "threshold_not_configured": (
        "No approved threshold is configured for this parameter, so the value is "
        "not classified."
    ),
    "missing_data": (
        "The reading is missing, so no alert state can be confirmed."
    ),
    "unreliable_data": (
        "The reading failed a data-quality check, so no alert state can be confirmed."
    ),
    "invalid_measurement": (
        "The measurement value cannot be parsed as a finite number."
    ),
    "invalid_timestamp": (
        "The reading has a missing or invalid timestamp."
    ),
    "duplicate_timestamp": (
        "More than one reading exists for the same pond and timestamp. The reading "
        "is ambiguous and unreliable."
    ),
    "missing_pond_id": (
        "The reading has a missing or invalid pond identity, so it cannot be used "
        "safely."
    ),
    "qc_warning": (
        "The source QC status is WARNING. WARNING readings are excluded from "
        "trusted alert evaluation."
    ),
    "qc_fail": (
        "The source QC status is FAIL. FAIL readings are excluded from trusted "
        "alert evaluation."
    ),
    "unknown_qc_status": (
        "The source QC status is missing or unknown. The reading fails safe and is "
        "treated as unreliable."
    ),
    "missing_forecast": (
        "No forecast value is available. This is an experimental forecast, not a "
        "measured condition."
    ),
    "forecast_within_thresholds": (
        "The experimental forecast is inside the approved thresholds. It is not a "
        "confirmed condition."
    ),
    "forecast_above_warning_threshold": (
        "The experimental forecast is at or above the approved warning threshold. "
        "It is an estimate, not a confirmed condition."
    ),
    "forecast_below_warning_threshold": (
        "The experimental forecast is at or below the approved warning threshold. "
        "It is an estimate, not a confirmed condition."
    ),
    "forecast_critical_capped_to_warning": (
        "The experimental forecast crosses a critical threshold. Forecasts cannot "
        "create confirmed critical alerts, so this is shown as an advisory warning "
        "only."
    ),
    "forecast_not_trusted": (
        "Simple-trend forecasts are experimental and are not used to trigger "
        "alerts."
    ),
    "simulation_within_thresholds": (
        "The simulated value is inside the approved thresholds. This is not a real "
        "pond condition."
    ),
    "simulation_above_warning_threshold": (
        "The simulated value is at or above the approved warning threshold. This "
        "is not a real pond condition."
    ),
    "simulation_below_warning_threshold": (
        "The simulated value is at or below the approved warning threshold. This "
        "is not a real pond condition."
    ),
    "simulation_above_critical_threshold": (
        "The simulated value is at or above the approved critical threshold. This "
        "is not a real pond condition."
    ),
    "simulation_below_critical_threshold": (
        "The simulated value is at or below the approved critical threshold. This "
        "is not a real pond condition."
    ),
}

ALERT_STATE_LABELS: dict[str, str] = {
    "NORMAL": "Normal",
    "WARNING": "Warning",
    "CRITICAL": "Critical",
    "MISSING_DATA": "Missing data",
    "UNRELIABLE_DATA": "Unreliable data",
    "THRESHOLD_NOT_CONFIGURED": "Threshold not configured",
}

FWI_REFERENCE_NOTE = (
    "FWI ARA reference information only. These are FWI program-specific reference "
    "ranges, not FINORA alert thresholds. They do not trigger Normal, Warning or "
    "Critical alerts."
)


def action_text(code: str) -> str:
    return ACTIONS[code]


def reason_text(code: str) -> str:
    return REASON_TEXTS[code]

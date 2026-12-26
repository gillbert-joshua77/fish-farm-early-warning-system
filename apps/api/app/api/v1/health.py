from fastapi import APIRouter

from app.config import demo_mode_enabled, get_settings
from app.evidence.config import resolve_evidence_dir
from app.evidence.errors import EvidenceConfigError
from app.live.config import get_live_runtime_config
from app.live.db import get_live_db_status
from app.live.status import get_stream_status
from app.schemas.health import HealthComponent, HealthResponse

router = APIRouter(tags=["health"])


def _live_stream_component() -> tuple[HealthComponent, bool]:
    """Return the live-stream component and whether it was requested."""
    cfg = get_live_runtime_config()
    if not cfg.database_url:
        return (
            HealthComponent(
                name="live_stream",
                status="unavailable",
                detail="live_database_not_configured",
            ),
            False,
        )
    if not get_live_db_status().configured:
        return (
            HealthComponent(
                name="live_stream",
                status="unavailable",
                detail="live_database_config_invalid",
            ),
            cfg.enabled,
        )
    if not cfg.enabled:
        return (
            HealthComponent(
                name="live_stream",
                status="unavailable",
                detail="stream_disabled",
            ),
            False,
        )
    snapshot = get_stream_status().snapshot()
    if snapshot.state == "running":
        return (
            HealthComponent(
                name="live_stream",
                status="ready",
                detail="simulated_stream_running",
            ),
            True,
        )
    if snapshot.state == "error":
        return (
            HealthComponent(
                name="live_stream",
                status="degraded",
                detail="stream_error",
            ),
            True,
        )
    if snapshot.state == "starting":
        return (
            HealthComponent(
                name="live_stream",
                status="degraded",
                detail="stream_starting",
            ),
            True,
        )
    return (
        HealthComponent(
            name="live_stream",
            status="degraded",
            detail="stream_not_running",
        ),
        True,
    )


def _evidence_store_component() -> HealthComponent:
    try:
        resolve_evidence_dir()
    except EvidenceConfigError:
        return HealthComponent(
            name="evidence_store",
            status="unavailable",
            detail="evidence_store_config_invalid",
        )
    return HealthComponent(
        name="evidence_store",
        status="ready",
        detail="evidence_store_configured",
    )


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Check that the local API is running.",
)
def health() -> HealthResponse:
    settings = get_settings()
    demo = demo_mode_enabled()
    database_component = (
        HealthComponent(
            name="database",
            status="unavailable",
            detail="primary_database_not_used_in_demo_mode",
        )
        if demo
        else HealthComponent(
            name="database",
            status="ready",
            detail="connection_check_passed",
        )
    )
    live_component, live_requested = _live_stream_component()
    evidence_component = _evidence_store_component()

    degraded = (
        (not demo and database_component.status != "ready")
        or (live_requested and live_component.status != "ready")
        or evidence_component.status != "ready"
    )
    return HealthResponse(
        status="degraded" if degraded else "ok",
        service=settings.app_name,
        version=settings.app_version,
        mode="demo" if demo else "normal",
        components=[database_component, live_component, evidence_component],
    )

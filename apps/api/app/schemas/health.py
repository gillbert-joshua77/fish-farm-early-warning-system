from typing import Literal

from pydantic import BaseModel, Field

ComponentStatus = Literal["ready", "degraded", "unavailable"]


class HealthComponent(BaseModel):
    name: str = Field(description="Component identifier.")
    status: ComponentStatus = Field(description="Readiness of this component.")
    detail: str | None = Field(
        default=None, description="Safe machine-readable detail. No paths or secrets."
    )


class HealthResponse(BaseModel):
    # "ok" is kept for the existing desktop health client. "degraded" means a
    # requested component is not ready. Components carry the detail.
    status: Literal["ok", "degraded"] = Field(description="Overall API health.")
    service: str = Field(description="Service identifier.")
    version: str = Field(description="Application version.")
    mode: Literal["normal", "demo"] = Field(
        default="normal", description="Active runtime profile."
    )
    components: list[HealthComponent] = Field(
        default_factory=list, description="Per-component readiness."
    )

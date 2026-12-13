from typing import Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: Literal["ok"] = Field(description="Overall API health.")
    service: str = Field(description="Service identifier.")
    version: str = Field(description="Application version.")

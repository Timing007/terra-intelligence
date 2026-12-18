"""OpenAPI-first Pydantic v2 schemas for Terra Intelligence API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: dict[str, Any]


class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: str = ""
    crs: str = "EPSG:4326"
    vertical_datum: str = "WGS84 Ellipsoidal"


class DemoSeedRequest(BaseModel):
    project_name: str = "Synthetic Benchmark Site Alpha"
    seed: int = 42


class GeoSearchRequest(BaseModel):
    query: str


class HSIRunRequest(BaseModel):
    rx_mode: Literal["global", "local"] = "global"
    n_components: int = Field(default=5, ge=2, le=10)
    stages: list[dict[str, Any]] | None = None


class HSICompositeRequest(BaseModel):
    red_band: int
    green_band: int
    blue_band: int
    stretch_pct: float = Field(default=2.0, ge=0.0, le=15.0)


class GPRProcessRequest(BaseModel):
    dielectric: float = Field(default=9.0, ge=1.0, le=80.0)
    stages: list[dict[str, Any]] | None = None


class GPRHyperbolaRequest(BaseModel):
    x_positions_m: list[float]
    apex_x_m: float
    apex_twt_ns: float
    dielectric: float = Field(default=9.0, ge=1.0, le=80.0)


class FusionPairCheckRequest(BaseModel):
    hsi_dataset_id: str
    gpr_dataset_id: str


class FusionRunRequest(BaseModel):
    project_id: str
    mode: Literal["hsi_only", "gpr_only", "joint_fusion"]
    model_id: str
    hsi_dataset_id: str | None = None
    gpr_dataset_id: str | None = None
    threshold: float = Field(default=0.56, ge=0.1, le=0.95)
    rx_mode: Literal["global", "local"] = "global"
    dielectric: float | None = Field(default=None, ge=1.0, le=80.0)
    idempotency_key: str | None = None


class AnomalyUpdateRequest(BaseModel):
    validation_status: Literal["unreviewed", "confirmed", "false_positive", "needs_field_check"] | None = None
    analyst_notes: str | None = None
    assigned_analyst: str | None = None


class AnomalyBulkStatusRequest(BaseModel):
    anomaly_ids: list[str]
    validation_status: Literal["unreviewed", "confirmed", "false_positive", "needs_field_check"]


class ReportCreateRequest(BaseModel):
    project_id: str
    title: str = Field(min_length=3, max_length=200)
    anomaly_ids: list[str] = Field(default_factory=list)
    summary_notes: str = ""

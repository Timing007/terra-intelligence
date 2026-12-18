"""SQLAlchemy 2.0 ORM models for Terra Intelligence."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class UserRecord(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(32), default="Analyst")
    clearance: Mapped[str] = mapped_column(String(32), default="RESTRICTED")
    password_hash: Mapped[str] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class ProjectRecord(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text, default="")
    crs: Mapped[str] = mapped_column(String(64), default="EPSG:4326")
    vertical_datum: Mapped[str] = mapped_column(String(64), default="WGS84 Ellipsoidal")
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    demo_seed: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bbox_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_by: Mapped[str] = mapped_column(String(255), default="system")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class DatasetRecord(Base):
    __tablename__ = "datasets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    modality: Mapped[str] = mapped_column(String(32))  # "hsi" | "gpr" | "dem"
    origin: Mapped[str] = mapped_column(String(32), default="measured")  # measured|derived|inferred|synthetic
    handling_marking: Mapped[str] = mapped_column(String(32), default="UNCLASSIFIED")
    crs: Mapped[str] = mapped_column(String(64), default="EPSG:4326")
    version: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(32), default="ready")  # ready | quarantined | archived
    storage_key: Mapped[str] = mapped_column(String(512))
    checksum_sha256: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    bbox_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    qa_report_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    provenance_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_by: Mapped[str] = mapped_column(String(255), default="system")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class ModelRegistryRecord(Base):
    __tablename__ = "model_registry"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    version: Mapped[str] = mapped_column(String(64))
    modality_scope: Mapped[str] = mapped_column(String(32))  # hsi_only | gpr_only | joint_fusion
    strategy: Mapped[str] = mapped_column(String(128))
    description: Mapped[str] = mapped_column(Text)
    training_dataset_name: Mapped[str] = mapped_column(String(255))
    evaluation_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class JobRecord(Base):
    __tablename__ = "jobs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id"), index=True)
    job_type: Mapped[str] = mapped_column(String(64))  # demo_seed | ingest | hsi_pipeline | gpr_pipeline | fusion | report
    status: Mapped[str] = mapped_column(String(32), default="queued")  # queued | running | succeeded | failed | cancelled
    progress: Mapped[int] = mapped_column(Integer, default=0)
    stage_name: Mapped[str] = mapped_column(String(128), default="Queued")
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    params_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    result_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    logs_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    created_by: Mapped[str] = mapped_column(String(255), default="system")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class AnalysisRunRecord(Base):
    __tablename__ = "analysis_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id"), index=True)
    job_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    mode: Mapped[str] = mapped_column(String(32))  # hsi_only | gpr_only | joint_fusion
    model_id: Mapped[str] = mapped_column(String(64))
    hsi_dataset_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    gpr_dataset_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    origin: Mapped[str] = mapped_column(String(32), default="inferred")
    storage_key: Mapped[str] = mapped_column(String(512))
    provenance_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    evaluation_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    summary_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_by: Mapped[str] = mapped_column(String(255), default="system")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class AnomalyRecord(Base):
    __tablename__ = "anomalies"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id"), index=True)
    analysis_run_id: Mapped[str] = mapped_column(String(36), ForeignKey("analysis_runs.id"), index=True)
    anomaly_code: Mapped[str] = mapped_column(String(32), index=True)
    origin: Mapped[str] = mapped_column(String(32), default="inferred")
    centroid_lon: Mapped[float] = mapped_column(Float)
    centroid_lat: Mapped[float] = mapped_column(Float)
    local_x_m: Mapped[float] = mapped_column(Float, default=0.0)
    local_y_m: Mapped[float] = mapped_column(Float, default=0.0)
    area_m2: Mapped[float] = mapped_column(Float)
    depth_min_m: Mapped[float] = mapped_column(Float)
    depth_max_m: Mapped[float] = mapped_column(Float)
    fusion_confidence: Mapped[float] = mapped_column(Float)
    uncertainty: Mapped[float] = mapped_column(Float)
    modality_agreement: Mapped[float] = mapped_column(Float)
    hsi_contribution: Mapped[float] = mapped_column(Float)
    gpr_contribution: Mapped[float] = mapped_column(Float)
    classification_hypothesis: Mapped[str] = mapped_column(String(255))
    validation_status: Mapped[str] = mapped_column(String(32), default="unreviewed")  # unreviewed|confirmed|false_positive|needs_field_check
    analyst_notes: Mapped[str] = mapped_column(Text, default="")
    polygon_geojson: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    explainability_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    provenance_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    assigned_analyst: Mapped[str] = mapped_column(String(255), default="Unassigned")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class ReportRecord(Base):
    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id"), index=True)
    title: Mapped[str] = mapped_column(String(255))
    version: Mapped[int] = mapped_column(Integer, default=1)
    contains_synthetic: Mapped[bool] = mapped_column(Boolean, default=False)
    watermark_text: Mapped[str | None] = mapped_column(String(255), nullable=True)
    snapshot_hash: Mapped[str] = mapped_column(String(64))
    pdf_storage_key: Mapped[str] = mapped_column(String(512))
    geojson_storage_key: Mapped[str] = mapped_column(String(512))
    anomaly_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    summary_notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[str] = mapped_column(String(255), default="system")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class AuditLogRecord(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    actor_email: Mapped[str] = mapped_column(String(255))
    actor_role: Mapped[str] = mapped_column(String(32))
    action: Mapped[str] = mapped_column(String(64))
    resource_type: Mapped[str] = mapped_column(String(64))
    resource_id: Mapped[str] = mapped_column(String(64))
    handling_marking: Mapped[str] = mapped_column(String(32), default="UNCLASSIFIED")
    details_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

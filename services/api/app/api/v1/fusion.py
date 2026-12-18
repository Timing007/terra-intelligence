"""Fusion Engine, Model Registry, Dataset Pairing, and 3D Subsurface payload endpoints."""

from __future__ import annotations

import uuid
from typing import Any

import numpy as np
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.errors import TerraDomainError
from app.core.security import Principal, UserRole, get_current_principal, require_roles
from app.db.models import (
    AnalysisRunRecord,
    AnomalyRecord,
    DatasetRecord,
    JobRecord,
    ModelRegistryRecord,
)
from app.db import session as db_session
from app.db.session import get_db
from app.jobs.runner import job_broker
from app.schemas.api import FusionPairCheckRequest, FusionRunRequest
from app.services.audit import write_audit_log
from app.services.pipeline_service import execute_fusion_pipeline
from app.services.storage import storage
from terra_core.geo.crs import BoundingBox, compute_overlap_ratio

router = APIRouter(prefix="/fusion", tags=["fusion"])


@router.get("/models")
def list_models(
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> list[dict[str, Any]]:
    models = db.query(ModelRegistryRecord).filter(ModelRegistryRecord.is_active == True).all()  # noqa: E712
    return [
        {
            "id": m.id,
            "name": m.name,
            "version": m.version,
            "modality_scope": m.modality_scope,
            "strategy": m.strategy,
            "description": m.description,
            "training_dataset_name": m.training_dataset_name,
            "evaluation": m.evaluation_json,  # Honest: None unless evaluated on labelled set
        }
        for m in models
    ]


@router.post("/pair-check")
def check_dataset_pairing(
    body: FusionPairCheckRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    hsi = db.query(DatasetRecord).filter(DatasetRecord.id == body.hsi_dataset_id).first()
    gpr = db.query(DatasetRecord).filter(DatasetRecord.id == body.gpr_dataset_id).first()
    if not hsi or not gpr:
        raise TerraDomainError(
            code="DATASET_NOT_FOUND",
            title="Pairing Dataset Missing",
            detail="Both HSI and GPR dataset IDs must exist.",
            status_code=404,
        )
    b1 = BoundingBox(**hsi.bbox_json)
    b2 = BoundingBox(**gpr.bbox_json)
    overlap = compute_overlap_ratio(b1, b2)
    crs_match = hsi.crs == gpr.crs
    compatible = overlap["iou"] > 0.05
    return {
        "compatible": compatible,
        "crs_match": crs_match,
        "hsi_crs": hsi.crs,
        "gpr_crs": gpr.crs,
        "overlap": overlap,
        "warning": None if crs_match else "Native CRS differ; datasets will be co-registered in EPSG:4326.",
    }


@router.post("/run")
def start_fusion_run(
    body: FusionRunRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_roles(UserRole.ANALYST, UserRole.SCIENTIST)),
) -> dict[str, Any]:
    if body.idempotency_key:
        existing = (
            db.query(JobRecord)
            .filter(JobRecord.idempotency_key == body.idempotency_key)
            .first()
        )
        if existing:
            return {"job_id": existing.id, "deduplicated": True}

    if body.mode in ("hsi_only", "joint_fusion") and not body.hsi_dataset_id:
        raise TerraDomainError(
            code="FUSION_HSI_REQUIRED",
            title="HSI Dataset Required",
            detail=f"Mode '{body.mode}' requires an HSI dataset.",
            status_code=400,
        )
    if body.mode in ("gpr_only", "joint_fusion") and not body.gpr_dataset_id:
        raise TerraDomainError(
            code="FUSION_GPR_REQUIRED",
            title="GPR Dataset Required",
            detail=f"Mode '{body.mode}' requires a GPR dataset.",
            status_code=400,
        )

    job_id = str(uuid.uuid4())
    job = JobRecord(
        id=job_id,
        project_id=body.project_id,
        job_type="fusion",
        status="queued",
        progress=0,
        stage_name="Queued Fusion Inference",
        idempotency_key=body.idempotency_key,
        params_json=body.model_dump(),
        created_by=principal.email,
    )
    db.add(job)
    db.commit()

    def _run_job(jid: str) -> None:
        inner_db = db_session.SessionLocal()
        try:
            job_broker.update_job(
                jid,
                progress=25,
                stage_name="Loading sensor cubes & validating CRS",
                log_line=f"Starting fusion mode={body.mode}, model={body.model_id}",
            )
            run_id = execute_fusion_pipeline(
                db=inner_db,
                project_id=body.project_id,
                mode=body.mode,
                model_id=body.model_id,
                hsi_dataset_id=body.hsi_dataset_id,
                gpr_dataset_id=body.gpr_dataset_id,
                threshold=body.threshold,
                rx_mode=body.rx_mode,
                dielectric=body.dielectric,
                actor=principal.email,
                job_id=jid,
            )
            job_broker.update_job(
                jid,
                status="succeeded",
                progress=100,
                stage_name="Fusion inference complete",
                log_line=f"Analysis run {run_id} persisted",
                result={"analysis_run_id": run_id},
            )
        finally:
            inner_db.close()

    write_audit_log(db, principal, "run_fusion", "project", body.project_id, details=body.model_dump())
    job_broker.submit(job_id, _run_job)
    return {"job_id": job_id, "deduplicated": False}


@router.get("/runs")
def list_fusion_runs(
    project_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> list[dict[str, Any]]:
    runs = (
        db.query(AnalysisRunRecord)
        .filter(AnalysisRunRecord.project_id == project_id)
        .order_by(AnalysisRunRecord.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "project_id": r.project_id,
            "mode": r.mode,
            "model_id": r.model_id,
            "hsi_dataset_id": r.hsi_dataset_id,
            "gpr_dataset_id": r.gpr_dataset_id,
            "origin": r.origin,
            "summary": r.summary_json,
            "evaluation": r.evaluation_json,
            "provenance": r.provenance_json,
            "created_by": r.created_by,
            "created_at": r.created_at.isoformat(),
        }
        for r in runs
    ]


@router.get("/runs/{run_id}")
def get_fusion_run_detail(
    run_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    r = db.query(AnalysisRunRecord).filter(AnalysisRunRecord.id == run_id).first()
    if not r:
        raise TerraDomainError(
            code="ANALYSIS_RUN_NOT_FOUND",
            title="Analysis Run Not Found",
            detail=f"No analysis run exists with id '{run_id}'.",
            status_code=404,
        )
    arrs = storage.load_npz(r.storage_key)
    anomalies = db.query(AnomalyRecord).filter(AnomalyRecord.analysis_run_id == run_id).all()
    return {
        "id": r.id,
        "project_id": r.project_id,
        "mode": r.mode,
        "model_id": r.model_id,
        "origin": r.origin,
        "summary": r.summary_json,
        "evaluation": r.evaluation_json,
        "provenance": r.provenance_json,
        "maps": {
            "probability": np.round(arrs["probability_map"], 4).tolist(),
            "uncertainty": np.round(arrs["uncertainty_map"], 4).tolist(),
            "agreement": np.round(arrs["agreement_map"], 4).tolist(),
            "hsi_contribution": np.round(arrs["hsi_contribution_map"], 4).tolist(),
            "gpr_contribution": np.round(arrs["gpr_contribution_map"], 4).tolist(),
            "hsi_probability": np.round(arrs["hsi_probability_map"], 4).tolist(),
            "gpr_probability": np.round(arrs["gpr_probability_map"], 4).tolist(),
            "gpr_depth_m": np.round(arrs["gpr_depth_map"], 3).tolist(),
        },
        "anomalies": [
            {
                "id": a.id,
                "anomaly_code": a.anomaly_code,
                "origin": a.origin,
                "local_x_m": a.local_x_m,
                "local_y_m": a.local_y_m,
                "centroid_lon": a.centroid_lon,
                "centroid_lat": a.centroid_lat,
                "area_m2": a.area_m2,
                "depth_min_m": a.depth_min_m,
                "depth_max_m": a.depth_max_m,
                "fusion_confidence": a.fusion_confidence,
                "uncertainty": a.uncertainty,
                "modality_agreement": a.modality_agreement,
                "hsi_contribution": a.hsi_contribution,
                "gpr_contribution": a.gpr_contribution,
                "classification_hypothesis": a.classification_hypothesis,
                "validation_status": a.validation_status,
                "explainability": a.explainability_json,
            }
            for a in anomalies
        ],
    }


@router.get("/runs/{run_id}/subsurface-3d")
def get_subsurface_3d_scene(
    run_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    """Return co-registered surface DEM, fusion probability drape, and 3D anomaly volumes."""
    r = db.query(AnalysisRunRecord).filter(AnalysisRunRecord.id == run_id).first()
    if not r:
        raise TerraDomainError(
            code="ANALYSIS_RUN_NOT_FOUND",
            title="Analysis Run Not Found",
            detail=f"Analysis run '{run_id}' not found.",
            status_code=404,
        )
    run_arrs = storage.load_npz(r.storage_key)
    prob = run_arrs["probability_map"]
    rows, cols = prob.shape

    dem = np.zeros((rows, cols), dtype=np.float32)
    if r.hsi_dataset_id:
        hsi_ds = db.query(DatasetRecord).filter(DatasetRecord.id == r.hsi_dataset_id).first()
        if hsi_ds:
            hsi_arrs = storage.load_npz(hsi_ds.storage_key)
            if "dem_m" in hsi_arrs:
                dem = hsi_arrs["dem_m"]

    anomalies = db.query(AnomalyRecord).filter(AnomalyRecord.analysis_run_id == run_id).all()
    return {
        "run_id": r.id,
        "origin": r.origin,
        "width_m": float(r.summary_json.get("cell_size_m", 1.0)) * cols,
        "height_m": float(r.summary_json.get("cell_size_m", 1.0)) * rows,
        "rows": rows,
        "cols": cols,
        "dem_m": np.round(dem, 3).tolist(),
        "probability_map": np.round(prob, 4).tolist(),
        "uncertainty_map": np.round(run_arrs["uncertainty_map"], 4).tolist(),
        "anomalies": [
            {
                "id": a.id,
                "anomaly_code": a.anomaly_code,
                "origin": a.origin,
                "local_x_m": a.local_x_m,
                "local_y_m": a.local_y_m,
                "area_m2": a.area_m2,
                "depth_min_m": a.depth_min_m,
                "depth_max_m": a.depth_max_m,
                "fusion_confidence": a.fusion_confidence,
                "uncertainty": a.uncertainty,
                "classification_hypothesis": a.classification_hypothesis,
                "validation_status": a.validation_status,
            }
            for a in anomalies
        ],
    }

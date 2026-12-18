"""Project management, Demo Mode seeding, Overview metrics, and Coordinate Search."""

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
    ProjectRecord,
)
from app.db.session import get_db
from app.jobs.runner import job_broker
from app.schemas.api import DemoSeedRequest, GeoSearchRequest, ProjectCreateRequest
from app.services.audit import write_audit_log
from app.services.pipeline_service import run_demo_seed_job
from terra_core.geo.crs import dd_to_dms, dd_to_utm, parse_coordinate_query

router = APIRouter(prefix="/projects", tags=["projects"])


def _project_to_dict(p: ProjectRecord) -> dict[str, Any]:
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "crs": p.crs,
        "vertical_datum": p.vertical_datum,
        "is_demo": p.is_demo,
        "demo_seed": p.demo_seed,
        "bbox": p.bbox_json,
        "created_by": p.created_by,
        "created_at": p.created_at.isoformat(),
    }


@router.get("")
def list_projects(
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> list[dict[str, Any]]:
    projects = db.query(ProjectRecord).order_by(ProjectRecord.created_at.desc()).all()
    return [_project_to_dict(p) for p in projects]


@router.post("")
def create_project(
    body: ProjectCreateRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_roles(UserRole.ANALYST, UserRole.SCIENTIST)),
) -> dict[str, Any]:
    p = ProjectRecord(
        name=body.name,
        description=body.description,
        crs=body.crs,
        vertical_datum=body.vertical_datum,
        is_demo=False,
        created_by=principal.email,
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    write_audit_log(db, principal, "create_project", "project", p.id)
    return _project_to_dict(p)


@router.post("/demo")
def launch_demo_project(
    body: DemoSeedRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    """Create a reproducible Demo Mode project and seed synthetic HSI + GPR + Fusion asynchronously."""
    p = ProjectRecord(
        name=body.project_name,
        description=(
            f"Seeded Demo Mode survey (seed={body.seed}) simulating a 48m x 48m site with "
            "a buried metallic utility conduit, air-filled subsurface void, and disturbed soil trench."
        ),
        is_demo=True,
        demo_seed=body.seed,
        created_by=principal.email,
    )
    db.add(p)
    db.commit()
    db.refresh(p)

    job_id = str(uuid.uuid4())
    job = JobRecord(
        id=job_id,
        project_id=p.id,
        job_type="demo_seed",
        status="queued",
        progress=0,
        stage_name="Queued Demo Seed",
        params_json={"seed": body.seed},
        created_by=principal.email,
    )
    db.add(job)
    db.commit()

    write_audit_log(db, principal, "seed_demo_project", "project", p.id, details={"seed": body.seed})
    job_broker.submit(job_id, lambda jid: run_demo_seed_job(jid, p.id, body.seed, principal.email))
    return {"project": _project_to_dict(p), "job_id": job_id}


@router.get("/{project_id}/overview")
def get_project_overview(
    project_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    p = db.query(ProjectRecord).filter(ProjectRecord.id == project_id).first()
    if not p:
        raise TerraDomainError(
            code="PROJECT_NOT_FOUND",
            title="Project Not Found",
            detail=f"No project exists with id '{project_id}'.",
            status_code=404,
        )

    datasets = db.query(DatasetRecord).filter(DatasetRecord.project_id == project_id).all()
    anomalies = db.query(AnomalyRecord).filter(AnomalyRecord.project_id == project_id).all()
    runs = (
        db.query(AnalysisRunRecord)
        .filter(AnalysisRunRecord.project_id == project_id)
        .order_by(AnalysisRunRecord.created_at.desc())
        .all()
    )
    jobs = (
        db.query(JobRecord)
        .filter(JobRecord.project_id == project_id)
        .order_by(JobRecord.created_at.desc())
        .limit(12)
        .all()
    )

    hsi_count = sum(1 for d in datasets if d.modality == "hsi" and d.status == "ready")
    gpr_count = sum(1 for d in datasets if d.modality == "gpr" and d.status == "ready")
    status_counts: dict[str, int] = {
        "unreviewed": 0,
        "confirmed": 0,
        "false_positive": 0,
        "needs_field_check": 0,
    }
    confidences: list[float] = []
    for a in anomalies:
        status_counts[a.validation_status] = status_counts.get(a.validation_status, 0) + 1
        confidences.append(float(a.fusion_confidence))

    # Real confidence histogram computed from registry records (10 bins 0.0-1.0)
    bins = np.linspace(0.0, 1.0, 11)
    hist_counts, _ = np.histogram(confidences, bins=bins) if confidences else (np.zeros(10, dtype=int), bins)
    confidence_histogram = [
        {"bin": f"{bins[i]:.1f}–{bins[i+1]:.1f}", "count": int(hist_counts[i])}
        for i in range(10)
    ]

    area_analysed_m2 = sum(
        float(d.metadata_json.get("width_m", 0) * d.metadata_json.get("height_m", 0))
        for d in datasets
        if d.modality == "hsi" and d.status == "ready"
    )

    health_items = [
        {
            "dataset_id": d.id,
            "name": d.name,
            "modality": d.modality,
            "origin": d.origin,
            "status": d.status,
            "qa": d.qa_report_json,
        }
        for d in datasets
    ]

    return {
        "project": _project_to_dict(p),
        "stats": {
            "total_datasets": len(datasets),
            "hsi_datasets": hsi_count,
            "gpr_datasets": gpr_count,
            "area_analysed_m2": round(area_analysed_m2, 1),
            "total_anomalies": len(anomalies),
            "anomalies_by_status": status_counts,
            "analysis_runs_count": len(runs),
        },
        "confidence_histogram": confidence_histogram,
        "dataset_health": health_items,
        "recent_runs": [
            {
                "id": r.id,
                "mode": r.mode,
                "model_id": r.model_id,
                "origin": r.origin,
                "summary": r.summary_json,
                "evaluation": r.evaluation_json,
                "created_at": r.created_at.isoformat(),
            }
            for r in runs[:8]
        ],
        "jobs": [
            {
                "id": j.id,
                "job_type": j.job_type,
                "status": j.status,
                "progress": j.progress,
                "stage_name": j.stage_name,
                "created_at": j.created_at.isoformat(),
            }
            for j in jobs
        ],
        "anomalies_geojson": {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "id": a.id,
                    "geometry": a.polygon_geojson,
                    "properties": {
                        "id": a.id,
                        "anomaly_code": a.anomaly_code,
                        "origin": a.origin,
                        "fusion_confidence": a.fusion_confidence,
                        "uncertainty": a.uncertainty,
                        "modality_agreement": a.modality_agreement,
                        "validation_status": a.validation_status,
                        "classification_hypothesis": a.classification_hypothesis,
                        "depth_min_m": a.depth_min_m,
                        "depth_max_m": a.depth_max_m,
                    },
                }
                for a in anomalies
            ],
        },
    }


@router.post("/geo-search")
def geo_search(body: GeoSearchRequest) -> dict[str, Any]:
    """Parse DD, DMS, or UTM coordinate queries and return normalized WGS84 + UTM + DMS."""
    try:
        pt = parse_coordinate_query(body.query)
    except ValueError as exc:
        raise TerraDomainError(
            code="GEO_QUERY_INVALID",
            title="Invalid Coordinate Query",
            detail=str(exc),
            status_code=400,
            how_to_fix="Try '51.1789, -1.8262' or '30N 582040 5670280'.",
        ) from exc

    return {
        "lon": round(pt.lon, 7),
        "lat": round(pt.lat, 7),
        "dms": f"{dd_to_dms(pt.lat, True)} {dd_to_dms(pt.lon, False)}",
        "utm": dd_to_utm(pt.lon, pt.lat),
    }

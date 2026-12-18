"""Anomaly Registry CRUD, validation status updates, bulk actions, and watermarked exports."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.errors import TerraDomainError
from app.core.security import Principal, UserRole, get_current_principal, require_roles
from app.db.models import AnomalyRecord
from app.db.session import get_db
from app.schemas.api import AnomalyBulkStatusRequest, AnomalyUpdateRequest
from app.services.audit import write_audit_log
from terra_core.io.export import export_anomalies_csv, export_anomalies_geojson
from terra_core.provenance import DataOrigin, ProvenanceRecord, SyntheticMetadata

router = APIRouter(prefix="/anomalies", tags=["anomalies"])


def _anomaly_to_dict(a: AnomalyRecord) -> dict[str, Any]:
    return {
        "id": a.id,
        "project_id": a.project_id,
        "analysis_run_id": a.analysis_run_id,
        "anomaly_code": a.anomaly_code,
        "origin": a.origin,
        "centroid_lon": a.centroid_lon,
        "centroid_lat": a.centroid_lat,
        "local_x_m": a.local_x_m,
        "local_y_m": a.local_y_m,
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
        "analyst_notes": a.analyst_notes,
        "polygon_geojson": a.polygon_geojson,
        "explainability": a.explainability_json,
        "provenance": a.provenance_json,
        "assigned_analyst": a.assigned_analyst,
        "created_at": a.created_at.isoformat(),
        "updated_at": a.updated_at.isoformat(),
    }


@router.get("")
def list_anomalies(
    project_id: str | None = None,
    validation_status: str | None = None,
    min_confidence: float = Query(default=0.0, ge=0.0, le=1.0),
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> list[dict[str, Any]]:
    q = db.query(AnomalyRecord).filter(AnomalyRecord.fusion_confidence >= min_confidence)
    if project_id:
        q = q.filter(AnomalyRecord.project_id == project_id)
    if validation_status:
        q = q.filter(AnomalyRecord.validation_status == validation_status)
    items = q.order_by(AnomalyRecord.fusion_confidence.desc()).all()
    return [_anomaly_to_dict(a) for a in items]


@router.patch("/{anomaly_id}")
def update_anomaly(
    anomaly_id: str,
    body: AnomalyUpdateRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(
        require_roles(UserRole.ANALYST, UserRole.SCIENTIST, UserRole.REVIEWER)
    ),
) -> dict[str, Any]:
    a = db.query(AnomalyRecord).filter(AnomalyRecord.id == anomaly_id).first()
    if not a:
        raise TerraDomainError(
            code="ANOMALY_NOT_FOUND",
            title="Anomaly Not Found",
            detail=f"Anomaly '{anomaly_id}' does not exist.",
            status_code=404,
        )
    if body.validation_status is not None:
        a.validation_status = body.validation_status
    if body.analyst_notes is not None and principal.role != UserRole.REVIEWER:
        a.analyst_notes = body.analyst_notes
    if body.assigned_analyst is not None and principal.role != UserRole.REVIEWER:
        a.assigned_analyst = body.assigned_analyst
    a.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(a)
    write_audit_log(
        db,
        principal,
        "update_anomaly_status",
        "anomaly",
        a.id,
        details={"validation_status": a.validation_status},
    )
    return _anomaly_to_dict(a)


@router.post("/bulk-status")
def bulk_update_status(
    body: AnomalyBulkStatusRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(
        require_roles(UserRole.ANALYST, UserRole.SCIENTIST, UserRole.REVIEWER)
    ),
) -> dict[str, Any]:
    items = db.query(AnomalyRecord).filter(AnomalyRecord.id.in_(body.anomaly_ids)).all()
    for a in items:
        a.validation_status = body.validation_status
        a.updated_at = datetime.now(timezone.utc)
    db.commit()
    write_audit_log(
        db,
        principal,
        "bulk_update_anomaly_status",
        "anomaly_batch",
        ",".join(body.anomaly_ids[:5]),
        details={"count": len(items), "status": body.validation_status},
    )
    return {"updated_count": len(items), "validation_status": body.validation_status}


@router.get("/export")
def export_anomalies(
    project_id: str,
    format: str = Query(default="geojson", pattern="^(geojson|csv)$"),
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> Response:
    items = db.query(AnomalyRecord).filter(AnomalyRecord.project_id == project_id).all()
    dicts = [_anomaly_to_dict(a) for a in items]
    provs: list[ProvenanceRecord] = []
    for a in items:
        if a.origin == "synthetic":
            provs.append(
                ProvenanceRecord(
                    artefact_id=a.id,
                    origin=DataOrigin.SYNTHETIC,
                    synthetic_meta=SyntheticMetadata("demo_export", 42),
                )
            )
    write_audit_log(db, principal, f"export_anomalies_{format}", "project", project_id, details={"count": len(items)})
    if format == "csv":
        csv_text = export_anomalies_csv(dicts, provs)
        return Response(
            content=csv_text,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="terra_anomalies_{project_id[:8]}.csv"'},
        )
    gj_text = export_anomalies_geojson(dicts, provs)
    return Response(
        content=gj_text,
        media_type="application/geo+json",
        headers={"Content-Disposition": f'attachment; filename="terra_anomalies_{project_id[:8]}.geojson"'},
    )

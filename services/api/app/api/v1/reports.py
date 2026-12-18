"""Intelligence Reports endpoints: creation, immutable snapshots, PDF & GeoJSON downloads."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.core.errors import TerraDomainError
from app.core.security import Principal, UserRole, get_current_principal, require_roles
from app.db.models import ProjectRecord, ReportRecord
from app.db.session import get_db
from app.schemas.api import ReportCreateRequest
from app.services.audit import write_audit_log
from app.services.pipeline_service import create_intelligence_report
from app.services.storage import storage

router = APIRouter(prefix="/reports", tags=["reports"])


def _report_to_dict(r: ReportRecord) -> dict[str, Any]:
    return {
        "id": r.id,
        "project_id": r.project_id,
        "title": r.title,
        "version": r.version,
        "contains_synthetic": r.contains_synthetic,
        "watermark_text": r.watermark_text,
        "snapshot_hash": r.snapshot_hash,
        "anomaly_count": len(r.anomaly_ids_json or []),
        "summary_notes": r.summary_notes,
        "created_by": r.created_by,
        "created_at": r.created_at.isoformat(),
    }


@router.get("")
def list_reports(
    project_id: str | None = None,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> list[dict[str, Any]]:
    q = db.query(ReportRecord)
    if project_id:
        q = q.filter(ReportRecord.project_id == project_id)
    items = q.order_by(ReportRecord.created_at.desc()).all()
    return [_report_to_dict(r) for r in items]


@router.post("")
def build_report(
    body: ReportCreateRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_roles(UserRole.ANALYST, UserRole.SCIENTIST)),
) -> dict[str, Any]:
    proj = db.query(ProjectRecord).filter(ProjectRecord.id == body.project_id).first()
    if not proj:
        raise TerraDomainError(
            code="PROJECT_NOT_FOUND",
            title="Project Not Found",
            detail=f"Project '{body.project_id}' not found.",
            status_code=404,
        )
    rep = create_intelligence_report(
        db=db,
        project=proj,
        title=body.title,
        anomaly_ids=body.anomaly_ids,
        summary_notes=body.summary_notes,
        actor=principal.email,
    )
    write_audit_log(
        db,
        principal,
        "generate_report",
        "report",
        rep.id,
        details={"contains_synthetic": rep.contains_synthetic, "snapshot_hash": rep.snapshot_hash},
    )
    return _report_to_dict(rep)


@router.get("/{report_id}/pdf")
def download_report_pdf(
    report_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> Response:
    rep = db.query(ReportRecord).filter(ReportRecord.id == report_id).first()
    if not rep:
        raise TerraDomainError(
            code="REPORT_NOT_FOUND",
            title="Report Not Found",
            detail=f"Report '{report_id}' not found.",
            status_code=404,
        )
    pdf_bytes = storage.get_bytes(rep.pdf_storage_key)
    write_audit_log(db, principal, "download_report_pdf", "report", rep.id)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="terra_report_v{rep.version}.pdf"'},
    )


@router.get("/{report_id}/geojson")
def download_report_geojson(
    report_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> Response:
    rep = db.query(ReportRecord).filter(ReportRecord.id == report_id).first()
    if not rep:
        raise TerraDomainError(
            code="REPORT_NOT_FOUND",
            title="Report Not Found",
            detail=f"Report '{report_id}' not found.",
            status_code=404,
        )
    gj_bytes = storage.get_bytes(rep.geojson_storage_key)
    write_audit_log(db, principal, "download_report_geojson", "report", rep.id)
    return Response(
        content=gj_bytes,
        media_type="application/geo+json",
        headers={"Content-Disposition": f'attachment; filename="terra_report_v{rep.version}.geojson"'},
    )

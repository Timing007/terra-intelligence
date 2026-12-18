"""Dataset ingestion, validation, quarantine, versioning, and lineage DAG endpoints."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import TerraDomainError
from app.core.security import Principal, UserRole, get_current_principal, require_roles
from app.db.models import DatasetRecord, ProjectRecord
from app.db.session import get_db
from app.services.audit import write_audit_log
from app.services.storage import storage
from terra_core.io.validation import safe_load_npz_or_npy, validate_uploaded_file
from terra_core.provenance import DataOrigin, ProvenanceRecord, compute_sha256_bytes

router = APIRouter(prefix="/datasets", tags=["datasets"])


def _dataset_to_dict(d: DatasetRecord) -> dict[str, Any]:
    return {
        "id": d.id,
        "project_id": d.project_id,
        "name": d.name,
        "modality": d.modality,
        "origin": d.origin,
        "handling_marking": d.handling_marking,
        "crs": d.crs,
        "version": d.version,
        "status": d.status,
        "checksum_sha256": d.checksum_sha256,
        "size_bytes": d.size_bytes,
        "bbox": d.bbox_json,
        "qa_report": d.qa_report_json,
        "provenance": d.provenance_json,
        "metadata": d.metadata_json,
        "created_by": d.created_by,
        "created_at": d.created_at.isoformat(),
    }


@router.get("")
def list_datasets(
    project_id: str | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> list[dict[str, Any]]:
    q = db.query(DatasetRecord)
    if project_id:
        q = q.filter(DatasetRecord.project_id == project_id)
    if status:
        q = q.filter(DatasetRecord.status == status)
    if principal.clearance == "UNCLASSIFIED":
        q = q.filter(DatasetRecord.handling_marking == "UNCLASSIFIED")
    items = q.order_by(DatasetRecord.created_at.desc()).all()
    return [_dataset_to_dict(d) for d in items]


@router.post("/upload")
async def upload_dataset(
    project_id: str = Form(...),
    name: str = Form(...),
    crs: str = Form("EPSG:4326"),
    handling_marking: str = Form("UNCLASSIFIED"),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_roles(UserRole.ANALYST, UserRole.SCIENTIST)),
) -> dict[str, Any]:
    proj = db.query(ProjectRecord).filter(ProjectRecord.id == project_id).first()
    if not proj:
        raise TerraDomainError(
            code="PROJECT_NOT_FOUND",
            title="Project Not Found",
            detail=f"Project '{project_id}' does not exist.",
            status_code=404,
        )

    raw_bytes = await file.read()
    report = validate_uploaded_file(
        filename=file.filename or "upload.bin",
        raw_bytes=raw_bytes,
        declared_crs=crs,
        max_bytes=settings.max_upload_bytes,
    )

    ds_id = str(uuid.uuid4())
    existing_ver = (
        db.query(DatasetRecord)
        .filter(DatasetRecord.project_id == project_id, DatasetRecord.name == name)
        .count()
    )

    # Store safely even if quarantined (for audit/quarantine review), never executed if invalid
    subdir = "quarantine" if report.quarantined else "datasets"
    key = f"projects/{project_id}/{subdir}/{ds_id}_{report.filename}"
    _, chk = storage.put_bytes(key, raw_bytes)

    meta: dict[str, Any] = dict(report.metadata)
    if not report.quarantined and report.detected_format in ("numpy_npz", "numpy_npy"):
        arrs = safe_load_npz_or_npy(raw_bytes)
        if "hsi_cube" in arrs:
            c = arrs["hsi_cube"]
            meta.update({"band_count": int(c.shape[0]), "rows": int(c.shape[1]), "cols": int(c.shape[2])})
        if "traces" in arrs:
            t = arrs["traces"]
            meta.update({"traces": int(t.shape[0]), "samples": int(t.shape[1])})

    prov = ProvenanceRecord(
        artefact_id=ds_id,
        origin=DataOrigin.MEASURED,
        parameters={"filename": report.filename, "crs": crs},
        checksum=compute_sha256_bytes(raw_bytes),
        created_by=principal.email,
    )

    ds = DatasetRecord(
        id=ds_id,
        project_id=project_id,
        name=name,
        modality=report.modality_hint if report.modality_hint in ("hsi", "gpr") else "hsi",
        origin=DataOrigin.MEASURED.value,
        handling_marking=handling_marking,
        crs=crs,
        version=existing_ver + 1,
        status="quarantined" if report.quarantined else "ready",
        storage_key=key,
        checksum_sha256=chk,
        size_bytes=len(raw_bytes),
        bbox_json=proj.bbox_json or {"min_lon": -1.8262, "min_lat": 51.1789, "max_lon": -1.8255, "max_lat": 51.1794},
        qa_report_json=report.to_dict(),
        provenance_json=prov.to_dict(),
        metadata_json=meta,
        created_by=principal.email,
    )
    db.add(ds)
    db.commit()
    db.refresh(ds)

    write_audit_log(
        db,
        principal,
        "upload_dataset" if not report.quarantined else "quarantine_dataset",
        "dataset",
        ds.id,
        handling_marking=handling_marking,
        details={"valid": report.valid, "errors": report.errors},
    )
    return {"dataset": _dataset_to_dict(ds), "validation_report": report.to_dict()}


@router.get("/{dataset_id}/lineage")
def get_dataset_lineage(
    dataset_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    ds = db.query(DatasetRecord).filter(DatasetRecord.id == dataset_id).first()
    if not ds:
        raise TerraDomainError(
            code="DATASET_NOT_FOUND",
            title="Dataset Not Found",
            detail=f"Dataset '{dataset_id}' not found.",
            status_code=404,
        )
    return {
        "dataset_id": ds.id,
        "name": ds.name,
        "origin": ds.origin,
        "version": ds.version,
        "provenance": ds.provenance_json,
    }


@router.post("/{dataset_id}/archive")
def archive_dataset(
    dataset_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_roles(UserRole.ANALYST, UserRole.SCIENTIST)),
) -> dict[str, Any]:
    ds = db.query(DatasetRecord).filter(DatasetRecord.id == dataset_id).first()
    if not ds:
        raise TerraDomainError(
            code="DATASET_NOT_FOUND",
            title="Dataset Not Found",
            detail=f"Dataset '{dataset_id}' not found.",
            status_code=404,
        )
    ds.status = "archived"
    db.commit()
    db.refresh(ds)
    write_audit_log(db, principal, "archive_dataset", "dataset", ds.id, handling_marking=ds.handling_marking)
    return _dataset_to_dict(ds)

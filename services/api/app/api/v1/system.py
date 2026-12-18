"""Health, System Configuration, RBAC users, and Audit Log endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import Principal, UserRole, get_current_principal, require_roles
from app.db.models import AuditLogRecord, UserRecord
from app.db.session import get_db
from app.services.storage import storage

router = APIRouter(tags=["system"])


@router.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "environment": settings.environment,
    }


@router.get("/system/config")
def get_system_config(
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    return {
        "environment": settings.environment,
        "storage_backend": settings.storage_backend,
        "storage_usage_bytes": storage.total_usage_bytes(),
        "max_upload_bytes": settings.max_upload_bytes,
        "job_runner_mode": settings.job_runner_mode,
        "default_crs": "EPSG:4326",
        "default_dielectric": 9.0,
        "hsi_defaults": {
            "bad_band_mask": True,
            "savitzky_golay_window": 5,
            "rx_mode": "global",
        },
        "gpr_defaults": {
            "dewow_window": 25,
            "bandpass_low_mult": 0.35,
            "bandpass_high_mult": 1.9,
            "sec_alpha": 1.15,
            "sec_beta": 0.025,
        },
        "basemap_providers": [
            {"id": "offline-terrain", "label": "Offline Topographic Grid & Contours", "requires_network": False},
            {"id": "osm-topo", "label": "OpenStreetMap / Terrain (Online)", "requires_network": True},
        ],
    }


@router.get("/system/users")
def list_users(
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> list[dict[str, Any]]:
    users = db.query(UserRecord).all()
    return [
        {
            "id": u.id,
            "email": u.email,
            "full_name": u.full_name,
            "role": u.role,
            "clearance": u.clearance,
            "is_active": u.is_active,
        }
        for u in users
    ]


@router.get("/system/audit-logs")
def list_audit_logs(
    limit: int = 50,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_roles(UserRole.ADMINISTRATOR, UserRole.REVIEWER)),
) -> list[dict[str, Any]]:
    logs = db.query(AuditLogRecord).order_by(AuditLogRecord.created_at.desc()).limit(limit).all()
    return [
        {
            "id": l.id,
            "actor_email": l.actor_email,
            "actor_role": l.actor_role,
            "action": l.action,
            "resource_type": l.resource_type,
            "resource_id": l.resource_id,
            "handling_marking": l.handling_marking,
            "details": l.details_json,
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]

"""Append-only audit logging for reads of restricted data, exports, and status changes."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.core.security import Principal
from app.db.models import AuditLogRecord


def write_audit_log(
    db: Session,
    principal: Principal,
    action: str,
    resource_type: str,
    resource_id: str,
    handling_marking: str = "UNCLASSIFIED",
    details: dict[str, Any] | None = None,
) -> None:
    rec = AuditLogRecord(
        actor_email=principal.email,
        actor_role=principal.role.value,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        handling_marking=handling_marking,
        details_json=details or {},
    )
    db.add(rec)
    db.commit()

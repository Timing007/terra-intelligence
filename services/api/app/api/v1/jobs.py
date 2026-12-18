"""Background jobs listing, detail, cancellation, and SSE live event stream."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.errors import TerraDomainError
from app.core.security import Principal, get_current_principal
from app.db.models import JobRecord
from app.db.session import get_db
from app.jobs.runner import job_broker, stream_job_events

router = APIRouter(prefix="/jobs", tags=["jobs"])


def _job_to_dict(j: JobRecord) -> dict[str, Any]:
    return {
        "id": j.id,
        "project_id": j.project_id,
        "job_type": j.job_type,
        "status": j.status,
        "progress": j.progress,
        "stage_name": j.stage_name,
        "logs": j.logs_json,
        "result": j.result_json,
        "error_message": j.error_message,
        "created_by": j.created_by,
        "created_at": j.created_at.isoformat(),
        "updated_at": j.updated_at.isoformat(),
    }


@router.get("")
def list_jobs(
    project_id: str | None = None,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> list[dict[str, Any]]:
    q = db.query(JobRecord)
    if project_id:
        q = q.filter(JobRecord.project_id == project_id)
    jobs = q.order_by(JobRecord.created_at.desc()).limit(30).all()
    return [_job_to_dict(j) for j in jobs]


@router.get("/{job_id}")
def get_job(
    job_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    job = db.query(JobRecord).filter(JobRecord.id == job_id).first()
    if not job:
        raise TerraDomainError(
            code="JOB_NOT_FOUND",
            title="Job Not Found",
            detail=f"Job '{job_id}' does not exist.",
            status_code=404,
        )
    return _job_to_dict(job)


@router.post("/{job_id}/cancel")
def cancel_job(
    job_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    job = db.query(JobRecord).filter(JobRecord.id == job_id).first()
    if not job:
        raise TerraDomainError(
            code="JOB_NOT_FOUND",
            title="Job Not Found",
            detail=f"Job '{job_id}' does not exist.",
            status_code=404,
        )
    job_broker.mark_cancelled(job_id)
    if job.status in ("queued", "running"):
        job_broker.update_job(job_id, status="cancelled", stage_name="Cancelled by analyst")
        db.refresh(job)
    return _job_to_dict(job)


@router.get("/{job_id}/events")
async def job_events_sse(job_id: str) -> StreamingResponse:
    return StreamingResponse(
        stream_job_events(job_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

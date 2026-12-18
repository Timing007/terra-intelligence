"""
Asynchronous job orchestrator with SSE event pub/sub, cancellation, and idempotency.
"""

from __future__ import annotations

import asyncio
import json
import threading
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, AsyncGenerator, Callable

from app.db import session as db_session
from app.db.models import JobRecord


class JobBroker:
    """In-process pub/sub + thread-pool executor for live SSE job streaming."""

    def __init__(self) -> None:
        self._queues: dict[str, list[asyncio.Queue[dict[str, Any]]]] = defaultdict(list)
        self._cancelled: set[str] = set()
        self._lock = threading.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_event_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self, job_id: str) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        with self._lock:
            self._queues[job_id].append(q)
        return q

    def unsubscribe(self, job_id: str, q: asyncio.Queue[dict[str, Any]]) -> None:
        with self._lock:
            if job_id in self._queues and q in self._queues[job_id]:
                self._queues[job_id].remove(q)

    def publish(self, job_id: str, event: dict[str, Any]) -> None:
        with self._lock:
            queues = list(self._queues.get(job_id, []))
            loop = self._loop
        for q in queues:
            if loop and loop.is_running():
                loop.call_soon_threadsafe(q.put_nowait, event)
            else:
                q.put_nowait(event)

    def mark_cancelled(self, job_id: str) -> None:
        with self._lock:
            self._cancelled.add(job_id)

    def is_cancelled(self, job_id: str) -> bool:
        with self._lock:
            return job_id in self._cancelled

    def update_job(
        self,
        job_id: str,
        *,
        status: str | None = None,
        progress: int | None = None,
        stage_name: str | None = None,
        log_line: str | None = None,
        result: dict[str, Any] | None = None,
        error_message: str | None = None,
    ) -> None:
        db = db_session.SessionLocal()
        try:
            job = db.query(JobRecord).filter(JobRecord.id == job_id).first()
            if not job:
                return
            if status is not None:
                job.status = status
            if progress is not None:
                job.progress = progress
            if stage_name is not None:
                job.stage_name = stage_name
            if log_line is not None:
                logs = list(job.logs_json or [])
                logs.append(f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] {log_line}")
                job.logs_json = logs[-50:]
            if result is not None:
                job.result_json = result
            if error_message is not None:
                job.error_message = error_message
            job.updated_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(job)
            self.publish(
                job_id,
                {
                    "id": job.id,
                    "status": job.status,
                    "progress": job.progress,
                    "stage_name": job.stage_name,
                    "logs": job.logs_json,
                    "result": job.result_json,
                    "error_message": job.error_message,
                },
            )
        finally:
            db.close()

    def submit(self, job_id: str, fn: Callable[[str], None]) -> None:
        try:
            self._loop = asyncio.get_running_loop()
        except RuntimeError:
            pass

        def _runner() -> None:
            try:
                if self.is_cancelled(job_id):
                    self.update_job(job_id, status="cancelled", stage_name="Cancelled before start")
                    return
                self.update_job(job_id, status="running", progress=5, stage_name="Initializing")
                fn(job_id)
            except Exception as exc:
                self.update_job(
                    job_id,
                    status="failed",
                    stage_name="Failed",
                    error_message=str(exc),
                    log_line=f"ERROR: {exc}",
                )

        t = threading.Thread(target=_runner, daemon=True)
        t.start()


job_broker = JobBroker()


async def stream_job_events(job_id: str) -> AsyncGenerator[str, None]:
    """Yield SSE frames for job state updates until terminal state."""
    q = job_broker.subscribe(job_id)
    try:
        # Send immediate snapshot
        db = db_session.SessionLocal()
        try:
            job = db.query(JobRecord).filter(JobRecord.id == job_id).first()
            if job:
                snap = {
                    "id": job.id,
                    "status": job.status,
                    "progress": job.progress,
                    "stage_name": job.stage_name,
                    "logs": job.logs_json,
                    "result": job.result_json,
                    "error_message": job.error_message,
                }
                yield f"data: {json.dumps(snap)}\n\n"
                if job.status in ("succeeded", "failed", "cancelled"):
                    return
        finally:
            db.close()

        while True:
            event = await asyncio.wait_for(q.get(), timeout=30.0)
            yield f"data: {json.dumps(event)}\n\n"
            if event.get("status") in ("succeeded", "failed", "cancelled"):
                break
    except asyncio.TimeoutError:
        yield ": keep-alive\n\n"
    finally:
        job_broker.unsubscribe(job_id, q)

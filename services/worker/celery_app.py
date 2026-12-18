"""Celery worker definitions for Redis-backed production deployments."""

from __future__ import annotations

import os

try:
    from celery import Celery
except ImportError:  # Optional in local single-process dev mode
    Celery = None  # type: ignore[assignment]

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

if Celery is not None:
    celery_app = Celery("terra_worker", broker=REDIS_URL, backend=REDIS_URL)

    @celery_app.task(name="terra.seed_demo")
    def task_seed_demo(job_id: str, project_id: str, seed: int, actor: str) -> None:
        from app.services.pipeline_service import run_demo_seed_job

        run_demo_seed_job(job_id, project_id, seed, actor)
else:
    celery_app = None

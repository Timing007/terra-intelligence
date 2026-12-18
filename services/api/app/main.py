"""FastAPI application entrypoint for Terra Intelligence."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncGenerator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import (
    anomalies,
    auth,
    datasets,
    fusion,
    gpr,
    hsi,
    jobs,
    projects,
    reports,
    system,
)
from app.core.config import settings
from app.core.errors import CorrelationIdMiddleware, register_exception_handlers
from app.db import session as db_session
from app.db.session import Base
from app.services.seed import seed_initial_data


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    Base.metadata.create_all(bind=db_session.engine)
    db = db_session.SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    openapi_url="/api/v1/openapi.json",
    docs_url="/api/v1/docs",
    lifespan=lifespan,
)

app.add_middleware(CorrelationIdMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
register_exception_handlers(app)

for router in (
    system.router,
    auth.router,
    projects.router,
    datasets.router,
    hsi.router,
    gpr.router,
    fusion.router,
    anomalies.router,
    reports.router,
    jobs.router,
):
    app.include_router(router, prefix="/api/v1")

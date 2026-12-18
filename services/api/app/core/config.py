"""Application configuration via pydantic-settings."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="TERRA_",
        env_file=".env",
        extra="ignore",
    )

    app_name: str = "Terra Intelligence API"
    app_version: str = "0.1.0"
    environment: Literal["dev", "staging", "prod"] = "dev"

    # Database: PostgreSQL+PostGIS in Docker/prod, SQLite locally
    database_url: str = "sqlite:///./terra_dev.db"

    # Storage: local content-addressed store or S3/MinIO
    storage_backend: Literal["local", "s3"] = "local"
    storage_dir: Path = Path(".terra_storage")
    s3_endpoint_url: str | None = None
    max_upload_bytes: int = 250 * 1024 * 1024

    # Job runner: local async thread pool or celery
    job_runner_mode: Literal["local", "celery"] = "local"
    redis_url: str | None = None

    # Security
    jwt_secret: str = "terra-dev-ephemeral-secret-change-in-production"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 60
    refresh_token_days: int = 7
    seed_demo_users: bool = True

    # CORS
    cors_origins: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]


settings = Settings()

"""RFC 7807 ProblemDetail error handling, correlation IDs, and structured logging."""

from __future__ import annotations

import json
import logging
import uuid
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

logger = logging.getLogger("terra.api")
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


class TerraDomainError(Exception):
    """Domain exception mapped to RFC 7807 ProblemDetail with stable machine code."""

    def __init__(
        self,
        code: str,
        title: str,
        detail: str,
        status_code: int = 400,
        how_to_fix: str | None = None,
        extra: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(detail)
        self.code = code
        self.title = title
        self.detail = detail
        self.status_code = status_code
        self.how_to_fix = how_to_fix
        self.extra = extra or {}


class CorrelationIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Any) -> Any:
        corr_id = request.headers.get("X-Correlation-ID") or str(uuid.uuid4())
        request.state.correlation_id = corr_id
        response = await call_next(request)
        response.headers["X-Correlation-ID"] = corr_id
        logger.info(
            json.dumps(
                {
                    "event": "http_request",
                    "method": request.method,
                    "path": request.url.path,
                    "status": response.status_code,
                    "correlation_id": corr_id,
                }
            )
        )
        return response


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(TerraDomainError)
    async def handle_domain_error(request: Request, exc: TerraDomainError) -> JSONResponse:
        corr_id = getattr(request.state, "correlation_id", str(uuid.uuid4()))
        payload: dict[str, Any] = {
            "type": f"https://terra-intelligence.local/errors/{exc.code}",
            "title": exc.title,
            "status": exc.status_code,
            "detail": exc.detail,
            "code": exc.code,
            "correlation_id": corr_id,
        }
        if exc.how_to_fix:
            payload["how_to_fix"] = exc.how_to_fix
        if exc.extra:
            payload["meta"] = exc.extra
        return JSONResponse(
            status_code=exc.status_code,
            content=payload,
            media_type="application/problem+json",
            headers={"X-Correlation-ID": corr_id},
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        corr_id = getattr(request.state, "correlation_id", str(uuid.uuid4()))
        logger.error(
            json.dumps(
                {
                    "event": "unhandled_exception",
                    "error": str(exc),
                    "correlation_id": corr_id,
                }
            )
        )
        return JSONResponse(
            status_code=500,
            content={
                "type": "https://terra-intelligence.local/errors/INTERNAL_SERVER_ERROR",
                "title": "Internal Processing Error",
                "status": 500,
                "detail": "An unexpected error occurred while processing the request.",
                "code": "INTERNAL_SERVER_ERROR",
                "correlation_id": corr_id,
                "how_to_fix": "Retry the operation or provide the correlation_id to an administrator.",
            },
            media_type="application/problem+json",
            headers={"X-Correlation-ID": corr_id},
        )

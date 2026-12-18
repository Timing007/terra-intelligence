"""Authentication (Argon2id + JWT) and RBAC role/classification enforcement."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, Header
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import TerraDomainError
from app.db.session import get_db

_hasher = PasswordHasher()


class UserRole(str, Enum):
    ANALYST = "Analyst"
    SCIENTIST = "Scientist"
    REVIEWER = "Reviewer"
    ADMINISTRATOR = "Administrator"


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def create_token(subject: str, role: str, token_type: str = "access") -> str:
    now = datetime.now(timezone.utc)
    delta = (
        timedelta(minutes=settings.access_token_minutes)
        if token_type == "access"
        else timedelta(days=settings.refresh_token_days)
    )
    payload = {
        "sub": subject,
        "role": role,
        "type": token_type,
        "iat": int(now.timestamp()),
        "exp": int((now + delta).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_token(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except jwt.ExpiredSignatureError as exc:
        raise TerraDomainError(
            code="AUTH_TOKEN_EXPIRED",
            title="Session Expired",
            detail="Your access token has expired.",
            status_code=401,
            how_to_fix="Refresh your session or sign in again.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise TerraDomainError(
            code="AUTH_TOKEN_INVALID",
            title="Invalid Authentication Token",
            detail="The supplied bearer token could not be verified.",
            status_code=401,
        ) from exc


class Principal:
    """Authenticated user context (or local Analyst workspace session in dev Demo Mode)."""

    def __init__(self, user_id: str, email: str, name: str, role: UserRole, clearance: str = "RESTRICTED") -> None:
        self.user_id = user_id
        self.email = email
        self.name = name
        self.role = role
        self.clearance = clearance


def get_current_principal(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Principal:
    from app.db.models import UserRecord

    if authorization and authorization.lower().startswith("bearer "):
        raw_token = authorization.split(" ", 1)[1].strip()
        payload = decode_token(raw_token)
        user = db.query(UserRecord).filter(UserRecord.id == payload["sub"]).first()
        if not user or not user.is_active:
            raise TerraDomainError(
                code="AUTH_USER_INACTIVE",
                title="User Not Found or Inactive",
                detail="The authenticated account is no longer active.",
                status_code=401,
            )
        return Principal(
            user_id=user.id,
            email=user.email,
            name=user.full_name,
            role=UserRole(user.role),
            clearance=user.clearance,
        )

    # In local workstation dev mode, if no token is provided, default to local Analyst workstation
    # or require explicit auth in prod.
    if settings.environment == "prod":
        raise TerraDomainError(
            code="AUTH_REQUIRED",
            title="Authentication Required",
            detail="A valid Bearer JWT is required in production mode.",
            status_code=401,
        )
    return Principal(
        user_id="usr-local-analyst",
        email="analyst@terra.local",
        name="Local Workstation Analyst",
        role=UserRole.ADMINISTRATOR,
        clearance="RESTRICTED",
    )


def require_roles(*allowed: UserRole):
    def _checker(principal: Principal = Depends(get_current_principal)) -> Principal:
        if principal.role not in allowed and principal.role != UserRole.ADMINISTRATOR:
            raise TerraDomainError(
                code="RBAC_FORBIDDEN",
                title="Insufficient Role Permissions",
                detail=f"Role '{principal.role.value}' is not permitted to perform this action.",
                status_code=403,
                how_to_fix=f"Sign in with one of: {[r.value for r in allowed]}.",
            )
        return principal

    return _checker

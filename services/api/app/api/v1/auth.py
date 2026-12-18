"""Authentication endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.errors import TerraDomainError
from app.core.security import (
    Principal,
    UserRole,
    create_token,
    get_current_principal,
    verify_password,
)
from app.db.models import UserRecord
from app.db.session import get_db
from app.schemas.api import LoginRequest, TokenResponse
from app.services.audit import write_audit_log

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    user = db.query(UserRecord).filter(UserRecord.email == body.email.strip().lower()).first()
    if not user or not verify_password(body.password, user.password_hash):
        raise TerraDomainError(
            code="AUTH_INVALID_CREDENTIALS",
            title="Authentication Failed",
            detail="Invalid email or password.",
            status_code=401,
            how_to_fix="Verify your email and password or contact an administrator.",
        )
    access = create_token(user.id, user.role, "access")
    refresh = create_token(user.id, user.role, "refresh")
    principal = Principal(user.id, user.email, user.full_name, UserRole(user.role), user.clearance)
    write_audit_log(db, principal, "login", "user", user.id)
    return TokenResponse(
        access_token=access,
        refresh_token=refresh,
        user={
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "role": user.role,
            "clearance": user.clearance,
        },
    )


@router.get("/me")
def me(principal: Principal = Depends(get_current_principal)) -> dict[str, str]:
    return {
        "user_id": principal.user_id,
        "email": principal.email,
        "name": principal.name,
        "role": principal.role.value,
        "clearance": principal.clearance,
    }

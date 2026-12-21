"""Authentication and profile management routes."""

from typing import Any

from fastapi import APIRouter, Depends

from app.core.deps import check_client_rate_limit, get_current_user
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    RegisterRequest,
    TokenResponse,
    UpdateProfileRequest,
    UserProfileResponse,
)
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register", response_model=TokenResponse, dependencies=[Depends(check_client_rate_limit("auth_register", "auth_rate_limit_per_minute"))])
async def register(payload: RegisterRequest):
    return await auth_service.register_user(
        full_name=payload.full_name,
        email=payload.email,
        password=payload.password,
    )


@router.post("/login", response_model=TokenResponse, dependencies=[Depends(check_client_rate_limit("auth_login", "auth_rate_limit_per_minute"))])
async def login(payload: LoginRequest):
    return await auth_service.login_user(
        email=payload.email,
        password=payload.password,
    )


@router.get("/me", response_model=UserProfileResponse)
async def get_me(user: dict[str, Any] = Depends(get_current_user)):
    return await auth_service.get_user_profile(user["id"])


@router.patch("/me", response_model=UserProfileResponse)
async def update_me(payload: UpdateProfileRequest, user: dict[str, Any] = Depends(get_current_user)):
    return await auth_service.update_user_profile(user["id"], full_name=payload.full_name)


@router.post("/change-password")
async def change_password(payload: ChangePasswordRequest, user: dict[str, Any] = Depends(get_current_user)):
    await auth_service.change_user_password(
        user["id"],
        current_password=payload.current_password,
        new_password=payload.new_password,
    )
    return {"updated": True}

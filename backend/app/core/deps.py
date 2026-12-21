"""FastAPI dependency helpers for auth, RBAC, and rate limiting."""

from __future__ import annotations

from typing import Any

from bson import ObjectId
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import get_settings
from app.core.exceptions import AuthenticationError, AuthorizationError, ValidationError
from app.core.security import decode_token, rate_limiter
from app.db.mongodb import get_database

bearer_scheme = HTTPBearer(auto_error=False)


def parse_object_id(value: str, field_name: str = "id") -> ObjectId:
    if not ObjectId.is_valid(value):
        raise ValidationError(f"Invalid {field_name} format.")
    return ObjectId(value)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict[str, Any]:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AuthenticationError("Authentication credentials were not provided.")

    payload = decode_token(credentials.credentials, expected_type="access")
    user_id = payload["sub"]
    db = get_database()
    user = await db.users.find_one({"_id": parse_object_id(user_id, "user_id")})
    if not user:
        raise AuthenticationError("User account no longer exists.")

    return {
        "id": str(user["_id"]),
        "full_name": user["full_name"],
        "email": user["email"],
        "role": user.get("role", "user"),
        "created_at": user["created_at"],
        "updated_at": user.get("updated_at"),
    }


def require_role(*allowed_roles: str):
    async def _check_role(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user.get("role") not in allowed_roles:
            raise AuthorizationError("You do not have permission to perform this action.")
        return user

    return _check_role


def check_client_rate_limit(bucket: str, limit_attr: str = "rate_limit_per_minute"):
    async def _limit(request: Request) -> None:
        settings = get_settings()
        max_req = getattr(settings, limit_attr, settings.rate_limit_per_minute)
        client_host = request.client.host if request.client else "unknown"
        rate_limiter.check(f"{bucket}:{client_host}", max_requests=max_req, window_seconds=60)

    return _limit

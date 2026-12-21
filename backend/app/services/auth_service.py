"""Authentication, user profile, and encrypted GitHub token lookup service."""

from __future__ import annotations

from datetime import datetime, timezone
import secrets
from typing import Any

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from app.config import get_settings
from app.core.exceptions import (
    AuthenticationError,
    ConflictError,
    NotFoundError,
    ValidationError,
)
from app.core.security import (
    create_access_token,
    encrypt_secret,
    hash_password,
    verify_password,
)
from app.db.mongodb import get_database
from app.schemas.auth import TokenResponse, UserProfileResponse


def _serialize_user(doc: dict[str, Any], github_doc: dict[str, Any] | None = None) -> UserProfileResponse:
    return UserProfileResponse(
        id=str(doc["_id"]),
        full_name=doc["full_name"],
        email=doc["email"],
        role=doc.get("role", "user"),
        github_connected=bool(github_doc and github_doc.get("encrypted_token")),
        github_username=github_doc.get("github_username") if github_doc else None,
        created_at=doc["created_at"],
        updated_at=doc.get("updated_at"),
    )


async def register_user(*, full_name: str, email: str, password: str) -> TokenResponse:
    db = get_database()
    settings = get_settings()
    normalized_email = email.strip().lower()

    now = datetime.now(timezone.utc)
    # First registered user becomes admin; all subsequent users default to 'user'.
    existing_count = await db.users.count_documents({})
    role = "admin" if existing_count == 0 else "user"

    user_doc = {
        "full_name": full_name.strip(),
        "email": normalized_email,
        "password_hash": hash_password(password),
        "role": role,
        "created_at": now,
        "updated_at": now,
    }
    try:
        result = await db.users.insert_one(user_doc)
    except DuplicateKeyError as exc:
        raise ConflictError("An account with this email already exists.") from exc

    user_doc["_id"] = result.inserted_id
    token = create_access_token(
        subject=str(result.inserted_id),
        email=normalized_email,
        role=role,
    )
    return TokenResponse(
        access_token=token,
        expires_in_minutes=settings.jwt_expire_minutes,
        user=_serialize_user(user_doc),
    )


async def login_user(*, email: str, password: str) -> TokenResponse:
    db = get_database()
    settings = get_settings()
    normalized_email = email.strip().lower()

    user_doc = await db.users.find_one({"email": normalized_email})
    if not user_doc or not verify_password(password, user_doc.get("password_hash", "")):
        raise AuthenticationError("Invalid email or password.")

    github_doc = await db.github_tokens.find_one({"user_id": str(user_doc["_id"])})
    token = create_access_token(
        subject=str(user_doc["_id"]),
        email=user_doc["email"],
        role=user_doc.get("role", "user"),
    )
    return TokenResponse(
        access_token=token,
        expires_in_minutes=settings.jwt_expire_minutes,
        user=_serialize_user(user_doc, github_doc),
    )


async def get_user_profile(user_id: str) -> UserProfileResponse:
    db = get_database()
    user_doc = await db.users.find_one({"_id": ObjectId(user_id)})
    if not user_doc:
        raise NotFoundError("User not found.")
    github_doc = await db.github_tokens.find_one({"user_id": user_id})
    return _serialize_user(user_doc, github_doc)


async def update_user_profile(user_id: str, *, full_name: str) -> UserProfileResponse:
    db = get_database()
    now = datetime.now(timezone.utc)
    updated = await db.users.find_one_and_update(
        {"_id": ObjectId(user_id)},
        {"$set": {"full_name": full_name.strip(), "updated_at": now}},
        return_document=True,
    )
    if not updated:
        raise NotFoundError("User not found.")
    github_doc = await db.github_tokens.find_one({"user_id": user_id})
    return _serialize_user(updated, github_doc)


async def change_user_password(user_id: str, *, current_password: str, new_password: str) -> None:
    db = get_database()
    user_doc = await db.users.find_one({"_id": ObjectId(user_id)})
    if not user_doc:
        raise NotFoundError("User not found.")
    if not verify_password(current_password, user_doc.get("password_hash", "")):
        raise AuthenticationError("Current password is incorrect.")
    if current_password == new_password:
        raise ValidationError("New password must differ from current password.")

    await db.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$set": {"password_hash": hash_password(new_password), "updated_at": datetime.now(timezone.utc)}},
    )


async def login_or_register_with_github(
    *,
    github_user_id: int,
    github_username: str,
    full_name: str,
    email: str,
    access_token: str,
    scope: str,
) -> TokenResponse:
    """
    Sign in or register a user via GitHub OAuth and securely persist their
    Fernet-encrypted GitHub token server-side for private repo access & higher rate limits.
    """
    db = get_database()
    settings = get_settings()
    now = datetime.now(timezone.utc)
    normalized_email = email.strip().lower()

    user_doc: dict[str, Any] | None = None
    existing_token = await db.github_tokens.find_one({"github_user_id": github_user_id})
    if existing_token and ObjectId.is_valid(existing_token.get("user_id", "")):
        user_doc = await db.users.find_one({"_id": ObjectId(existing_token["user_id"])})

    if not user_doc:
        user_doc = await db.users.find_one({"email": normalized_email})

    if not user_doc:
        existing_count = await db.users.count_documents({})
        role = "admin" if existing_count == 0 else "user"
        new_doc = {
            "full_name": (full_name or github_username).strip()[:100],
            "email": normalized_email,
            # Unguessable random hash for OAuth-provisioned accounts
            "password_hash": hash_password(secrets.token_urlsafe(32)),
            "role": role,
            "auth_provider": "github",
            "created_at": now,
            "updated_at": now,
        }
        try:
            res = await db.users.insert_one(new_doc)
            new_doc["_id"] = res.inserted_id
            user_doc = new_doc
        except DuplicateKeyError:
            user_doc = await db.users.find_one({"email": normalized_email})
            if not user_doc:
                raise ConflictError("Could not provision GitHub user account.")

    user_id = str(user_doc["_id"])
    github_doc_update = {
        "user_id": user_id,
        "encrypted_token": encrypt_secret(access_token),
        "github_username": github_username,
        "github_user_id": github_user_id,
        "scope": scope,
        "updated_at": now,
    }
    await db.github_tokens.update_one(
        {"user_id": user_id},
        {"$set": github_doc_update, "$setOnInsert": {"created_at": now}},
        upsert=True,
    )

    jwt_token = create_access_token(
        subject=user_id,
        email=user_doc["email"],
        role=user_doc.get("role", "user"),
    )
    return TokenResponse(
        access_token=jwt_token,
        expires_in_minutes=settings.jwt_expire_minutes,
        user=_serialize_user(user_doc, github_doc_update),
    )

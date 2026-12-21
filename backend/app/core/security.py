"""Security utilities: bcrypt hashing, JWT tokens, Fernet encryption, SSRF validation, prompt sanitization."""

from __future__ import annotations

import base64
import hashlib
import ipaddress
import re
import secrets
import socket
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import bcrypt
import jwt
from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings
from app.core.exceptions import (
    AuthenticationError,
    ConfigurationError,
    RateLimitError,
    ValidationError,
)


GITHUB_REPO_RE = re.compile(r"^/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$")


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt."""
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except ValueError:
        return False


def _require_jwt_secret() -> str:
    settings = get_settings()
    if not settings.is_jwt_configured:
        raise ConfigurationError(
            "JWT_SECRET is not configured or shorter than 16 characters. "
            "Set a strong random JWT_SECRET in your .env file.",
            details={"missing_env": "JWT_SECRET"},
        )
    return settings.jwt_secret


def create_access_token(
    *,
    subject: str,
    email: str,
    role: str,
    expires_minutes: int | None = None,
) -> str:
    """Create a signed JWT access token."""
    settings = get_settings()
    secret = _require_jwt_secret()
    now = datetime.now(timezone.utc)
    exp_delta = timedelta(minutes=expires_minutes or settings.jwt_expire_minutes)
    payload: dict[str, Any] = {
        "sub": subject,
        "email": email,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + exp_delta).timestamp()),
        "type": "access",
    }
    return jwt.encode(payload, secret, algorithm=settings.jwt_algorithm)


def create_oauth_state_token(user_id: str) -> str:
    """Create a short-lived signed state token for linking GitHub OAuth to a logged-in user."""
    settings = get_settings()
    secret = _require_jwt_secret()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=10)).timestamp()),
        "type": "github_oauth_state",
    }
    return jwt.encode(payload, secret, algorithm=settings.jwt_algorithm)


def create_github_login_state_token() -> str:
    """Create a short-lived signed CSRF state token for Sign in with GitHub."""
    settings = get_settings()
    secret = _require_jwt_secret()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": f"gh-login:{secrets.token_urlsafe(16)}",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=10)).timestamp()),
        "type": "github_login_state",
    }
    return jwt.encode(payload, secret, algorithm=settings.jwt_algorithm)


def decode_oauth_state(token: str) -> dict[str, Any]:
    """Decode a GitHub OAuth state token, allowing strictly link or login state types."""
    settings = get_settings()
    secret = _require_jwt_secret()
    try:
        payload = jwt.decode(token, secret, algorithms=[settings.jwt_algorithm])
    except jwt.ExpiredSignatureError as exc:
        raise AuthenticationError("OAuth state expired. Please try again.") from exc
    except jwt.InvalidTokenError as exc:
        raise AuthenticationError("Invalid OAuth state token.") from exc

    if payload.get("type") not in {"github_oauth_state", "github_login_state"}:
        raise AuthenticationError("Unexpected OAuth state token type.")
    if not payload.get("sub"):
        raise AuthenticationError("OAuth state is missing subject.")
    return payload


def decode_token(token: str, *, expected_type: str = "access") -> dict[str, Any]:
    """Decode and validate a signed JWT token."""
    settings = get_settings()
    secret = _require_jwt_secret()
    try:
        payload = jwt.decode(token, secret, algorithms=[settings.jwt_algorithm])
    except jwt.ExpiredSignatureError as exc:
        raise AuthenticationError("Authentication token has expired.") from exc
    except jwt.InvalidTokenError as exc:
        raise AuthenticationError("Invalid authentication token.") from exc

    if payload.get("type") != expected_type:
        raise AuthenticationError("Unexpected token type.")
    if not payload.get("sub"):
        raise AuthenticationError("Token is missing subject identifier.")
    return payload


def _get_fernet() -> Fernet:
    settings = get_settings()
    raw_key = settings.token_encryption_key.strip()
    if raw_key:
        try:
            return Fernet(raw_key.encode("utf-8"))
        except Exception as exc:
            raise ConfigurationError(
                "TOKEN_ENCRYPTION_KEY is invalid. Generate one with Fernet.generate_key().",
                details={"invalid_env": "TOKEN_ENCRYPTION_KEY"},
            ) from exc

    secret = _require_jwt_secret()
    digest = hashlib.sha256(f"repopilot-fernet:{secret}".encode("utf-8")).digest()
    derived = base64.urlsafe_b64encode(digest)
    return Fernet(derived)


def encrypt_secret(plaintext: str) -> str:
    """Encrypt sensitive credentials (such as GitHub OAuth tokens) for DB storage."""
    if not plaintext:
        return ""
    return _get_fernet().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str) -> str:
    """Decrypt sensitive credentials stored in MongoDB."""
    if not ciphertext:
        return ""
    try:
        return _get_fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise ConfigurationError(
            "Stored GitHub access token cannot be decrypted. Verify TOKEN_ENCRYPTION_KEY / JWT_SECRET."
        ) from exc


def validate_github_repo_url(url: str) -> tuple[str, str, str]:
    """
    Validate and normalize a GitHub repository URL with SSRF protection.

    Returns (owner, repo_name, normalized_url).
    """
    if not url or not isinstance(url, str):
        raise ValidationError("Repository URL is required.")

    cleaned = url.strip()
    if len(cleaned) > 300:
        raise ValidationError("Repository URL is too long.")

    parsed = urlparse(cleaned)
    if parsed.scheme != "https":
        raise ValidationError("Only HTTPS GitHub repository URLs are allowed.")
    if parsed.username or parsed.password:
        raise ValidationError("Repository URLs must not contain embedded credentials.")
    if parsed.query or parsed.fragment:
        raise ValidationError("Repository URLs must not contain query strings or fragments.")

    host = (parsed.hostname or "").lower()
    allowed_hosts = {h.lower() for h in get_settings().allowed_github_hosts}
    if host not in allowed_hosts:
        raise ValidationError(
            f"Unsupported host '{host}'. Only GitHub repository URLs ({', '.join(sorted(allowed_hosts))}) are allowed."
        )

    # Extra SSRF guard: ensure host is never a literal IP or private address
    try:
        ipaddress.ip_address(host)
        raise ValidationError("IP-based URLs are not permitted.")
    except ValueError:
        pass

    match = GITHUB_REPO_RE.match(parsed.path)
    if not match:
        raise ValidationError(
            "Invalid GitHub repository URL. Expected format: https://github.com/<owner>/<repository>"
        )

    owner, repo = match.group(1), match.group(2)
    if owner in {".", ".."} or repo in {".", ".."}:
        raise ValidationError("Invalid owner or repository name.")

    normalized_url = f"https://github.com/{owner}/{repo}"
    return owner, repo, normalized_url


def validate_safe_file_path(file_path: str) -> str:
    """Prevent path traversal or null-byte injection in repository file paths."""
    if not file_path or "\x00" in file_path:
        raise ValidationError("Invalid file path.")
    normalized = file_path.replace("\\", "/").lstrip("/")
    parts = normalized.split("/")
    if any(p in {"..", ""} for p in parts):
        raise ValidationError("Invalid file path traversal detected.")
    return normalized


def sanitize_untrusted_code(text: str) -> str:
    """
    Neutralize delimiter-breaking sequences in untrusted source code before
    embedding into LLM prompts to protect against prompt injection.
    """
    if not text:
        return ""
    sanitized = text.replace("\x00", "")
    sanitized = re.sub(
        r"</?\s*(?:untrusted_source_code|system|assistant|developer|instructions)\b[^>]*>",
        "[FILTERED_TAG]",
        sanitized,
        flags=re.IGNORECASE,
    )
    return sanitized


def check_public_dns(hostname: str) -> None:
    """Defense-in-depth helper verifying resolved IP is not private/loopback/link-local."""
    try:
        infos = socket.getaddrinfo(hostname, None)
    except socket.gaierror:
        return
    for info in infos:
        ip_str = info[4][0]
        ip = ipaddress.ip_address(ip_str)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
            raise ValidationError("Resolved host points to a restricted network address.")


class SlidingWindowRateLimiter:
    """Lightweight in-memory sliding-window rate limiter keyed by client/user + bucket."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, max_requests: int, window_seconds: int = 60) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        bucket = self._hits[key]
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= max_requests:
            raise RateLimitError(
                f"Rate limit exceeded ({max_requests} requests per {window_seconds}s). Please retry shortly.",
                details={"retry_after_seconds": window_seconds},
            )
        bucket.append(now)


rate_limiter = SlidingWindowRateLimiter()

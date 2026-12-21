"""GitHub REST API and OAuth integration service (tokens encrypted at rest, never returned to client)."""

from __future__ import annotations

import base64
import io
import logging
import zipfile
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlencode

import httpx

from app.config import get_settings
from app.core.exceptions import (
    ConfigurationError,
    ExternalServiceError,
    NotFoundError,
    ValidationError,
)
from app.core.security import (
    create_github_login_state_token,
    create_oauth_state_token,
    decrypt_secret,
    encrypt_secret,
    validate_github_repo_url,
)
from app.db.mongodb import get_database

logger = logging.getLogger(__name__)

GITHUB_API_BASE = "https://api.github.com"
GITHUB_OAUTH_AUTHORIZE = "https://github.com/login/oauth/authorize"
GITHUB_OAUTH_TOKEN_URL = "https://github.com/login/oauth/access_token"


def _build_headers(token: str | None = None) -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "RepoPilot-AI/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def build_oauth_authorization_url(user_id: str) -> str:
    settings = get_settings()
    if not settings.is_github_oauth_configured:
        raise ConfigurationError(
            "GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in your .env file.",
            details={"missing_env": ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"]},
        )
    state = create_oauth_state_token(user_id)
    params = {
        "client_id": settings.github_client_id,
        "redirect_uri": settings.github_oauth_redirect_uri,
        "scope": "repo read:user",
        "state": state,
    }
    return f"{GITHUB_OAUTH_AUTHORIZE}?{urlencode(params)}"


def build_login_authorization_url() -> str:
    settings = get_settings()
    if not settings.is_github_oauth_configured:
        raise ConfigurationError(
            "GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in your .env file.",
            details={"missing_env": ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"]},
        )
    state = create_github_login_state_token()
    params = {
        "client_id": settings.github_client_id,
        "redirect_uri": settings.github_oauth_redirect_uri,
        "scope": "repo read:user user:email",
        "state": state,
    }
    return f"{GITHUB_OAUTH_AUTHORIZE}?{urlencode(params)}"


async def exchange_oauth_code_for_profile(code: str) -> dict[str, Any]:
    """Exchange GitHub OAuth code for access token + verified user profile and email."""
    settings = get_settings()
    if not settings.is_github_oauth_configured:
        raise ConfigurationError("GitHub OAuth credentials are not configured.")

    async with httpx.AsyncClient(timeout=20.0) as client:
        token_resp = await client.post(
            GITHUB_OAUTH_TOKEN_URL,
            headers={"Accept": "application/json"},
            data={
                "client_id": settings.github_client_id,
                "client_secret": settings.github_client_secret,
                "code": code,
                "redirect_uri": settings.github_oauth_redirect_uri,
            },
        )
        if token_resp.status_code != 200:
            raise ExternalServiceError(
                f"GitHub OAuth token exchange failed (HTTP {token_resp.status_code})."
            )
        token_data = token_resp.json()
        access_token = token_data.get("access_token")
        if not access_token:
            error_desc = token_data.get("error_description") or token_data.get("error") or "Missing access token."
            raise ExternalServiceError(f"GitHub OAuth failed: {error_desc}")

        user_resp = await client.get(f"{GITHUB_API_BASE}/user", headers=_build_headers(access_token))
        if user_resp.status_code != 200:
            raise ExternalServiceError("Failed to fetch authenticated GitHub user profile.")
        gh_user = user_resp.json()

        email = (gh_user.get("email") or "").strip()
        if not email:
            emails_resp = await client.get(f"{GITHUB_API_BASE}/user/emails", headers=_build_headers(access_token))
            if emails_resp.status_code == 200:
                emails = emails_resp.json() or []
                primary_verified = next((e["email"] for e in emails if e.get("primary") and e.get("verified")), None)
                any_verified = next((e["email"] for e in emails if e.get("verified")), None)
                email = primary_verified or any_verified or ""
        if not email:
            # Fallback GitHub noreply address when user hides all emails
            email = f"{gh_user['id']}+{gh_user['login']}@users.noreply.github.com"

    return {
        "access_token": access_token,
        "scope": token_data.get("scope", ""),
        "github_user_id": int(gh_user["id"]),
        "github_username": gh_user["login"],
        "full_name": gh_user.get("name") or gh_user["login"],
        "email": email,
    }


async def exchange_oauth_code_and_store(*, user_id: str, code: str) -> dict[str, Any]:
    """Exchange GitHub OAuth code for access token, encrypt and store server-side only."""
    settings = get_settings()
    if not settings.is_github_oauth_configured:
        raise ConfigurationError("GitHub OAuth credentials are not configured.")

    async with httpx.AsyncClient(timeout=20.0) as client:
        token_resp = await client.post(
            GITHUB_OAUTH_TOKEN_URL,
            headers={"Accept": "application/json"},
            data={
                "client_id": settings.github_client_id,
                "client_secret": settings.github_client_secret,
                "code": code,
                "redirect_uri": settings.github_oauth_redirect_uri,
            },
        )
        if token_resp.status_code != 200:
            raise ExternalServiceError(
                f"GitHub OAuth token exchange failed (HTTP {token_resp.status_code})."
            )
        token_data = token_resp.json()
        access_token = token_data.get("access_token")
        if not access_token:
            error_desc = token_data.get("error_description") or token_data.get("error") or "Missing access token."
            raise ExternalServiceError(f"GitHub OAuth failed: {error_desc}")

        user_resp = await client.get(f"{GITHUB_API_BASE}/user", headers=_build_headers(access_token))
        if user_resp.status_code != 200:
            raise ExternalServiceError("Failed to fetch authenticated GitHub user profile.")
        gh_user = user_resp.json()

    db = get_database()
    now = datetime.now(timezone.utc)
    await db.github_tokens.update_one(
        {"user_id": user_id},
        {
            "$set": {
                "user_id": user_id,
                "encrypted_token": encrypt_secret(access_token),
                "github_username": gh_user.get("login"),
                "github_user_id": gh_user.get("id"),
                "scope": token_data.get("scope", ""),
                "updated_at": now,
            },
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )
    return {
        "connected": True,
        "github_username": gh_user.get("login"),
        "scope": token_data.get("scope", ""),
    }


async def disconnect_github_oauth(user_id: str) -> None:
    db = get_database()
    await db.github_tokens.delete_one({"user_id": user_id})


async def get_user_github_token(user_id: str, *, allow_public_fallback: bool = True) -> str | None:
    db = get_database()
    doc = await db.github_tokens.find_one({"user_id": user_id})
    if doc and doc.get("encrypted_token"):
        return decrypt_secret(doc["encrypted_token"])
    if allow_public_fallback:
        settings = get_settings()
        return settings.github_public_token.strip() or None
    return None


async def get_github_connection_status(user_id: str) -> dict[str, Any]:
    settings = get_settings()
    db = get_database()
    doc = await db.github_tokens.find_one({"user_id": user_id})
    return {
        "oauth_configured": settings.is_github_oauth_configured,
        "connected": bool(doc and doc.get("encrypted_token")),
        "github_username": doc.get("github_username") if doc else None,
        "scope": doc.get("scope") if doc else None,
    }


def _raise_for_github_status(resp: httpx.Response, context: str) -> None:
    if resp.status_code == 404:
        raise NotFoundError(
            f"{context}: Repository or resource not found on GitHub. "
            "If this is a private repository, connect GitHub OAuth first."
        )
    if resp.status_code == 401:
        raise ExternalServiceError(
            f"{context}: GitHub authentication failed. Reconnect your GitHub account.",
            status_code=401,
        )
    if resp.status_code == 403:
        remaining = resp.headers.get("X-RateLimit-Remaining")
        if remaining == "0":
            reset_ts = resp.headers.get("X-RateLimit-Reset")
            reset_hint = ""
            if reset_ts and reset_ts.isdigit():
                mins = max(1, int((int(reset_ts) - datetime.now(timezone.utc).timestamp()) / 60))
                reset_hint = f" Resets in ~{mins} min."
            raise ExternalServiceError(
                f"{context}: GitHub API rate limit reached (60 req/hr unauthenticated). "
                f"Click 'Settings → Authorize GitHub OAuth' for 5,000 req/hr or set GITHUB_PUBLIC_TOKEN.{reset_hint}",
                status_code=429,
            )
        raise ExternalServiceError(f"{context}: Access denied by GitHub API (HTTP 403).", status_code=403)
    if resp.status_code >= 400:
        raise ExternalServiceError(f"{context}: GitHub API returned HTTP {resp.status_code}.")


async def list_user_github_repos(user_id: str, *, per_page: int = 50) -> list[dict[str, Any]]:
    token = await get_user_github_token(user_id, allow_public_fallback=False)
    if not token:
        raise ConfigurationError(
            "No GitHub OAuth account connected. Connect GitHub in Settings or My Repositories to browse private repositories."
        )
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(
            f"{GITHUB_API_BASE}/user/repos",
            headers=_build_headers(token),
            params={"sort": "updated", "per_page": min(per_page, 100), "affiliation": "owner,collaborator,organization_member"},
        )
        _raise_for_github_status(resp, "List repositories")
        items = resp.json()
    return [
        {
            "full_name": r["full_name"],
            "name": r["name"],
            "owner": r["owner"]["login"],
            "html_url": r["html_url"],
            "description": r.get("description"),
            "default_branch": r.get("default_branch", "main"),
            "private": bool(r.get("private", False)),
            "language": r.get("language"),
            "stargazers_count": int(r.get("stargazers_count", 0)),
            "updated_at": r.get("updated_at"),
        }
        for r in items
    ]


async def fetch_repository_metadata(
    *,
    repo_url: str,
    token: str | None = None,
) -> dict[str, Any]:
    owner, repo, normalized_url = validate_github_repo_url(repo_url)
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(f"{GITHUB_API_BASE}/repos/{owner}/{repo}", headers=_build_headers(token))
        _raise_for_github_status(resp, f"Fetch metadata for {owner}/{repo}")
        data = resp.json()
    return {
        "github_owner": data["owner"]["login"],
        "name": data["name"],
        "full_name": data["full_name"],
        "description": data.get("description"),
        "repo_url": normalized_url,
        "default_branch": data.get("default_branch", "main"),
        "is_private": bool(data.get("private", False)),
        "stars": int(data.get("stargazers_count", 0)),
        "forks": int(data.get("forks_count", 0)),
        "size_kb": int(data.get("size", 0)),
        "primary_language": data.get("language"),
    }


async def fetch_repository_branches(
    *,
    owner: str,
    repo: str,
    token: str | None = None,
) -> list[str]:
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(
            f"{GITHUB_API_BASE}/repos/{owner}/{repo}/branches",
            headers=_build_headers(token),
            params={"per_page": 100},
        )
        _raise_for_github_status(resp, f"Fetch branches for {owner}/{repo}")
        return [b["name"] for b in resp.json()]


async def fetch_repository_tree(
    *,
    owner: str,
    repo: str,
    branch: str,
    token: str | None = None,
) -> tuple[list[dict[str, Any]], bool]:
    """Fetch recursive Git tree for a branch. Returns (tree_entries, truncated)."""
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.get(
            f"{GITHUB_API_BASE}/repos/{owner}/{repo}/git/trees/{branch}",
            headers=_build_headers(token),
            params={"recursive": "1"},
        )
        _raise_for_github_status(resp, f"Fetch tree for {owner}/{repo}@{branch}")
        payload = resp.json()
    return payload.get("tree", []), bool(payload.get("truncated", False))


async def fetch_blob_content(
    client: httpx.AsyncClient,
    *,
    owner: str,
    repo: str,
    sha: str,
    token: str | None = None,
    max_bytes: int = 512_000,
) -> str | None:
    """Fetch a Git blob by SHA, decode UTF-8 safely, skip binary/oversized files."""
    resp = await client.get(
        f"{GITHUB_API_BASE}/repos/{owner}/{repo}/git/blobs/{sha}",
        headers=_build_headers(token),
    )
    if resp.status_code == 404:
        return None
    _raise_for_github_status(resp, f"Fetch blob {sha[:8]} for {owner}/{repo}")
    data = resp.json()
    size = int(data.get("size", 0))
    if size > max_bytes:
        return None
    encoding = data.get("encoding")
    raw_content = data.get("content", "")
    if encoding == "base64":
        try:
            raw_bytes = base64.b64decode(raw_content)
        except Exception:
            return None
    else:
        raw_bytes = raw_content.encode("utf-8", errors="ignore")

    # Skip binary blobs containing null bytes
    if b"\x00" in raw_bytes[:4096]:
        return None
    try:
        return raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        try:
            return raw_bytes.decode("latin-1")
        except Exception:
            return None


async def fetch_repository_archive_files(
    *,
    owner: str,
    repo: str,
    branch: str,
    target_paths: set[str],
    token: str | None = None,
    max_file_bytes: int = 512_000,
    max_archive_bytes: int = 80_000_000,
) -> dict[str, str]:
    """
    Download a branch zipball in a single GitHub request and safely decode only requested
    source files in memory (never extracts to disk, guards against zip bombs and binary files).
    """
    if not target_paths:
        return {}

    url = f"{GITHUB_API_BASE}/repos/{owner}/{repo}/zipball/{branch}"
    chunks: list[bytes] = []
    total_read = 0

    async with httpx.AsyncClient(timeout=60.0, follow_redirects=True) as client:
        async with client.stream("GET", url, headers=_build_headers(token)) as resp:
            if resp.status_code >= 400:
                await resp.aread()
                _raise_for_github_status(resp, f"Download archive for {owner}/{repo}@{branch}")
            async for chunk in resp.aiter_bytes(chunk_size=65536):
                total_read += len(chunk)
                if total_read > max_archive_bytes:
                    raise ExternalServiceError(
                        f"Repository archive exceeds safety limit ({max_archive_bytes} bytes).",
                        status_code=413,
                    )
                chunks.append(chunk)

    raw_zip = b"".join(chunks)
    files: dict[str, str] = {}
    with zipfile.ZipFile(io.BytesIO(raw_zip)) as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            # GitHub zipballs wrap files in '<owner>-<repo>-<shortsha>/'
            if "/" not in info.filename:
                continue
            rel_path = info.filename.split("/", 1)[1]
            if rel_path not in target_paths:
                continue
            if info.file_size > max_file_bytes:
                continue
            with zf.open(info, "r") as fh:
                raw_bytes = fh.read(max_file_bytes + 1)
            if len(raw_bytes) > max_file_bytes:
                continue
            if b"\x00" in raw_bytes[:4096]:
                continue
            try:
                files[rel_path] = raw_bytes.decode("utf-8")
            except UnicodeDecodeError:
                try:
                    files[rel_path] = raw_bytes.decode("latin-1")
                except Exception:
                    continue
    return files


def validate_branch_name(branch: str) -> str:
    cleaned = branch.strip()
    if not cleaned or len(cleaned) > 120 or ".." in cleaned or cleaned.startswith("/") or " " in cleaned:
        raise ValidationError("Invalid Git branch name.")
    return cleaned

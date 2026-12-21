"""GitHub OAuth login, account linking, and private repository listing routes."""

from typing import Any
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Query
from fastapi.responses import RedirectResponse

from app.config import get_settings
from app.core.deps import check_client_rate_limit, get_current_user
from app.core.security import decode_oauth_state
from app.schemas.repository import GitHubOAuthStartResponse, GitHubRepoOption
from app.services import auth_service, github_service

router = APIRouter(prefix="/github", tags=["GitHub Integration"])


@router.get("/status")
async def github_status(user: dict[str, Any] = Depends(get_current_user)):
    return await github_service.get_github_connection_status(user["id"])


@router.get(
    "/oauth/login",
    response_model=GitHubOAuthStartResponse,
    dependencies=[Depends(check_client_rate_limit("github_oauth_login", "auth_rate_limit_per_minute"))],
)
async def start_github_login():
    """Public endpoint returning GitHub OAuth URL for Sign in / Sign up with GitHub."""
    url = github_service.build_login_authorization_url()
    return GitHubOAuthStartResponse(authorization_url=url)


@router.get("/oauth/start", response_model=GitHubOAuthStartResponse)
async def start_oauth(user: dict[str, Any] = Depends(get_current_user)):
    url = github_service.build_oauth_authorization_url(user["id"])
    return GitHubOAuthStartResponse(authorization_url=url)


@router.get("/oauth/callback")
async def oauth_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
):
    frontend = get_settings().frontend_url.rstrip("/")
    if error or not code or not state:
        params = urlencode({"github_error": error or "missing_oauth_parameters"})
        return RedirectResponse(url=f"{frontend}/login?{params}")
    state_type: str | None = None
    try:
        payload = decode_oauth_state(state)
        state_type = payload.get("type")

        if state_type == "github_login_state":
            profile = await github_service.exchange_oauth_code_for_profile(code)
            token_resp = await auth_service.login_or_register_with_github(
                github_user_id=profile["github_user_id"],
                github_username=profile["github_username"],
                full_name=profile["full_name"],
                email=profile["email"],
                access_token=profile["access_token"],
                scope=profile["scope"],
            )
            # Deliver JWT in URL hash fragment so it is never sent in Referer headers or server logs
            return RedirectResponse(url=f"{frontend}/oauth/callback#token={token_resp.access_token}")

        # Otherwise: link GitHub OAuth token to an already logged-in user
        result = await github_service.exchange_oauth_code_and_store(user_id=payload["sub"], code=code)
        params = urlencode({"github_connected": "1", "github_user": result.get("github_username") or ""})
        return RedirectResponse(url=f"{frontend}/settings?{params}")
    except Exception as exc:
        params = urlencode({"github_error": str(exc)[:200]})
        error_path = "/settings" if state_type == "github_oauth_state" else "/login"
        return RedirectResponse(url=f"{frontend}{error_path}?{params}")


@router.delete("/oauth/disconnect")
async def disconnect_oauth(user: dict[str, Any] = Depends(get_current_user)):
    await github_service.disconnect_github_oauth(user["id"])
    return {"connected": False}


@router.get("/repos", response_model=list[GitHubRepoOption])
async def list_oauth_repos(user: dict[str, Any] = Depends(get_current_user)):
    return await github_service.list_user_github_repos(user["id"])

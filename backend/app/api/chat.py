"""AI chat assistant sessions, history, and SSE streaming routes."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, Query
from sse_starlette.sse import EventSourceResponse

from app.core.deps import check_client_rate_limit, get_current_user
from app.schemas.rag import (
    ChatMessageRequest,
    ChatMessageResponse,
    ChatSessionResponse,
    CreateChatSessionRequest,
)
from app.services import chat_service

router = APIRouter(prefix="/chat", tags=["AI Assistant"])


@router.get("/suggested-questions", response_model=list[str])
async def suggested_questions(user: dict[str, Any] = Depends(get_current_user)):
    return chat_service.SUGGESTED_QUESTIONS


@router.get("/sessions", response_model=list[ChatSessionResponse])
async def list_sessions(
    repo_id: str | None = Query(default=None),
    user: dict[str, Any] = Depends(get_current_user),
):
    return await chat_service.list_sessions(user=user, repo_id=repo_id)


@router.post("/sessions", response_model=ChatSessionResponse, status_code=201)
async def create_session(payload: CreateChatSessionRequest, user: dict[str, Any] = Depends(get_current_user)):
    return await chat_service.create_session(repo_id=payload.repo_id, user=user, title=payload.title)


@router.get("/sessions/{session_id}/messages", response_model=list[ChatMessageResponse])
async def get_messages(session_id: str, user: dict[str, Any] = Depends(get_current_user)):
    return await chat_service.get_session_messages(session_id=session_id, user=user)


@router.delete("/sessions/{session_id}/messages")
async def clear_messages(session_id: str, user: dict[str, Any] = Depends(get_current_user)):
    await chat_service.clear_session_messages(session_id=session_id, user=user)
    return {"cleared": True}


@router.delete("/sessions/{session_id}")
async def delete_session(session_id: str, user: dict[str, Any] = Depends(get_current_user)):
    await chat_service.delete_session(session_id=session_id, user=user)
    return {"deleted": True}


@router.post(
    "/sessions/{session_id}/messages",
    response_model=ChatMessageResponse,
    dependencies=[Depends(check_client_rate_limit("chat_send", "chat_rate_limit_per_minute"))],
)
async def send_message(
    session_id: str,
    payload: ChatMessageRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    return await chat_service.send_message(
        session_id=session_id,
        user=user,
        question=payload.question,
        top_k=payload.top_k,
        language_filter=payload.language_filter,
        file_path_filter=payload.file_path_filter,
        use_reranking=payload.use_reranking,
        search_mode=payload.search_mode,
    )


@router.post(
    "/sessions/{session_id}/messages/stream",
    dependencies=[Depends(check_client_rate_limit("chat_stream", "chat_rate_limit_per_minute"))],
)
async def stream_message(
    session_id: str,
    payload: ChatMessageRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    async def event_generator():
        try:
            async for evt in chat_service.stream_message(
                session_id=session_id,
                user=user,
                question=payload.question,
                top_k=payload.top_k,
                language_filter=payload.language_filter,
                file_path_filter=payload.file_path_filter,
                use_reranking=payload.use_reranking,
                search_mode=payload.search_mode,
            ):
                yield {"event": evt["event"], "data": json.dumps(evt["data"])}
        except Exception as exc:
            err_msg = getattr(exc, "message", None) or str(exc)
            err_code = getattr(exc, "error_code", "error")
            yield {"event": "error", "data": json.dumps({"message": err_msg, "code": err_code})}

    return EventSourceResponse(event_generator())

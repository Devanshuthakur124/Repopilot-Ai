"""Repository-scoped chat session and message persistence service."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, AsyncIterator

from bson import ObjectId

from app.core.exceptions import AuthorizationError, NotFoundError
from app.db.mongodb import get_database
from app.schemas.rag import (
    ChatMessageResponse,
    ChatSessionResponse,
    RetrievalMetadata,
    SourceCitation,
)
from app.services import rag_service
from app.services.repository_service import get_authorized_repo_doc

SUGGESTED_QUESTIONS = [
    "Explain the complete architecture of this repository.",
    "How does authentication work?",
    "Explain the backend request lifecycle.",
    "Where is the database connection established?",
    "Find all API endpoints.",
    "Which functions interact with MongoDB?",
    "Explain the relationship between frontend and backend.",
    "Identify important dependencies.",
    "Where should I modify the code to implement a new feature?",
    "Identify potential code duplication.",
    "Summarize the repository structure.",
]


def _serialize_session(doc: dict[str, Any]) -> ChatSessionResponse:
    return ChatSessionResponse(
        id=str(doc["_id"]),
        repo_id=doc["repo_id"],
        title=doc["title"],
        message_count=int(doc.get("message_count", 0)),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


def _serialize_message(doc: dict[str, Any]) -> ChatMessageResponse:
    meta_raw = doc.get("retrieval_meta")
    return ChatMessageResponse(
        id=str(doc["_id"]),
        session_id=doc["session_id"],
        repo_id=doc["repo_id"],
        role=doc["role"],
        content=doc["content"],
        citations=[SourceCitation(**c) for c in doc.get("citations", [])],
        retrieval_meta=RetrievalMetadata(**meta_raw) if meta_raw else None,
        created_at=doc["created_at"],
    )


async def get_authorized_session(session_id: str, user: dict[str, Any]) -> dict[str, Any]:
    if not ObjectId.is_valid(session_id):
        raise NotFoundError("Chat session not found.")
    db = get_database()
    doc = await db.chat_sessions.find_one({"_id": ObjectId(session_id)})
    if not doc:
        raise NotFoundError("Chat session not found.")
    if doc["owner_id"] != user["id"] and user.get("role") != "admin":
        raise AuthorizationError("You do not have access to this chat session.")
    return doc


async def create_session(*, repo_id: str, user: dict[str, Any], title: str | None = None) -> ChatSessionResponse:
    repo_doc = await get_authorized_repo_doc(repo_id, user)
    db = get_database()
    now = datetime.now(timezone.utc)
    doc = {
        "repo_id": repo_id,
        "owner_id": user["id"],
        "title": (title or f"Chat on {repo_doc['name']}").strip()[:120],
        "message_count": 0,
        "created_at": now,
        "updated_at": now,
    }
    res = await db.chat_sessions.insert_one(doc)
    doc["_id"] = res.inserted_id
    return _serialize_session(doc)


async def list_sessions(*, user: dict[str, Any], repo_id: str | None = None) -> list[ChatSessionResponse]:
    db = get_database()
    query: dict[str, Any] = {} if user.get("role") == "admin" else {"owner_id": user["id"]}
    if repo_id:
        await get_authorized_repo_doc(repo_id, user)
        query["repo_id"] = repo_id
    docs = await db.chat_sessions.find(query).sort("updated_at", -1).to_list(length=100)
    return [_serialize_session(d) for d in docs]


async def get_session_messages(*, session_id: str, user: dict[str, Any]) -> list[ChatMessageResponse]:
    await get_authorized_session(session_id, user)
    db = get_database()
    docs = await db.chat_messages.find({"session_id": session_id}).sort("created_at", 1).to_list(length=500)
    return [_serialize_message(d) for d in docs]


async def clear_session_messages(*, session_id: str, user: dict[str, Any]) -> None:
    session = await get_authorized_session(session_id, user)
    db = get_database()
    await db.chat_messages.delete_many({"session_id": session_id})
    await db.chat_sessions.update_one(
        {"_id": session["_id"]},
        {"$set": {"message_count": 0, "updated_at": datetime.now(timezone.utc)}},
    )


async def delete_session(*, session_id: str, user: dict[str, Any]) -> None:
    session = await get_authorized_session(session_id, user)
    db = get_database()
    await db.chat_messages.delete_many({"session_id": session_id})
    await db.chat_sessions.delete_one({"_id": session["_id"]})


async def _load_history(session_id: str) -> list[dict[str, str]]:
    db = get_database()
    docs = await db.chat_messages.find({"session_id": session_id}).sort("created_at", -1).limit(8).to_list(length=8)
    docs.reverse()
    return [{"role": d["role"], "content": d["content"]} for d in docs]


async def send_message(
    *,
    session_id: str,
    user: dict[str, Any],
    question: str,
    top_k: int | None = None,
    language_filter: str | None = None,
    file_path_filter: str | None = None,
    use_reranking: bool | None = None,
    search_mode: str = "hybrid",
) -> ChatMessageResponse:
    session = await get_authorized_session(session_id, user)
    repo_doc = await get_authorized_repo_doc(session["repo_id"], user)
    history = await _load_history(session_id)

    db = get_database()
    now = datetime.now(timezone.utc)
    await db.chat_messages.insert_one({
        "session_id": session_id,
        "repo_id": session["repo_id"],
        "owner_id": user["id"],
        "role": "user",
        "content": question,
        "citations": [],
        "retrieval_meta": None,
        "created_at": now,
    })

    # Update session title on first user message
    if session.get("message_count", 0) == 0:
        await db.chat_sessions.update_one(
            {"_id": session["_id"]},
            {"$set": {"title": question.strip()[:80]}},
        )

    answer_text, citations, meta = await rag_service.answer_question(
        repo_doc=repo_doc,
        question=question,
        history=history,
        top_k=top_k,
        language_filter=language_filter,
        file_path_filter=file_path_filter,
        search_mode=search_mode,
        use_reranking=use_reranking,
    )

    reply_now = datetime.now(timezone.utc)
    assistant_doc = {
        "session_id": session_id,
        "repo_id": session["repo_id"],
        "owner_id": user["id"],
        "role": "assistant",
        "content": answer_text,
        "citations": [c.model_dump() for c in citations],
        "retrieval_meta": meta.model_dump(),
        "created_at": reply_now,
    }
    res = await db.chat_messages.insert_one(assistant_doc)
    assistant_doc["_id"] = res.inserted_id

    await db.chat_sessions.update_one(
        {"_id": session["_id"]},
        {"$inc": {"message_count": 2}, "$set": {"updated_at": reply_now}},
    )
    return _serialize_message(assistant_doc)


async def stream_message(
    *,
    session_id: str,
    user: dict[str, Any],
    question: str,
    top_k: int | None = None,
    language_filter: str | None = None,
    file_path_filter: str | None = None,
    use_reranking: bool | None = None,
    search_mode: str = "hybrid",
) -> AsyncIterator[dict[str, Any]]:
    session = await get_authorized_session(session_id, user)
    repo_doc = await get_authorized_repo_doc(session["repo_id"], user)
    history = await _load_history(session_id)

    db = get_database()
    now = datetime.now(timezone.utc)
    await db.chat_messages.insert_one({
        "session_id": session_id,
        "repo_id": session["repo_id"],
        "owner_id": user["id"],
        "role": "user",
        "content": question,
        "citations": [],
        "retrieval_meta": None,
        "created_at": now,
    })
    if session.get("message_count", 0) == 0:
        await db.chat_sessions.update_one(
            {"_id": session["_id"]},
            {"$set": {"title": question.strip()[:80], "updated_at": now}},
        )

    final_content = ""
    final_citations: list[dict[str, Any]] = []
    final_meta: dict[str, Any] | None = None

    async for evt in rag_service.stream_answer(
        repo_doc=repo_doc,
        question=question,
        history=history,
        top_k=top_k,
        language_filter=language_filter,
        file_path_filter=file_path_filter,
        search_mode=search_mode,
        use_reranking=use_reranking,
    ):
        if evt["event"] == "complete":
            final_content = evt["data"]["content"]
            final_citations = evt["data"]["citations"]
            final_meta = evt["data"]["retrieval_meta"]
            reply_now = datetime.now(timezone.utc)
            assistant_doc = {
                "session_id": session_id,
                "repo_id": session["repo_id"],
                "owner_id": user["id"],
                "role": "assistant",
                "content": final_content,
                "citations": final_citations,
                "retrieval_meta": final_meta,
                "created_at": reply_now,
            }
            res = await db.chat_messages.insert_one(assistant_doc)
            await db.chat_sessions.update_one(
                {"_id": session["_id"]},
                {"$inc": {"message_count": 2}, "$set": {"updated_at": reply_now}},
            )
            yield {
                "event": "done",
                "data": {
                    "message_id": str(res.inserted_id),
                    "citations": final_citations,
                    "retrieval_meta": final_meta,
                },
            }
        else:
            yield evt

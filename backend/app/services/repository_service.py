"""Repository CRUD, authorization isolation, file tree builder, and safe deletion service."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from app.core.exceptions import AuthorizationError, ConflictError, NotFoundError
from app.core.security import validate_github_repo_url, validate_safe_file_path
from app.db.mongodb import get_database
from app.schemas.repository import (
    FileTreeNode,
    IndexingJobResponse,
    RepoFileDetailResponse,
    RepoFileSummary,
    RepositoryResponse,
    RepositoryStats,
    SymbolItem,
)
from app.services import github_service
from app.services.ingestion_service import run_ingestion_job
from app.services.vector_store_service import vector_store_service

# Keep strong references to running background indexing tasks so GC never drops them.
_active_tasks: dict[str, asyncio.Task[None]] = {}


def serialize_repository(doc: dict[str, Any]) -> RepositoryResponse:
    stats_raw = doc.get("stats") or {}
    return RepositoryResponse(
        id=str(doc["_id"]),
        owner_id=doc["owner_id"],
        github_owner=doc["github_owner"],
        name=doc["name"],
        full_name=doc["full_name"],
        description=doc.get("description"),
        repo_url=doc["repo_url"],
        default_branch=doc["default_branch"],
        selected_branch=doc.get("selected_branch", doc["default_branch"]),
        is_private=bool(doc.get("is_private", False)),
        stars=int(doc.get("stars", 0)),
        forks=int(doc.get("forks", 0)),
        status=doc.get("status", "pending"),
        progress_percent=int(doc.get("progress_percent", 0)),
        current_stage=doc.get("current_stage", "Ready to index"),
        error_message=doc.get("error_message"),
        stats=RepositoryStats(**stats_raw),
        last_indexed_at=doc.get("last_indexed_at"),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


def serialize_job(doc: dict[str, Any]) -> IndexingJobResponse:
    return IndexingJobResponse(
        id=str(doc["_id"]),
        repo_id=doc["repo_id"],
        status=doc["status"],
        mode=doc.get("mode", "full"),
        progress_percent=int(doc.get("progress_percent", 0)),
        stage=doc.get("stage", ""),
        files_discovered=int(doc.get("files_discovered", 0)),
        files_processed=int(doc.get("files_processed", 0)),
        files_added=int(doc.get("files_added", 0)),
        files_modified=int(doc.get("files_modified", 0)),
        files_deleted=int(doc.get("files_deleted", 0)),
        files_skipped=int(doc.get("files_skipped", 0)),
        chunks_created=int(doc.get("chunks_created", 0)),
        embeddings_stored=int(doc.get("embeddings_stored", 0)),
        error_message=doc.get("error_message"),
        started_at=doc["started_at"],
        finished_at=doc.get("finished_at"),
        duration_seconds=doc.get("duration_seconds"),
    )


async def get_authorized_repo_doc(repo_id: str, user: dict[str, Any]) -> dict[str, Any]:
    if not ObjectId.is_valid(repo_id):
        raise NotFoundError("Repository not found.")
    db = get_database()
    doc = await db.repositories.find_one({"_id": ObjectId(repo_id)})
    if not doc:
        raise NotFoundError("Repository not found.")
    if doc["owner_id"] != user["id"] and user.get("role") != "admin":
        raise AuthorizationError("You do not have access to this repository.")
    return doc


async def list_repositories(user: dict[str, Any]) -> list[RepositoryResponse]:
    db = get_database()
    query = {} if user.get("role") == "admin" else {"owner_id": user["id"]}
    docs = await db.repositories.find(query).sort("updated_at", -1).to_list(length=200)
    return [serialize_repository(d) for d in docs]


def trigger_background_indexing(*, repo_id: str, owner_id: str, incremental: bool = True, branch: str | None = None) -> None:
    existing = _active_tasks.get(repo_id)
    if existing and not existing.done():
        raise ConflictError("An indexing job is already running for this repository.")

    task = asyncio.create_task(
        run_ingestion_job(repo_id=repo_id, owner_id=owner_id, incremental=incremental, branch=branch)
    )
    _active_tasks[repo_id] = task

    def _cleanup(_t: asyncio.Task[None]) -> None:
        if _active_tasks.get(repo_id) is _t:
            _active_tasks.pop(repo_id, None)

    task.add_done_callback(_cleanup)


async def connect_repository(
    *,
    user: dict[str, Any],
    repo_url: str,
    branch: str | None = None,
    use_github_oauth: bool = False,
    auto_index: bool = True,
) -> RepositoryResponse:
    validate_github_repo_url(repo_url)
    token = await github_service.get_user_github_token(
        user["id"],
        allow_public_fallback=not use_github_oauth,
    )
    meta = await github_service.fetch_repository_metadata(repo_url=repo_url, token=token)
    selected_branch = github_service.validate_branch_name(branch) if branch else meta["default_branch"]

    # Confirm branch exists if explicitly provided
    if branch:
        branches = await github_service.fetch_repository_branches(
            owner=meta["github_owner"], repo=meta["name"], token=token
        )
        if branches and selected_branch not in branches:
            raise NotFoundError(f"Branch '{selected_branch}' does not exist in {meta['full_name']}.")

    db = get_database()
    now = datetime.now(timezone.utc)
    doc = {
        "owner_id": user["id"],
        "github_owner": meta["github_owner"],
        "name": meta["name"],
        "full_name": meta["full_name"],
        "description": meta["description"],
        "repo_url": meta["repo_url"],
        "default_branch": meta["default_branch"],
        "selected_branch": selected_branch,
        "is_private": meta["is_private"],
        "stars": meta["stars"],
        "forks": meta["forks"],
        "status": "queued" if auto_index else "pending",
        "progress_percent": 0,
        "current_stage": "Queued for initial indexing" if auto_index else "Connected (not indexed yet)",
        "error_message": None,
        "stats": RepositoryStats().model_dump(),
        "last_indexed_at": None,
        "created_at": now,
        "updated_at": now,
    }
    try:
        res = await db.repositories.insert_one(doc)
    except DuplicateKeyError as exc:
        raise ConflictError(f"Repository '{meta['full_name']}' is already connected to your account.") from exc

    doc["_id"] = res.inserted_id
    repo_id = str(res.inserted_id)

    if auto_index:
        trigger_background_indexing(repo_id=repo_id, owner_id=user["id"], incremental=False, branch=selected_branch)

    return serialize_repository(doc)


async def get_repository_branches(repo_id: str, user: dict[str, Any]) -> list[str]:
    doc = await get_authorized_repo_doc(repo_id, user)
    token = await github_service.get_user_github_token(doc["owner_id"], allow_public_fallback=True)
    return await github_service.fetch_repository_branches(
        owner=doc["github_owner"],
        repo=doc["name"],
        token=token,
    )


async def reindex_repository(
    *,
    repo_id: str,
    user: dict[str, Any],
    incremental: bool = True,
    branch: str | None = None,
) -> RepositoryResponse:
    doc = await get_authorized_repo_doc(repo_id, user)
    selected_branch = github_service.validate_branch_name(branch) if branch else doc["selected_branch"]
    db = get_database()
    await db.repositories.update_one(
        {"_id": doc["_id"]},
        {
            "$set": {
                "selected_branch": selected_branch,
                "status": "queued",
                "progress_percent": 0,
                "current_stage": f"Queued for {'incremental' if incremental else 'full'} re-indexing",
                "error_message": None,
                "updated_at": datetime.now(timezone.utc),
            }
        },
    )
    trigger_background_indexing(
        repo_id=repo_id,
        owner_id=doc["owner_id"],
        incremental=incremental,
        branch=selected_branch,
    )
    updated = await db.repositories.find_one({"_id": doc["_id"]})
    assert updated is not None
    return serialize_repository(updated)


async def delete_repository(repo_id: str, user: dict[str, Any]) -> dict[str, Any]:
    doc = await get_authorized_repo_doc(repo_id, user)
    active = _active_tasks.get(repo_id)
    if active and not active.done():
        active.cancel()

    db = get_database()
    # Delete vectors from configured vector store first for strict cleanup
    await vector_store_service.delete_repo_vectors(repo_id=repo_id, owner_id=doc["owner_id"])

    await db.code_chunks.delete_many({"repo_id": repo_id})
    await db.repo_files.delete_many({"repo_id": repo_id})
    await db.indexing_jobs.delete_many({"repo_id": repo_id})
    await db.chat_messages.delete_many({"repo_id": repo_id})
    await db.chat_sessions.delete_many({"repo_id": repo_id})
    await db.retrieval_logs.delete_many({"repo_id": repo_id})
    await db.repo_graphs.delete_many({"repo_id": repo_id})
    await db.summaries.delete_many({"repo_id": repo_id})
    await db.evaluation_runs.delete_many({"repo_id": repo_id})
    await db.repositories.delete_one({"_id": doc["_id"]})

    return {"deleted": True, "repo_id": repo_id, "full_name": doc["full_name"]}


async def list_indexing_jobs(repo_id: str, user: dict[str, Any], limit: int = 20) -> list[IndexingJobResponse]:
    await get_authorized_repo_doc(repo_id, user)
    db = get_database()
    docs = await db.indexing_jobs.find({"repo_id": repo_id}).sort("started_at", -1).to_list(length=limit)
    return [serialize_job(d) for d in docs]


async def get_file_tree(repo_id: str, user: dict[str, Any], search: str | None = None) -> list[FileTreeNode]:
    await get_authorized_repo_doc(repo_id, user)
    db = get_database()
    query: dict[str, Any] = {"repo_id": repo_id}
    if search and search.strip():
        escaped = search.strip()
        query["path"] = {"$regex": escaped, "$options": "i"}

    docs = await db.repo_files.find(
        query,
        {"path": 1, "language": 1, "indexing_status": 1, "size_bytes": 1, "_id": 0},
    ).sort("path", 1).to_list(length=3000)

    root: dict[str, Any] = {}
    for d in docs:
        parts = d["path"].split("/")
        cursor = root
        current_path_parts: list[str] = []
        for idx, part in enumerate(parts):
            current_path_parts.append(part)
            is_file = idx == len(parts) - 1
            if part not in cursor:
                cursor[part] = {
                    "__meta__": {
                        "name": part,
                        "path": "/".join(current_path_parts),
                        "type": "file" if is_file else "dir",
                        "language": d.get("language") if is_file else None,
                        "indexing_status": d.get("indexing_status") if is_file else None,
                        "size_bytes": d.get("size_bytes") if is_file else None,
                    },
                    "__children__": {},
                }
            cursor = cursor[part]["__children__"]

    def _convert(node_map: dict[str, Any]) -> list[FileTreeNode]:
        items: list[FileTreeNode] = []
        for _, entry in sorted(node_map.items(), key=lambda kv: (0 if kv[1]["__meta__"]["type"] == "dir" else 1, kv[0].lower())):
            meta = entry["__meta__"]
            items.append(
                FileTreeNode(
                    name=meta["name"],
                    path=meta["path"],
                    type=meta["type"],
                    language=meta["language"],
                    indexing_status=meta["indexing_status"],
                    size_bytes=meta["size_bytes"],
                    children=_convert(entry["__children__"]) if meta["type"] == "dir" else [],
                )
            )
        return items

    return _convert(root)


async def list_repo_files(repo_id: str, user: dict[str, Any], status_filter: str | None = None) -> list[RepoFileSummary]:
    await get_authorized_repo_doc(repo_id, user)
    db = get_database()
    query: dict[str, Any] = {"repo_id": repo_id}
    if status_filter:
        query["indexing_status"] = status_filter
    docs = await db.repo_files.find(
        query,
        {"content": 0, "symbols": 0, "imports": 0},
    ).sort("path", 1).to_list(length=3000)
    return [
        RepoFileSummary(
            path=d["path"],
            language=d.get("language", "text"),
            size_bytes=int(d.get("size_bytes", 0)),
            line_count=int(d.get("line_count", 0)),
            sha=d.get("sha", ""),
            indexing_status=d.get("indexing_status", "pending"),
            skip_reason=d.get("skip_reason"),
            chunk_count=int(d.get("chunk_count", 0)),
            symbol_count=int(d.get("symbol_count", 0)),
            imports_count=int(d.get("imports_count", 0)),
        )
        for d in docs
    ]


async def get_repo_file_detail(repo_id: str, user: dict[str, Any], file_path: str) -> RepoFileDetailResponse:
    await get_authorized_repo_doc(repo_id, user)
    safe_path = validate_safe_file_path(file_path)
    db = get_database()
    doc = await db.repo_files.find_one({"repo_id": repo_id, "path": safe_path})
    if not doc:
        raise NotFoundError(f"File '{safe_path}' not found in repository.")
    summary_doc = await db.summaries.find_one(
        {"repo_id": repo_id, "target_type": "file", "target_key": safe_path}
    )
    return RepoFileDetailResponse(
        repo_id=repo_id,
        path=doc["path"],
        language=doc.get("language", "text"),
        size_bytes=int(doc.get("size_bytes", 0)),
        line_count=int(doc.get("line_count", 0)),
        sha=doc.get("sha", ""),
        indexing_status=doc.get("indexing_status", "pending"),
        skip_reason=doc.get("skip_reason"),
        chunk_count=int(doc.get("chunk_count", 0)),
        symbol_count=int(doc.get("symbol_count", 0)),
        imports_count=int(doc.get("imports_count", 0)),
        content=doc.get("content", ""),
        symbols=[SymbolItem(**s) for s in doc.get("symbols", [])],
        imports=doc.get("imports", []),
        ai_summary=summary_doc.get("summary") if summary_doc else None,
    )

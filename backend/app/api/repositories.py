"""Repository management, explorer, indexing SSE stream, search, graph, summary, compare, and eval routes."""

from __future__ import annotations

import asyncio
import json
from typing import Any

from fastapi import APIRouter, Depends, Query
from sse_starlette.sse import EventSourceResponse

from app.core.deps import get_current_user
from app.schemas.rag import (
    CompareRepositoriesRequest,
    CompareRepositoriesResponse,
    EvaluationRunResponse,
    RunEvaluationRequest,
    SearchRequest,
    SearchResponse,
)
from app.schemas.repository import (
    ConnectRepositoryRequest,
    DependencyGraphResponse,
    FileTreeNode,
    GenerateSummaryRequest,
    IndexingJobResponse,
    ReindexRepositoryRequest,
    RepoFileDetailResponse,
    RepoFileSummary,
    RepositoryResponse,
    SummaryResponse,
)
from app.services import (
    comparison_service,
    evaluation_service,
    graph_service,
    rag_service,
    repository_service,
    summary_service,
)
from app.services.progress_bus import progress_bus

router = APIRouter(prefix="/repositories", tags=["Repositories"])


@router.get("", response_model=list[RepositoryResponse])
async def list_repos(user: dict[str, Any] = Depends(get_current_user)):
    return await repository_service.list_repositories(user)


@router.post("", response_model=RepositoryResponse, status_code=201)
async def connect_repo(payload: ConnectRepositoryRequest, user: dict[str, Any] = Depends(get_current_user)):
    return await repository_service.connect_repository(
        user=user,
        repo_url=payload.repo_url,
        branch=payload.branch,
        use_github_oauth=payload.use_github_oauth,
        auto_index=payload.auto_index,
    )


@router.post("/compare", response_model=CompareRepositoriesResponse)
async def compare_repos(payload: CompareRepositoriesRequest, user: dict[str, Any] = Depends(get_current_user)):
    repo_a = await repository_service.get_authorized_repo_doc(payload.repo_id_a, user)
    repo_b = await repository_service.get_authorized_repo_doc(payload.repo_id_b, user)
    return await comparison_service.compare_repositories(
        repo_a_doc=repo_a,
        repo_b_doc=repo_b,
        include_ai_analysis=payload.include_ai_analysis,
    )


@router.get("/{repo_id}", response_model=RepositoryResponse)
async def get_repo(repo_id: str, user: dict[str, Any] = Depends(get_current_user)):
    doc = await repository_service.get_authorized_repo_doc(repo_id, user)
    return repository_service.serialize_repository(doc)


@router.get("/{repo_id}/branches", response_model=list[str])
async def get_branches(repo_id: str, user: dict[str, Any] = Depends(get_current_user)):
    return await repository_service.get_repository_branches(repo_id, user)


@router.post("/{repo_id}/reindex", response_model=RepositoryResponse)
async def reindex_repo(
    repo_id: str,
    payload: ReindexRepositoryRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    return await repository_service.reindex_repository(
        repo_id=repo_id,
        user=user,
        incremental=payload.incremental,
        branch=payload.branch,
    )


@router.delete("/{repo_id}")
async def delete_repo(repo_id: str, user: dict[str, Any] = Depends(get_current_user)):
    return await repository_service.delete_repository(repo_id, user)


@router.get("/{repo_id}/jobs", response_model=list[IndexingJobResponse])
async def list_jobs(repo_id: str, user: dict[str, Any] = Depends(get_current_user)):
    return await repository_service.list_indexing_jobs(repo_id, user)


@router.get("/{repo_id}/progress/stream")
async def stream_progress(repo_id: str, user: dict[str, Any] = Depends(get_current_user)):
    doc = await repository_service.get_authorized_repo_doc(repo_id, user)
    queue = progress_bus.subscribe(repo_id)

    async def event_generator():
        try:
            # Emit current persisted snapshot immediately so late subscribers see real state
            initial = {
                "repo_id": repo_id,
                "status": doc.get("status", "pending"),
                "progress_percent": int(doc.get("progress_percent", 0)),
                "stage": doc.get("current_stage", ""),
                "error_message": doc.get("error_message"),
            }
            yield {"event": "progress", "data": json.dumps(initial)}
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield {"event": "progress", "data": json.dumps(msg)}
                    if msg.get("status") in {"completed", "failed"}:
                        break
                except asyncio.TimeoutError:
                    yield {"event": "heartbeat", "data": "{}"}
        finally:
            progress_bus.unsubscribe(repo_id, queue)

    return EventSourceResponse(event_generator())


@router.get("/{repo_id}/tree", response_model=list[FileTreeNode])
async def get_tree(
    repo_id: str,
    search: str | None = Query(default=None),
    user: dict[str, Any] = Depends(get_current_user),
):
    return await repository_service.get_file_tree(repo_id, user, search=search)


@router.get("/{repo_id}/files", response_model=list[RepoFileSummary])
async def list_files(
    repo_id: str,
    status: str | None = Query(default=None),
    user: dict[str, Any] = Depends(get_current_user),
):
    return await repository_service.list_repo_files(repo_id, user, status_filter=status)


@router.get("/{repo_id}/file", response_model=RepoFileDetailResponse)
async def get_file_detail(
    repo_id: str,
    path: str = Query(..., min_length=1),
    user: dict[str, Any] = Depends(get_current_user),
):
    return await repository_service.get_repo_file_detail(repo_id, user, file_path=path)


@router.get("/{repo_id}/graph", response_model=DependencyGraphResponse)
async def get_graph(repo_id: str, user: dict[str, Any] = Depends(get_current_user)):
    await repository_service.get_authorized_repo_doc(repo_id, user)
    return await graph_service.get_repo_graph(repo_id)


@router.post("/{repo_id}/search", response_model=SearchResponse)
async def hybrid_search(
    repo_id: str,
    payload: SearchRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    repo_doc = await repository_service.get_authorized_repo_doc(repo_id, user)
    _, citations, meta = await rag_service.retrieve_context(
        repo_doc=repo_doc,
        question=payload.query,
        top_k=payload.top_k,
        language_filter=payload.language_filter,
        file_path_filter=payload.file_path_filter,
        search_mode=payload.search_mode,
        use_reranking=payload.use_reranking,
    )
    return SearchResponse(repo_id=repo_id, query=payload.query, results=citations, retrieval_meta=meta)


@router.post("/{repo_id}/summarize", response_model=SummaryResponse)
async def summarize(
    repo_id: str,
    payload: GenerateSummaryRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    repo_doc = await repository_service.get_authorized_repo_doc(repo_id, user)
    return await summary_service.generate_summary(
        repo_doc=repo_doc,
        target_type=payload.target_type,
        file_path=payload.file_path,
        symbol_name=payload.symbol_name,
        force_refresh=payload.force_refresh,
    )


@router.post("/{repo_id}/evaluate", response_model=EvaluationRunResponse)
async def run_eval(
    repo_id: str,
    payload: RunEvaluationRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    repo_doc = await repository_service.get_authorized_repo_doc(repo_id, user)
    return await evaluation_service.run_evaluation(
        repo_doc=repo_doc,
        owner_id=user["id"],
        dataset=payload.dataset,
        top_k=payload.top_k,
        search_mode=payload.search_mode,
        use_reranking=payload.use_reranking,
        evaluate_faithfulness=payload.evaluate_faithfulness,
    )


@router.get("/{repo_id}/evaluations", response_model=list[EvaluationRunResponse])
async def list_evals(repo_id: str, user: dict[str, Any] = Depends(get_current_user)):
    await repository_service.get_authorized_repo_doc(repo_id, user)
    return await evaluation_service.list_evaluation_runs(
        repo_id=repo_id,
        owner_id=user["id"],
        is_admin=user.get("role") == "admin",
    )

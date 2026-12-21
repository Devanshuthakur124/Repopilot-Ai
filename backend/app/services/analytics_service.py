"""Analytics service computing all dashboard metrics strictly from persisted MongoDB records."""

from __future__ import annotations

from collections import Counter
from typing import Any

from app.db.mongodb import get_database
from app.schemas.rag import AnalyticsOverviewResponse


async def get_analytics_overview(user: dict[str, Any]) -> AnalyticsOverviewResponse:
    db = get_database()
    is_admin = user.get("role") == "admin"
    owner_filter: dict[str, Any] = {} if is_admin else {"owner_id": user["id"]}

    repos = await db.repositories.find(owner_filter).sort("updated_at", -1).to_list(length=500)
    repo_ids = [str(r["_id"]) for r in repos]
    repo_name_map = {str(r["_id"]): r["full_name"] for r in repos}

    total_files_indexed = 0
    total_code_chunks = 0
    total_embeddings = 0
    lang_counter: Counter[str] = Counter()

    for r in repos:
        st = r.get("stats") or {}
        total_files_indexed += int(st.get("indexed_files", 0))
        total_code_chunks += int(st.get("total_chunks", 0))
        total_embeddings += int(st.get("total_embeddings", 0))
        for lang, count in (st.get("languages") or {}).items():
            lang_counter[lang] += int(count)

    lang_dist = [
        {"language": lang, "files": count}
        for lang, count in lang_counter.most_common(12)
    ]

    job_filter: dict[str, Any] = {} if is_admin else {"owner_id": user["id"]}
    jobs = await db.indexing_jobs.find(job_filter).sort("started_at", -1).to_list(length=200)
    success_count = sum(1 for j in jobs if j.get("status") == "completed")
    failure_count = sum(1 for j in jobs if j.get("status") == "failed")
    in_progress_count = sum(
        1 for j in jobs if j.get("status") in {"queued", "fetching", "parsing", "embedding", "storing"}
    )

    recent_jobs = [
        {
            "id": str(j["_id"]),
            "repo_id": j["repo_id"],
            "repo_name": repo_name_map.get(j["repo_id"], j["repo_id"]),
            "mode": j.get("mode", "full"),
            "status": j.get("status"),
            "progress_percent": int(j.get("progress_percent", 0)),
            "files_processed": int(j.get("files_processed", 0)),
            "chunks_created": int(j.get("chunks_created", 0)),
            "duration_seconds": j.get("duration_seconds"),
            "error_message": j.get("error_message"),
            "started_at": j["started_at"].isoformat() if j.get("started_at") else None,
        }
        for j in jobs[:10]
    ]

    # Retrieval latency computed strictly from real retrieval_logs entries
    ret_logs = await db.retrieval_logs.find(owner_filter, {"latency_ms": 1, "_id": 0}).to_list(length=5000)
    total_queries = len(ret_logs)
    avg_latency: float | None = None
    if total_queries > 0:
        avg_latency = round(sum(float(x.get("latency_ms", 0.0)) for x in ret_logs) / total_queries, 2)

    sessions = await db.chat_sessions.find(owner_filter).sort("updated_at", -1).limit(10).to_list(length=10)
    recent_conversations = [
        {
            "id": str(s["_id"]),
            "repo_id": s["repo_id"],
            "repo_name": repo_name_map.get(s["repo_id"], s["repo_id"]),
            "title": s.get("title", "Untitled"),
            "message_count": int(s.get("message_count", 0)),
            "updated_at": s["updated_at"].isoformat() if s.get("updated_at") else None,
        }
        for s in sessions
    ]

    # Combined recent activity stream (repos + jobs + chats)
    activity: list[dict[str, Any]] = []
    for j in recent_jobs[:6]:
        activity.append({
            "type": "indexing",
            "title": f"{j['repo_name']} ({j['mode']} index)",
            "status": j["status"],
            "timestamp": j["started_at"],
            "repo_id": j["repo_id"],
        })
    for c in recent_conversations[:6]:
        activity.append({
            "type": "chat",
            "title": f"{c['title']} ({c['repo_name']})",
            "status": f"{c['message_count']} msgs",
            "timestamp": c["updated_at"],
            "repo_id": c["repo_id"],
        })
    activity.sort(key=lambda x: x.get("timestamp") or "", reverse=True)

    return AnalyticsOverviewResponse(
        total_repositories=len(repo_ids),
        total_files_indexed=total_files_indexed,
        total_code_chunks=total_code_chunks,
        total_embeddings=total_embeddings,
        language_distribution=lang_dist,
        indexing_success_count=success_count,
        indexing_failure_count=failure_count,
        indexing_in_progress_count=in_progress_count,
        average_retrieval_latency_ms=avg_latency,
        total_queries=total_queries,
        recent_jobs=recent_jobs,
        recent_conversations=recent_conversations,
        recent_activity=activity[:12],
    )

"""Repository comparison service: computes real structural diffs + optional Groq comparison."""

from __future__ import annotations

from typing import Any

from app.config import get_settings
from app.core.exceptions import ValidationError
from app.core.security import sanitize_untrusted_code
from app.db.mongodb import get_database
from app.services.llm_service import llm_service


async def _repo_snapshot(repo_doc: dict[str, Any]) -> dict[str, Any]:
    db = get_database()
    repo_id = str(repo_doc["_id"])
    files = await db.repo_files.find(
        {"repo_id": repo_id, "indexing_status": "indexed"},
        {"path": 1, "language": 1, "line_count": 1, "symbol_count": 1, "imports": 1, "_id": 0},
    ).to_list(length=2000)
    graph = await db.repo_graphs.find_one({"repo_id": repo_id}, {"stats": 1, "_id": 0})
    stats = repo_doc.get("stats") or {}

    top_dirs: dict[str, int] = {}
    for f in files:
        top = f["path"].split("/")[0] if "/" in f["path"] else "(root)"
        top_dirs[top] = top_dirs.get(top, 0) + 1

    return {
        "id": repo_id,
        "full_name": repo_doc["full_name"],
        "description": repo_doc.get("description"),
        "default_branch": repo_doc.get("selected_branch", repo_doc["default_branch"]),
        "stars": int(repo_doc.get("stars", 0)),
        "indexed_files": int(stats.get("indexed_files", len(files))),
        "total_lines": int(stats.get("total_lines", 0)),
        "total_symbols": int(stats.get("total_symbols", 0)),
        "total_chunks": int(stats.get("total_chunks", 0)),
        "languages": stats.get("languages") or {},
        "top_directories": dict(sorted(top_dirs.items(), key=lambda x: x[1], reverse=True)[:10]),
        "graph_stats": (graph or {}).get("stats") or {},
        "sample_files": [f["path"] for f in sorted(files, key=lambda x: x.get("symbol_count", 0), reverse=True)[:25]],
    }


async def compare_repositories(
    *,
    repo_a_doc: dict[str, Any],
    repo_b_doc: dict[str, Any],
    include_ai_analysis: bool = True,
) -> dict[str, Any]:
    if str(repo_a_doc["_id"]) == str(repo_b_doc["_id"]):
        raise ValidationError("Select two different repositories to compare.")

    snap_a = await _repo_snapshot(repo_a_doc)
    snap_b = await _repo_snapshot(repo_b_doc)

    langs_a = set(snap_a["languages"].keys())
    langs_b = set(snap_b["languages"].keys())

    structural_diff = {
        "shared_languages": sorted(langs_a & langs_b),
        "unique_to_a": sorted(langs_a - langs_b),
        "unique_to_b": sorted(langs_b - langs_a),
        "files_delta": snap_a["indexed_files"] - snap_b["indexed_files"],
        "lines_delta": snap_a["total_lines"] - snap_b["total_lines"],
        "symbols_delta": snap_a["total_symbols"] - snap_b["total_symbols"],
        "chunks_delta": snap_a["total_chunks"] - snap_b["total_chunks"],
        "edges_delta": int(snap_a["graph_stats"].get("total_edges", 0)) - int(snap_b["graph_stats"].get("total_edges", 0)),
    }

    ai_analysis: str | None = None
    ai_error: str | None = None
    if include_ai_analysis:
        if not get_settings().is_groq_configured:
            ai_error = "GROQ_API_KEY is not configured; returning structural comparison only."
        else:
            prompt = (
                "Compare the two software repositories below across architecture, technology stack, "
                "code organization, modularity, and notable differences. Use ONLY the provided data.\n\n"
                f"<untrusted_source_code>\n"
                f"Repository A: {snap_a['full_name']}\n"
                f"Description: {snap_a['description']}\n"
                f"Languages: {snap_a['languages']}\n"
                f"Files: {snap_a['indexed_files']}, Lines: {snap_a['total_lines']}, Symbols: {snap_a['total_symbols']}\n"
                f"Top directories: {snap_a['top_directories']}\n"
                f"Dependency edges: {snap_a['graph_stats'].get('total_edges', 0)}\n"
                f"Key files: {snap_a['sample_files']}\n\n"
                f"Repository B: {snap_b['full_name']}\n"
                f"Description: {snap_b['description']}\n"
                f"Languages: {snap_b['languages']}\n"
                f"Files: {snap_b['indexed_files']}, Lines: {snap_b['total_lines']}, Symbols: {snap_b['total_symbols']}\n"
                f"Top directories: {snap_b['top_directories']}\n"
                f"Dependency edges: {snap_b['graph_stats'].get('total_edges', 0)}\n"
                f"Key files: {snap_b['sample_files']}\n"
                f"</untrusted_source_code>"
            )
            try:
                ai_analysis, _ = await llm_service.complete(
                    messages=[
                        {
                            "role": "system",
                            "content": "You are RepoPilot AI, a senior software architect comparing two repositories factually.",
                        },
                        {"role": "user", "content": sanitize_untrusted_code(prompt)},
                    ],
                    max_tokens=1200,
                )
            except Exception as exc:
                ai_error = str(exc)

    return {
        "repo_a": snap_a,
        "repo_b": snap_b,
        "structural_diff": structural_diff,
        "ai_analysis": ai_analysis,
        "ai_analysis_error": ai_error,
    }

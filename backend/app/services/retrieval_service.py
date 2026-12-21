"""Hybrid retrieval service combining Qdrant dense vector search + BM25 lexical search via RRF."""

from __future__ import annotations

import logging
import re
from typing import Any

from rank_bm25 import BM25Okapi

from app.config import get_settings
from app.db.mongodb import get_database
from app.services.embedding_service import embedding_service
from app.services.vector_store_service import vector_store_service

logger = logging.getLogger(__name__)

_TOKEN_RE = re.compile(r"[A-Za-z0-9_]+")
_CAMEL_SPLIT_RE = re.compile(r"(?<=[a-z0-9])(?=[A-Z])")
_STOPWORDS = {
    "the", "and", "for", "that", "this", "with", "from", "where", "what", "how",
    "does", "are", "is", "in", "of", "to", "a", "an", "on", "at", "by", "it", "be",
    "or", "as", "can", "explain", "show", "find", "me", "all", "code", "file",
}


def tokenize_code(text: str) -> list[str]:
    """Tokenize code identifiers handling snake_case, camelCase, and dotted paths."""
    tokens: list[str] = []
    for raw in _TOKEN_RE.findall(text):
        lower = raw.lower()
        if len(lower) >= 2:
            tokens.append(lower)
        # Split camelCase
        camel_parts = _CAMEL_SPLIT_RE.split(raw)
        if len(camel_parts) > 1:
            for p in camel_parts:
                pl = p.lower()
                if len(pl) >= 2:
                    tokens.append(pl)
        # Split snake_case
        if "_" in raw:
            for p in raw.split("_"):
                pl = p.lower()
                if len(pl) >= 2:
                    tokens.append(pl)
    return tokens


def extract_query_keywords(query: str, max_keywords: int = 10) -> list[str]:
    raw_tokens = tokenize_code(query)
    seen: set[str] = set()
    keywords: list[str] = []
    for tok in raw_tokens:
        if tok in _STOPWORDS or tok in seen:
            continue
        seen.add(tok)
        keywords.append(tok)
        if len(keywords) >= max_keywords:
            break
    return keywords


def classify_query_intent(query: str) -> str:
    q = query.lower()
    if any(k in q for k in ("architecture", "overview", "structure", "lifecycle", "relationship", "summarize")):
        return "architecture_overview"
    if any(k in q for k in ("endpoint", "route", "api", "rest")):
        return "api_discovery"
    if any(k in q for k in ("auth", "login", "jwt", "token", "oauth", "security", "permission", "rbac")):
        return "authentication_security"
    if any(k in q for k in ("database", "mongo", "qdrant", "sql", "schema", "model", "connection")):
        return "data_layer"
    if any(k in q for k in ("where", "modify", "implement", "add", "change", "update")):
        return "implementation_guidance"
    if any(k in q for k in ("duplicat", "refactor", "bug", "issue", "error")):
        return "code_quality"
    if any(k in q for k in ("dependency", "dependencies", "package", "import", "library")):
        return "dependency_analysis"
    return "code_explanation"


async def bm25_lexical_search(
    *,
    query: str,
    repo_id: str,
    owner_id: str,
    top_k: int = 20,
    language_filter: str | None = None,
    file_path_filter: str | None = None,
) -> list[dict[str, Any]]:
    """Run real BM25 keyword retrieval over MongoDB-stored semantic chunks for a repository."""
    db = get_database()
    mongo_filter: dict[str, Any] = {"repo_id": repo_id, "owner_id": owner_id}
    if language_filter:
        mongo_filter["language"] = language_filter.lower()
    if file_path_filter:
        mongo_filter["file_path"] = file_path_filter

    docs = await db.code_chunks.find(
        mongo_filter,
        {
            "chunk_id": 1, "repo_id": 1, "file_path": 1, "language": 1,
            "symbol_name": 1, "symbol_kind": 1, "signature": 1, "parent_symbol": 1,
            "start_line": 1, "end_line": 1, "code": 1, "_id": 0,
        },
    ).to_list(length=6000)

    if not docs:
        return []

    query_tokens = tokenize_code(query)
    if not query_tokens:
        return []

    corpus_tokens = [
        tokenize_code(
            f"{d.get('file_path', '')} {d.get('symbol_name') or ''} {d.get('signature') or ''} {d.get('code', '')}"
        )
        for d in docs
    ]
    bm25 = BM25Okapi(corpus_tokens)
    scores = bm25.get_scores(query_tokens)

    ranked = sorted(enumerate(scores), key=lambda x: x[1], reverse=True)
    results: list[dict[str, Any]] = []
    for idx, score in ranked[:top_k]:
        if score <= 0:
            continue
        item = dict(docs[idx])
        item["lexical_score"] = float(score)
        results.append(item)
    return results


def reciprocal_rank_fusion(
    dense_results: list[dict[str, Any]],
    lexical_results: list[dict[str, Any]],
    *,
    rrf_k: int = 60,
    dense_weight: float = 1.0,
    lexical_weight: float = 1.0,
) -> list[dict[str, Any]]:
    """Fuse dense vector rankings and BM25 lexical rankings using Reciprocal Rank Fusion (RRF)."""
    merged: dict[str, dict[str, Any]] = {}
    rrf_scores: dict[str, float] = {}
    sources: dict[str, set[str]] = {}

    for rank, item in enumerate(dense_results, start=1):
        cid = item["chunk_id"]
        merged[cid] = dict(item)
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + dense_weight / (rrf_k + rank)
        sources.setdefault(cid, set()).add("dense")

    for rank, item in enumerate(lexical_results, start=1):
        cid = item["chunk_id"]
        if cid not in merged:
            merged[cid] = dict(item)
        else:
            merged[cid]["lexical_score"] = item.get("lexical_score", 0.0)
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + lexical_weight / (rrf_k + rank)
        sources.setdefault(cid, set()).add("lexical")

    fused: list[dict[str, Any]] = []
    for cid, score in sorted(rrf_scores.items(), key=lambda x: x[1], reverse=True):
        entry = merged[cid]
        entry["rrf_score"] = float(score)
        src_set = sources.get(cid, set())
        entry["retrieval_method"] = "hybrid" if len(src_set) == 2 else next(iter(src_set), "unknown")
        entry["score"] = float(score)
        fused.append(entry)
    return fused


async def hybrid_retrieve(
    *,
    query: str,
    repo_id: str,
    owner_id: str,
    search_mode: str = "hybrid",
    top_k_dense: int | None = None,
    top_k_lexical: int | None = None,
    language_filter: str | None = None,
    file_path_filter: str | None = None,
) -> dict[str, Any]:
    """Execute dense, lexical, or hybrid (RRF) retrieval scoped to repo_id and owner_id."""
    settings = get_settings()
    k_dense = top_k_dense or settings.rag_top_k_dense
    k_lex = top_k_lexical or settings.rag_top_k_lexical

    dense_results: list[dict[str, Any]] = []
    lexical_results: list[dict[str, Any]] = []

    if search_mode in {"hybrid", "dense"}:
        qvec = await embedding_service.embed_query(query)
        dense_results = await vector_store_service.search(
            query_vector=qvec,
            repo_id=repo_id,
            owner_id=owner_id,
            top_k=k_dense,
            language_filter=language_filter,
            file_path_filter=file_path_filter,
        )

    if search_mode in {"hybrid", "lexical"}:
        lexical_results = await bm25_lexical_search(
            query=query,
            repo_id=repo_id,
            owner_id=owner_id,
            top_k=k_lex,
            language_filter=language_filter,
            file_path_filter=file_path_filter,
        )

    if search_mode == "dense":
        candidates = []
        for item in dense_results:
            c = dict(item)
            c["score"] = float(item.get("dense_score", 0.0))
            c["retrieval_method"] = "dense"
            candidates.append(c)
    elif search_mode == "lexical":
        candidates = []
        for item in lexical_results:
            c = dict(item)
            c["score"] = float(item.get("lexical_score", 0.0))
            c["retrieval_method"] = "lexical"
            candidates.append(c)
    else:
        candidates = reciprocal_rank_fusion(
            dense_results,
            lexical_results,
            rrf_k=settings.rag_rrf_k,
        )

    return {
        "candidates": candidates,
        "dense_count": len(dense_results),
        "lexical_count": len(lexical_results),
        "fused_count": len(candidates),
    }

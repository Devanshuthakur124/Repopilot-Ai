"""Unified vector store adapter supporting Qdrant ('qdrant') or persistent MongoDB Atlas vectors ('atlas')."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

import numpy as np
from pymongo.errors import OperationFailure

from app.config import get_settings
from app.db.mongodb import get_database
from app.services.chunking_service import CodeChunk
from app.services.qdrant_service import qdrant_service

logger = logging.getLogger(__name__)


def _cosine_search_sync(
    query_vector: list[float],
    docs: list[dict[str, Any]],
    top_k: int,
) -> list[dict[str, Any]]:
    if not docs or not query_vector:
        return []
    q = np.asarray(query_vector, dtype=np.float32)
    q_norm = np.linalg.norm(q)
    if q_norm > 0:
        q = q / q_norm

    scored: list[tuple[float, dict[str, Any]]] = []
    for doc in docs:
        raw_vec = doc.get("embedding")
        if not raw_vec or len(raw_vec) != len(q):
            continue
        v = np.asarray(raw_vec, dtype=np.float32)
        v_norm = np.linalg.norm(v)
        if v_norm == 0:
            continue
        score = float(np.dot(q, v / v_norm))
        scored.append((score, doc))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    results: list[dict[str, Any]] = []
    for score, d in scored[:top_k]:
        results.append({
            "chunk_id": d.get("chunk_id", ""),
            "repo_id": d.get("repo_id", ""),
            "file_path": d.get("file_path", ""),
            "language": d.get("language", "text"),
            "symbol_name": d.get("symbol_name"),
            "symbol_kind": d.get("symbol_kind"),
            "signature": d.get("signature"),
            "parent_symbol": d.get("parent_symbol"),
            "start_line": int(d.get("start_line", 1)),
            "end_line": int(d.get("end_line", 1)),
            "code": d.get("code", ""),
            "dense_score": score,
        })
    return results


class AtlasVectorService:
    """
    Persistent vector store backed by MongoDB Atlas ('vector_chunks' collection).
    - Uses native Atlas $vectorSearch when the search index exists.
    - Automatically falls back to exact NumPy cosine similarity over repository-isolated
      stored vectors if the Atlas Search index hasn't been created yet.
    """

    def __init__(self) -> None:
        self._last_search_mode: str = "atlas_ready"

    async def upsert_chunks(self, *, chunks: list[CodeChunk], vectors: list[list[float]]) -> int:
        if not chunks:
            return 0
        if len(chunks) != len(vectors):
            raise ValueError("Chunks and vectors length mismatch.")
        db = get_database()
        now = datetime.now(timezone.utc)
        seen: set[str] = set()
        inserted = 0
        for chunk, vec in zip(chunks, vectors):
            if chunk.chunk_id in seen:
                continue
            seen.add(chunk.chunk_id)
            doc = {
                "chunk_id": chunk.chunk_id,
                "repo_id": chunk.repo_id,
                "owner_id": chunk.owner_id,
                "file_path": chunk.file_path,
                "language": chunk.language,
                "symbol_name": chunk.symbol_name,
                "symbol_kind": chunk.symbol_kind,
                "signature": chunk.signature,
                "parent_symbol": chunk.parent_symbol,
                "start_line": chunk.start_line,
                "end_line": chunk.end_line,
                "content_hash": chunk.content_hash,
                "code": chunk.code,
                "embedding": vec,
                "updated_at": now,
            }
            await db.vector_chunks.update_one(
                {"repo_id": chunk.repo_id, "chunk_id": chunk.chunk_id},
                {"$set": doc},
                upsert=True,
            )
            inserted += 1
        return inserted

    async def search(
        self,
        *,
        query_vector: list[float],
        repo_id: str,
        owner_id: str,
        top_k: int = 20,
        language_filter: str | None = None,
        file_path_filter: str | None = None,
    ) -> list[dict[str, Any]]:
        db = get_database()
        settings = get_settings()

        # Build strict isolation filter
        match_filter: dict[str, Any] = {"repo_id": repo_id, "owner_id": owner_id}
        if language_filter:
            match_filter["language"] = language_filter.lower()
        if file_path_filter:
            match_filter["file_path"] = file_path_filter

        # Try native MongoDB Atlas $vectorSearch first
        try:
            pipeline: list[dict[str, Any]] = [
                {
                    "$vectorSearch": {
                        "index": settings.atlas_vector_index_name,
                        "path": "embedding",
                        "queryVector": query_vector,
                        "numCandidates": max(top_k * 10, 100),
                        "limit": top_k,
                        "filter": match_filter,
                    }
                },
                {
                    "$project": {
                        "_id": 0,
                        "chunk_id": 1,
                        "repo_id": 1,
                        "file_path": 1,
                        "language": 1,
                        "symbol_name": 1,
                        "symbol_kind": 1,
                        "signature": 1,
                        "parent_symbol": 1,
                        "start_line": 1,
                        "end_line": 1,
                        "code": 1,
                        "dense_score": {"$meta": "vectorSearchScore"},
                    }
                },
            ]
            cursor = db.vector_chunks.aggregate(pipeline)
            rows = await cursor.to_list(length=top_k)
            if rows:
                self._last_search_mode = "atlas_vector_index"
                return rows
        except OperationFailure:
            # Index not yet configured on Atlas UI — proceed with exact cosine similarity
            pass
        except Exception as exc:
            logger.debug("Atlas $vectorSearch unavailable (%s); falling back to exact cosine.", exc)

        self._last_search_mode = "atlas_exact_cosine"
        docs = await db.vector_chunks.find(
            match_filter,
            {
                "_id": 0,
                "chunk_id": 1,
                "repo_id": 1,
                "file_path": 1,
                "language": 1,
                "symbol_name": 1,
                "symbol_kind": 1,
                "signature": 1,
                "parent_symbol": 1,
                "start_line": 1,
                "end_line": 1,
                "code": 1,
                "embedding": 1,
            },
        ).to_list(length=6000)
        return await asyncio.to_thread(_cosine_search_sync, query_vector, docs, top_k)

    async def delete_file_vectors(self, *, repo_id: str, owner_id: str, file_paths: list[str]) -> None:
        if not file_paths:
            return
        db = get_database()
        await db.vector_chunks.delete_many({
            "repo_id": repo_id,
            "owner_id": owner_id,
            "file_path": {"$in": file_paths},
        })

    async def delete_repo_vectors(self, *, repo_id: str, owner_id: str) -> None:
        db = get_database()
        await db.vector_chunks.delete_many({"repo_id": repo_id, "owner_id": owner_id})

    async def count_repo_vectors(self, *, repo_id: str, owner_id: str) -> int:
        db = get_database()
        return int(await db.vector_chunks.count_documents({"repo_id": repo_id, "owner_id": owner_id}))

    async def ping(self) -> dict[str, Any]:
        settings = get_settings()
        if not settings.is_mongodb_configured:
            return {"status": "unconfigured", "provider": "atlas", "detail": "MONGODB_URI is not set."}
        try:
            db = get_database()
            total = await db.vector_chunks.count_documents({})
            return {
                "status": "ok",
                "provider": "atlas",
                "mode": self._last_search_mode,
                "total_vectors": int(total),
            }
        except Exception as exc:
            return {"status": "error", "provider": "atlas", "detail": str(exc)}


atlas_vector_service = AtlasVectorService()


class VectorStoreService:
    """Delegates vector storage operations to either Qdrant or MongoDB Atlas based on VECTOR_STORE_PROVIDER."""

    @property
    def provider(self) -> str:
        return get_settings().vector_store_provider.strip().lower() or "qdrant"

    async def upsert_chunks(self, *, chunks: list[CodeChunk], vectors: list[list[float]]) -> int:
        if self.provider == "atlas":
            return await atlas_vector_service.upsert_chunks(chunks=chunks, vectors=vectors)
        return await qdrant_service.upsert_chunks(chunks=chunks, vectors=vectors)

    async def search(
        self,
        *,
        query_vector: list[float],
        repo_id: str,
        owner_id: str,
        top_k: int = 20,
        language_filter: str | None = None,
        file_path_filter: str | None = None,
    ) -> list[dict[str, Any]]:
        if self.provider == "atlas":
            return await atlas_vector_service.search(
                query_vector=query_vector,
                repo_id=repo_id,
                owner_id=owner_id,
                top_k=top_k,
                language_filter=language_filter,
                file_path_filter=file_path_filter,
            )
        return await qdrant_service.search(
            query_vector=query_vector,
            repo_id=repo_id,
            owner_id=owner_id,
            top_k=top_k,
            language_filter=language_filter,
            file_path_filter=file_path_filter,
        )

    async def delete_file_vectors(self, *, repo_id: str, owner_id: str, file_paths: list[str]) -> None:
        if self.provider == "atlas":
            await atlas_vector_service.delete_file_vectors(repo_id=repo_id, owner_id=owner_id, file_paths=file_paths)
        else:
            await qdrant_service.delete_file_vectors(repo_id=repo_id, owner_id=owner_id, file_paths=file_paths)

    async def delete_repo_vectors(self, *, repo_id: str, owner_id: str) -> None:
        if self.provider == "atlas":
            await atlas_vector_service.delete_repo_vectors(repo_id=repo_id, owner_id=owner_id)
        else:
            await qdrant_service.delete_repo_vectors(repo_id=repo_id, owner_id=owner_id)

    async def count_repo_vectors(self, *, repo_id: str, owner_id: str) -> int:
        if self.provider == "atlas":
            return await atlas_vector_service.count_repo_vectors(repo_id=repo_id, owner_id=owner_id)
        return await asyncio.to_thread(qdrant_service.count_repo_vectors_sync, repo_id=repo_id, owner_id=owner_id)

    async def ping(self) -> dict[str, Any]:
        if self.provider == "atlas":
            return await atlas_vector_service.ping()
        res = await qdrant_service.ping()
        return {"provider": "qdrant", **res}


vector_store_service = VectorStoreService()

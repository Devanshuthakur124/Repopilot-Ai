"""Qdrant vector database service with strict repository-level and owner-level isolation."""

from __future__ import annotations

import asyncio
import logging
import threading
import uuid
from typing import Any

from qdrant_client import QdrantClient
from qdrant_client.models import (
    Distance,
    FieldCondition,
    Filter,
    MatchValue,
    PayloadSchemaType,
    PointStruct,
    VectorParams,
)

from app.config import get_settings
from app.core.exceptions import ConfigurationError, ExternalServiceError
from app.services.chunking_service import CodeChunk

logger = logging.getLogger(__name__)

CHUNK_UUID_NAMESPACE = uuid.UUID("a3f7d2c1-8e9b-4b5a-9c6d-1e2f3a4b5c6d")


def _point_id_for_chunk(chunk_id: str) -> str:
    return str(uuid.uuid5(CHUNK_UUID_NAMESPACE, chunk_id))


class QdrantService:
    """Manages Qdrant collection lifecycle, upserts, deduplication, filtering, and deletion."""

    def __init__(self) -> None:
        self._client: QdrantClient | None = None
        self._mode: str = "unconfigured"
        self._lock = threading.Lock()
        self._last_error: str | None = None

    def _get_client(self) -> QdrantClient:
        settings = get_settings()
        if not settings.is_qdrant_configured:
            raise ConfigurationError(
                "Qdrant is not configured. Set QDRANT_URL (and QDRANT_API_KEY for Qdrant Cloud) "
                "or QDRANT_LOCAL_PATH in your .env file.",
                details={"missing_env": "QDRANT_URL"},
            )

        if self._client is not None:
            return self._client

        with self._lock:
            if self._client is not None:
                return self._client
            try:
                if settings.qdrant_url.strip():
                    self._client = QdrantClient(
                        url=settings.qdrant_url.strip(),
                        api_key=settings.qdrant_api_key.strip() or None,
                        timeout=20.0,
                    )
                    self._mode = "remote"
                    logger.info("Initialized Qdrant remote client (%s).", settings.qdrant_url.strip())
                else:
                    local_path = settings.qdrant_local_path.strip()
                    self._client = QdrantClient(path=local_path)
                    self._mode = "local_disk"
                    logger.info("Initialized Qdrant local persistent storage (%s).", local_path)
                self._last_error = None
                return self._client
            except Exception as exc:
                self._last_error = str(exc)
                logger.error("Failed to initialize Qdrant client: %s", exc)
                raise ExternalServiceError(
                    f"Unable to connect to Qdrant: {exc}",
                    status_code=503,
                    error_code="qdrant_unavailable",
                ) from exc

    def reset_client(self) -> None:
        """Close and reset cached client (useful for tests or config reload)."""
        with self._lock:
            if self._client is not None:
                try:
                    self._client.close()
                except Exception:
                    pass
            self._client = None
            self._mode = "unconfigured"

    def ensure_collection_sync(self, vector_size: int) -> str:
        settings = get_settings()
        collection = settings.qdrant_collection_name
        client = self._get_client()
        try:
            collections = client.get_collections().collections
            exists = any(c.name == collection for c in collections)
            if not exists:
                client.create_collection(
                    collection_name=collection,
                    vectors_config=VectorParams(size=vector_size, distance=Distance.COSINE),
                )
                logger.info("Created Qdrant collection '%s' (dim=%d, cosine).", collection, vector_size)
            else:
                info = client.get_collection(collection)
                existing_size = info.config.params.vectors.size  # type: ignore[union-attr]
                if existing_size != vector_size:
                    raise ExternalServiceError(
                        f"Qdrant collection '{collection}' expects vector dim {existing_size}, "
                        f"but embedding model produces {vector_size}. Use a matching EMBEDDING_MODEL "
                        f"or a new QDRANT_COLLECTION_NAME.",
                        status_code=409,
                        error_code="vector_dimension_mismatch",
                    )

            # Ensure payload indexes for fast repository-isolated filtering (remote Qdrant)
            if self._mode == "remote":
                for field_name in ("repo_id", "owner_id", "language", "file_path", "symbol_kind", "content_hash"):
                    try:
                        client.create_payload_index(
                            collection_name=collection,
                            field_name=field_name,
                            field_schema=PayloadSchemaType.KEYWORD,
                        )
                    except Exception:
                        pass
            return collection
        except ExternalServiceError:
            raise
        except Exception as exc:
            raise ExternalServiceError(
                f"Failed to verify/create Qdrant collection '{collection}': {exc}",
                status_code=503,
                error_code="qdrant_error",
            ) from exc

    def upsert_chunks_sync(
        self,
        *,
        chunks: list[CodeChunk],
        vectors: list[list[float]],
        batch_size: int = 64,
    ) -> int:
        if not chunks:
            return 0
        if len(chunks) != len(vectors):
            raise ValueError("Chunks and vectors length mismatch.")

        collection = self.ensure_collection_sync(len(vectors[0]))
        client = self._get_client()

        # Duplicate detection: deduplicate within the batch by chunk_id and content_hash+location
        seen_ids: set[str] = set()
        points: list[PointStruct] = []
        for chunk, vec in zip(chunks, vectors):
            pid = _point_id_for_chunk(chunk.chunk_id)
            if pid in seen_ids:
                continue
            seen_ids.add(pid)
            payload = {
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
            }
            points.append(PointStruct(id=pid, vector=vec, payload=payload))

        try:
            for start in range(0, len(points), batch_size):
                client.upsert(collection_name=collection, points=points[start:start + batch_size], wait=True)
            return len(points)
        except Exception as exc:
            raise ExternalServiceError(f"Failed to upsert vectors into Qdrant: {exc}", status_code=503) from exc

    def search_sync(
        self,
        *,
        query_vector: list[float],
        repo_id: str,
        owner_id: str,
        top_k: int = 20,
        language_filter: str | None = None,
        file_path_filter: str | None = None,
    ) -> list[dict[str, Any]]:
        settings = get_settings()
        collection = settings.qdrant_collection_name
        client = self._get_client()

        must_conditions = [
            FieldCondition(key="repo_id", match=MatchValue(value=repo_id)),
            FieldCondition(key="owner_id", match=MatchValue(value=owner_id)),
        ]
        if language_filter:
            must_conditions.append(FieldCondition(key="language", match=MatchValue(value=language_filter.lower())))
        if file_path_filter:
            must_conditions.append(FieldCondition(key="file_path", match=MatchValue(value=file_path_filter)))

        query_filter = Filter(must=must_conditions)
        try:
            if not any(c.name == collection for c in client.get_collections().collections):
                return []
            # qdrant-client 1.12 supports query_points (replaces deprecated search)
            response = client.query_points(
                collection_name=collection,
                query=query_vector,
                query_filter=query_filter,
                limit=top_k,
                with_payload=True,
            )
            results: list[dict[str, Any]] = []
            for hit in response.points:
                payload = hit.payload or {}
                results.append({
                    "chunk_id": payload.get("chunk_id", ""),
                    "repo_id": payload.get("repo_id", repo_id),
                    "file_path": payload.get("file_path", ""),
                    "language": payload.get("language", "text"),
                    "symbol_name": payload.get("symbol_name"),
                    "symbol_kind": payload.get("symbol_kind"),
                    "signature": payload.get("signature"),
                    "parent_symbol": payload.get("parent_symbol"),
                    "start_line": int(payload.get("start_line", 1)),
                    "end_line": int(payload.get("end_line", 1)),
                    "code": payload.get("code", ""),
                    "dense_score": float(hit.score),
                })
            return results
        except Exception as exc:
            raise ExternalServiceError(f"Qdrant similarity search failed: {exc}", status_code=503) from exc

    def delete_file_vectors_sync(self, *, repo_id: str, owner_id: str, file_paths: list[str]) -> None:
        if not file_paths:
            return
        settings = get_settings()
        collection = settings.qdrant_collection_name
        client = self._get_client()
        try:
            if not any(c.name == collection for c in client.get_collections().collections):
                return
            for fp in file_paths:
                client.delete(
                    collection_name=collection,
                    points_selector=Filter(
                        must=[
                            FieldCondition(key="repo_id", match=MatchValue(value=repo_id)),
                            FieldCondition(key="owner_id", match=MatchValue(value=owner_id)),
                            FieldCondition(key="file_path", match=MatchValue(value=fp)),
                        ]
                    ),
                    wait=True,
                )
        except Exception as exc:
            logger.warning("Failed to delete Qdrant file vectors for repo=%s: %s", repo_id, exc)

    def delete_repo_vectors_sync(self, *, repo_id: str, owner_id: str) -> None:
        settings = get_settings()
        collection = settings.qdrant_collection_name
        if not settings.is_qdrant_configured:
            return
        client = self._get_client()
        try:
            if not any(c.name == collection for c in client.get_collections().collections):
                return
            client.delete(
                collection_name=collection,
                points_selector=Filter(
                    must=[
                        FieldCondition(key="repo_id", match=MatchValue(value=repo_id)),
                        FieldCondition(key="owner_id", match=MatchValue(value=owner_id)),
                    ]
                ),
                wait=True,
            )
        except Exception as exc:
            logger.warning("Failed to delete Qdrant vectors for repo=%s: %s", repo_id, exc)

    def count_repo_vectors_sync(self, *, repo_id: str, owner_id: str) -> int:
        settings = get_settings()
        collection = settings.qdrant_collection_name
        client = self._get_client()
        if not any(c.name == collection for c in client.get_collections().collections):
            return 0
        count_res = client.count(
            collection_name=collection,
            count_filter=Filter(
                must=[
                    FieldCondition(key="repo_id", match=MatchValue(value=repo_id)),
                    FieldCondition(key="owner_id", match=MatchValue(value=owner_id)),
                ]
            ),
            exact=True,
        )
        return int(count_res.count)

    async def ensure_collection(self, vector_size: int) -> str:
        return await asyncio.to_thread(self.ensure_collection_sync, vector_size)

    async def upsert_chunks(self, *, chunks: list[CodeChunk], vectors: list[list[float]]) -> int:
        return await asyncio.to_thread(self.upsert_chunks_sync, chunks=chunks, vectors=vectors)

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
        return await asyncio.to_thread(
            self.search_sync,
            query_vector=query_vector,
            repo_id=repo_id,
            owner_id=owner_id,
            top_k=top_k,
            language_filter=language_filter,
            file_path_filter=file_path_filter,
        )

    async def delete_file_vectors(self, *, repo_id: str, owner_id: str, file_paths: list[str]) -> None:
        await asyncio.to_thread(
            self.delete_file_vectors_sync, repo_id=repo_id, owner_id=owner_id, file_paths=file_paths
        )

    async def delete_repo_vectors(self, *, repo_id: str, owner_id: str) -> None:
        await asyncio.to_thread(self.delete_repo_vectors_sync, repo_id=repo_id, owner_id=owner_id)

    async def ping(self) -> dict[str, Any]:
        settings = get_settings()
        if not settings.is_qdrant_configured:
            return {"status": "unconfigured", "detail": "Set QDRANT_URL or QDRANT_LOCAL_PATH."}
        try:
            def _check():
                client = self._get_client()
                cols = [c.name for c in client.get_collections().collections]
                return {"status": "ok", "mode": self._mode, "collections": cols}

            return await asyncio.to_thread(_check)
        except Exception as exc:
            return {"status": "error", "detail": str(exc)}


qdrant_service = QdrantService()

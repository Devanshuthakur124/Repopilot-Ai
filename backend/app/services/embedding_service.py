"""Configurable embedding service supporting local Sentence Transformers or lightweight HTTP APIs (Render Free safe)."""

from __future__ import annotations

import asyncio
import logging
import threading
from typing import Sequence

import httpx
import numpy as np

from app.config import get_settings
from app.core.exceptions import ConfigurationError, ExternalServiceError

logger = logging.getLogger(__name__)


def _l2_normalize(vectors: list[list[float]]) -> list[list[float]]:
    if not vectors:
        return []
    arr = np.asarray(vectors, dtype=np.float32)
    norms = np.linalg.norm(arr, axis=1, keepdims=True)
    norms = np.where(norms == 0, 1.0, norms)
    return (arr / norms).tolist()


class EmbeddingService:
    """Supports EMBEDDING_PROVIDER='local' (PyTorch SentenceTransformers) or 'api' (OpenAI-compatible /v1/embeddings)."""

    def __init__(self) -> None:
        self._model = None
        self._model_name: str | None = None
        self._dimension: int | None = None
        self._lock = threading.Lock()

    @property
    def provider(self) -> str:
        return get_settings().embedding_provider.strip().lower() or "local"

    @property
    def model_name(self) -> str:
        return get_settings().embedding_model

    @property
    def is_loaded(self) -> bool:
        if self.provider == "api":
            return get_settings().is_embedding_api_configured
        return self._model is not None and self._model_name == self.model_name

    def _ensure_local_loaded(self):
        settings = get_settings()
        target_model = settings.embedding_model
        if self._model is not None and self._model_name == target_model:
            return self._model

        with self._lock:
            if self._model is not None and self._model_name == target_model:
                return self._model
            try:
                from sentence_transformers import SentenceTransformer

                logger.info("Loading embedding model '%s' on device '%s'...", target_model, settings.embedding_device)
                model = SentenceTransformer(target_model, device=settings.embedding_device)
                dim = model.get_sentence_embedding_dimension()
                self._model = model
                self._model_name = target_model
                self._dimension = int(dim)
                logger.info("Embedding model '%s' loaded (dim=%d).", target_model, self._dimension)
                return self._model
            except Exception as exc:
                logger.error("Failed to load embedding model '%s': %s", target_model, exc)
                raise ExternalServiceError(
                    f"Failed to load local embedding model '{target_model}'. "
                    "On memory-constrained hosts like Render Free, set EMBEDDING_PROVIDER=api.",
                    status_code=503,
                    error_code="embedding_model_unavailable",
                ) from exc

    def embed_texts_local_sync(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        settings = get_settings()
        model = self._ensure_local_loaded()
        embeddings = model.encode(
            list(texts),
            batch_size=settings.embedding_batch_size,
            show_progress_bar=False,
            normalize_embeddings=True,
            convert_to_numpy=True,
        )
        return embeddings.tolist()

    async def _embed_texts_api(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        settings = get_settings()
        if not settings.is_embedding_api_configured:
            raise ConfigurationError(
                "EMBEDDING_PROVIDER=api requires EMBEDDING_API_KEY and EMBEDDING_API_URL in your environment. "
                "Free keys work with Jina AI (https://api.jina.ai/v1/embeddings) or Hugging Face Router "
                "(https://router.huggingface.co/v1/embeddings).",
                details={"missing_env": ["EMBEDDING_API_KEY"]},
            )

        headers = {
            "Authorization": f"Bearer {settings.embedding_api_key.strip()}",
            "Content-Type": "application/json",
        }
        url = settings.embedding_api_url.strip()
        model = settings.embedding_model.strip()
        batch_size = max(1, min(settings.embedding_batch_size, 64))
        all_vectors: list[list[float]] = []

        async with httpx.AsyncClient(timeout=45.0) as client:
            for i in range(0, len(texts), batch_size):
                batch = list(texts[i:i + batch_size])
                payload: dict[str, object] = {"model": model, "input": batch}
                resp = await client.post(url, headers=headers, json=payload)
                if resp.status_code >= 400:
                    detail = resp.text[:300]
                    logger.error("Embedding API error (HTTP %s): %s", resp.status_code, detail)
                    raise ExternalServiceError(
                        f"Embedding API returned HTTP {resp.status_code}: {detail}",
                        status_code=502 if resp.status_code >= 500 else resp.status_code,
                        error_code="embedding_api_error",
                    )
                body = resp.json()
                items = body.get("data")
                if not isinstance(items, list) or len(items) != len(batch):
                    raise ExternalServiceError(
                        "Unexpected embedding API response format (expected OpenAI-compatible {'data': [{'embedding': [...]}]}).",
                        status_code=502,
                    )
                ordered = sorted(items, key=lambda x: int(x.get("index", 0)))
                vecs = [item["embedding"] for item in ordered]
                all_vectors.extend(vecs)

        normalized = _l2_normalize(all_vectors)
        if normalized:
            self._dimension = len(normalized[0])
        return normalized

    async def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        if self.provider == "api":
            return await self._embed_texts_api(texts)
        return await asyncio.to_thread(self.embed_texts_local_sync, list(texts))

    async def embed_query(self, query: str) -> list[float]:
        vectors = await self.embed_texts([query])
        return vectors[0]

    def status(self) -> dict[str, object]:
        settings = get_settings()
        if self.provider == "api":
            return {
                "provider": "api",
                "configured": settings.is_embedding_api_configured,
                "model": self.model_name,
                "api_url": settings.embedding_api_url,
                "dimension": self._dimension,
            }
        return {
            "provider": "local",
            "model": self.model_name,
            "loaded": self.is_loaded,
            "dimension": self._dimension if self.is_loaded else None,
            "device": settings.embedding_device,
        }


embedding_service = EmbeddingService()

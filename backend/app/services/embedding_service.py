"""Sentence Transformers embedding generation service (lazy loaded & configurable)."""

from __future__ import annotations

import asyncio
import logging
import threading
from typing import Sequence

from app.config import get_settings
from app.core.exceptions import ExternalServiceError

logger = logging.getLogger(__name__)


class EmbeddingService:
    """Thread-safe lazy loader for a configurable Sentence Transformers model."""

    def __init__(self) -> None:
        self._model = None
        self._model_name: str | None = None
        self._dimension: int | None = None
        self._lock = threading.Lock()

    @property
    def model_name(self) -> str:
        return get_settings().embedding_model

    @property
    def is_loaded(self) -> bool:
        return self._model is not None and self._model_name == self.model_name

    def _ensure_loaded(self):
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
                    f"Failed to load embedding model '{target_model}': {exc}",
                    status_code=503,
                    error_code="embedding_model_unavailable",
                ) from exc

    def get_dimension(self) -> int:
        if self._dimension is not None and self._model_name == self.model_name:
            return self._dimension
        self._ensure_loaded()
        assert self._dimension is not None
        return self._dimension

    def embed_texts_sync(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        settings = get_settings()
        model = self._ensure_loaded()
        embeddings = model.encode(
            list(texts),
            batch_size=settings.embedding_batch_size,
            show_progress_bar=False,
            normalize_embeddings=True,
            convert_to_numpy=True,
        )
        return embeddings.tolist()

    def embed_query_sync(self, query: str) -> list[float]:
        vectors = self.embed_texts_sync([query])
        return vectors[0]

    async def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        return await asyncio.to_thread(self.embed_texts_sync, list(texts))

    async def embed_query(self, query: str) -> list[float]:
        return await asyncio.to_thread(self.embed_query_sync, query)

    def status(self) -> dict[str, object]:
        return {
            "model": self.model_name,
            "loaded": self.is_loaded,
            "dimension": self._dimension if self.is_loaded else None,
            "device": get_settings().embedding_device,
        }


embedding_service = EmbeddingService()

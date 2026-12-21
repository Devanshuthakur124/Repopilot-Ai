"""Optional Cross-Encoder reranking service for refining hybrid-retrieved code chunks."""

from __future__ import annotations

import asyncio
import logging
import threading
from typing import Any

from app.config import get_settings

logger = logging.getLogger(__name__)


class RerankingService:
    """Reranks candidate code chunks using a configurable CrossEncoder model."""

    def __init__(self) -> None:
        self._model = None
        self._model_name: str | None = None
        self._load_failed: bool = False
        self._lock = threading.Lock()

    def _ensure_loaded(self):
        settings = get_settings()
        target = settings.reranker_model
        if self._model is not None and self._model_name == target:
            return self._model
        if self._load_failed and self._model_name == target:
            return None

        with self._lock:
            if self._model is not None and self._model_name == target:
                return self._model
            try:
                from sentence_transformers import CrossEncoder

                logger.info("Loading reranker CrossEncoder '%s'...", target)
                self._model = CrossEncoder(target, device=settings.embedding_device)
                self._model_name = target
                self._load_failed = False
                return self._model
            except Exception as exc:
                logger.warning("Reranker '%s' unavailable, continuing with RRF scores: %s", target, exc)
                self._model_name = target
                self._load_failed = True
                return None

    def _rerank_sync(self, query: str, candidates: list[dict[str, Any]], top_k: int) -> tuple[list[dict[str, Any]], str]:
        if not candidates:
            return [], "none"

        settings = get_settings()
        if not settings.enable_reranking:
            return candidates[:top_k], "disabled"

        model = self._ensure_loaded()
        if model is None:
            return candidates[:top_k], "rrf_fallback"

        pool = candidates[:min(len(candidates), max(top_k * 3, 20))]
        pairs = [
            (
                query,
                f"File: {c.get('file_path', '')} | Symbol: {c.get('symbol_name') or ''} | "
                f"{(c.get('code') or '')[:1200]}",
            )
            for c in pool
        ]
        scores = model.predict(pairs)
        reranked: list[dict[str, Any]] = []
        for item, s in zip(pool, scores):
            updated = dict(item)
            updated["rerank_score"] = float(s)
            updated["score"] = float(s)
            reranked.append(updated)
        reranked.sort(key=lambda x: x["rerank_score"], reverse=True)
        return reranked[:top_k], f"cross_encoder:{settings.reranker_model}"

    async def rerank(
        self,
        *,
        query: str,
        candidates: list[dict[str, Any]],
        top_k: int,
        enabled: bool | None = None,
    ) -> tuple[list[dict[str, Any]], str]:
        if enabled is False:
            return candidates[:top_k], "disabled"
        return await asyncio.to_thread(self._rerank_sync, query, candidates, top_k)


reranking_service = RerankingService()

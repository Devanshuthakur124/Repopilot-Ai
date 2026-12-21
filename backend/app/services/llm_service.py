"""Groq LLM inference service supporting standard and streaming token generation."""

from __future__ import annotations

import logging
from typing import AsyncIterator

from groq import AsyncGroq, GroqError

from app.config import get_settings
from app.core.exceptions import ConfigurationError, ExternalServiceError

logger = logging.getLogger(__name__)


class LLMService:
    """Thin async wrapper around the official Groq API client."""

    def _get_client(self) -> AsyncGroq:
        settings = get_settings()
        if not settings.is_groq_configured:
            raise ConfigurationError(
                "GROQ_API_KEY is not configured. Add GROQ_API_KEY to your .env file to enable AI responses.",
                details={"missing_env": "GROQ_API_KEY"},
            )
        return AsyncGroq(api_key=settings.groq_api_key.strip(), timeout=60.0)

    async def complete(
        self,
        *,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> tuple[str, str]:
        """Generate a full completion. Returns (text, model_used)."""
        settings = get_settings()
        client = self._get_client()
        chosen_model = model or settings.groq_model
        try:
            resp = await client.chat.completions.create(
                model=chosen_model,
                messages=messages,  # type: ignore[arg-type]
                temperature=settings.groq_temperature if temperature is None else temperature,
                max_tokens=settings.groq_max_tokens if max_tokens is None else max_tokens,
            )
            content = resp.choices[0].message.content or ""
            return content, chosen_model
        except GroqError as exc:
            logger.error("Groq API error (%s): %s", chosen_model, exc)
            raise ExternalServiceError(f"Groq LLM request failed: {exc}", status_code=502) from exc
        except Exception as exc:
            logger.error("Unexpected Groq error: %s", exc)
            raise ExternalServiceError(f"Unexpected LLM error: {exc}", status_code=502) from exc

    async def stream(
        self,
        *,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> AsyncIterator[str]:
        """Stream completion token chunks asynchronously."""
        settings = get_settings()
        client = self._get_client()
        chosen_model = model or settings.groq_model
        try:
            stream_resp = await client.chat.completions.create(
                model=chosen_model,
                messages=messages,  # type: ignore[arg-type]
                temperature=settings.groq_temperature if temperature is None else temperature,
                max_tokens=settings.groq_max_tokens if max_tokens is None else max_tokens,
                stream=True,
            )
            async for chunk in stream_resp:
                if chunk.choices and chunk.choices[0].delta and chunk.choices[0].delta.content:
                    yield chunk.choices[0].delta.content
        except GroqError as exc:
            logger.error("Groq streaming error (%s): %s", chosen_model, exc)
            raise ExternalServiceError(f"Groq streaming request failed: {exc}", status_code=502) from exc

    def status(self) -> dict[str, object]:
        settings = get_settings()
        return {
            "configured": settings.is_groq_configured,
            "model": settings.groq_model,
            "fast_model": settings.groq_fast_model,
        }


llm_service = LLMService()

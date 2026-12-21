"""Application configuration via Pydantic Settings."""

from functools import lru_cache
from typing import List
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed environment configuration loaded from .env and process env."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    app_name: str = "RepoPilot AI"
    environment: str = "development"
    debug: bool = False
    api_prefix: str = "/api"
    frontend_url: str = "http://localhost:5173"
    backend_url: str = "http://localhost:8000"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Authentication & Security
    jwt_secret: str = ""
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440
    token_encryption_key: str = ""

    # MongoDB
    mongodb_uri: str = ""
    mongodb_db_name: str = "repopilot"

    # Vector Store Selection: "qdrant" (default) or "atlas" (MongoDB Atlas persistent vectors)
    vector_store_provider: str = "qdrant"

    # Qdrant
    qdrant_url: str = ""
    qdrant_api_key: str = ""
    qdrant_local_path: str = ""
    qdrant_collection_name: str = "repopilot_code_chunks"
    atlas_vector_index_name: str = "repopilot_vector_index"

    # Groq LLM
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    groq_fast_model: str = "openai/gpt-oss-20b"
    groq_max_tokens: int = 4096
    groq_temperature: float = 0.15

    # Embeddings & Reranking
    # "local" uses Sentence Transformers (PyTorch); "api" uses any OpenAI-compatible /v1/embeddings API
    embedding_provider: str = "local"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    embedding_api_url: str = "https://api.jina.ai/v1/embeddings"
    embedding_api_key: str = ""
    embedding_device: str = "cpu"
    embedding_batch_size: int = 32
    enable_reranking: bool = True
    reranker_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"

    # RAG Pipeline
    rag_top_k_dense: int = 20
    rag_top_k_lexical: int = 20
    rag_top_k_final: int = 8
    rag_rrf_k: int = 60
    rag_max_context_chars: int = 24000
    rag_enable_query_rewrite: bool = True

    # GitHub Integration
    github_public_token: str = ""
    github_client_id: str = ""
    github_client_secret: str = ""
    github_oauth_redirect_uri: str = "http://localhost:8000/api/github/oauth/callback"

    # Indexing & Safety Limits
    max_file_size_bytes: int = 512_000
    max_repo_size_bytes: int = 52_428_800
    max_files_per_repo: int = 600
    max_chunk_chars: int = 2800
    min_chunk_chars: int = 80
    indexing_concurrency: int = 6

    # Rate Limiting
    rate_limit_per_minute: int = 120
    auth_rate_limit_per_minute: int = 20
    chat_rate_limit_per_minute: int = 30

    # Extra guardrails
    allowed_github_hosts: List[str] = Field(default_factory=lambda: ["github.com"])

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        if self.frontend_url and self.frontend_url.strip() not in origins:
            origins.append(self.frontend_url.strip())
        return origins

    @property
    def is_groq_configured(self) -> bool:
        return bool(self.groq_api_key and self.groq_api_key.strip())

    @property
    def is_mongodb_configured(self) -> bool:
        return bool(self.mongodb_uri and self.mongodb_uri.strip())

    @property
    def is_qdrant_configured(self) -> bool:
        return bool((self.qdrant_url and self.qdrant_url.strip()) or (self.qdrant_local_path and self.qdrant_local_path.strip()))

    @property
    def is_embedding_api_configured(self) -> bool:
        return bool(self.embedding_api_key.strip() and self.embedding_api_url.strip())

    @property
    def is_vector_store_configured(self) -> bool:
        if self.vector_store_provider.strip().lower() == "atlas":
            return self.is_mongodb_configured
        return self.is_qdrant_configured

    @property
    def is_github_oauth_configured(self) -> bool:
        return bool(self.github_client_id.strip() and self.github_client_secret.strip())

    @property
    def is_jwt_configured(self) -> bool:
        return bool(self.jwt_secret and len(self.jwt_secret.strip()) >= 16)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()

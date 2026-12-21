"""RAG chat, citations, comparison, analytics, and evaluation schemas."""

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field


class SourceCitation(BaseModel):
    chunk_id: str
    file_path: str
    language: str
    symbol_name: str | None = None
    symbol_kind: str | None = None
    start_line: int
    end_line: int
    score: float
    retrieval_method: str
    snippet: str


class RetrievalMetadata(BaseModel):
    intent: str
    original_query: str
    rewritten_query: str | None = None
    keywords: list[str] = Field(default_factory=list)
    dense_candidates: int = 0
    lexical_candidates: int = 0
    fused_candidates: int = 0
    reranker_used: str = "none"
    latency_ms: float = 0.0
    llm_model: str = ""
    total_chunks_passed: int = 0


class CreateChatSessionRequest(BaseModel):
    repo_id: str
    title: str | None = Field(default=None, max_length=120)


class ChatSessionResponse(BaseModel):
    id: str
    repo_id: str
    title: str
    message_count: int = 0
    created_at: datetime
    updated_at: datetime


class ChatMessageRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=2000)
    top_k: int | None = Field(default=None, ge=1, le=20)
    language_filter: str | None = None
    file_path_filter: str | None = None
    use_reranking: bool | None = None
    search_mode: Literal["hybrid", "dense", "lexical"] = "hybrid"


class ChatMessageResponse(BaseModel):
    id: str
    session_id: str
    repo_id: str
    role: Literal["user", "assistant"]
    content: str
    citations: list[SourceCitation] = Field(default_factory=list)
    retrieval_meta: RetrievalMetadata | None = None
    created_at: datetime


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=500)
    top_k: int = Field(default=8, ge=1, le=30)
    language_filter: str | None = None
    file_path_filter: str | None = None
    search_mode: Literal["hybrid", "dense", "lexical"] = "hybrid"
    use_reranking: bool = True


class SearchResponse(BaseModel):
    repo_id: str
    query: str
    results: list[SourceCitation]
    retrieval_meta: RetrievalMetadata


class CompareRepositoriesRequest(BaseModel):
    repo_id_a: str
    repo_id_b: str
    include_ai_analysis: bool = True


class CompareRepositoriesResponse(BaseModel):
    repo_a: dict[str, Any]
    repo_b: dict[str, Any]
    structural_diff: dict[str, Any]
    ai_analysis: str | None = None
    ai_analysis_error: str | None = None


class EvaluationQuestionItem(BaseModel):
    question: str = Field(..., min_length=3, max_length=500)
    expected_files: list[str] = Field(default_factory=list)
    expected_answer: str | None = None


class RunEvaluationRequest(BaseModel):
    repo_id: str
    dataset: list[EvaluationQuestionItem] = Field(..., min_length=1, max_length=30)
    top_k: int = Field(default=8, ge=1, le=20)
    search_mode: Literal["hybrid", "dense", "lexical"] = "hybrid"
    use_reranking: bool = True
    evaluate_faithfulness: bool = True


class EvaluationRunResponse(BaseModel):
    id: str
    repo_id: str
    search_mode: str
    use_reranking: bool
    top_k: int
    summary_metrics: dict[str, Any]
    per_question: list[dict[str, Any]]
    created_at: datetime


class AnalyticsOverviewResponse(BaseModel):
    total_repositories: int
    total_files_indexed: int
    total_code_chunks: int
    total_embeddings: int
    language_distribution: list[dict[str, Any]]
    indexing_success_count: int
    indexing_failure_count: int
    indexing_in_progress_count: int
    average_retrieval_latency_ms: float | None = None
    total_queries: int
    recent_jobs: list[dict[str, Any]]
    recent_conversations: list[dict[str, Any]]
    recent_activity: list[dict[str, Any]]

"""Repository, file explorer, indexing job, and graph schemas."""

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field


IndexingStatus = Literal["pending", "queued", "fetching", "parsing", "embedding", "storing", "completed", "failed"]


class ConnectRepositoryRequest(BaseModel):
    repo_url: str = Field(..., min_length=10, max_length=300)
    branch: str | None = Field(default=None, max_length=120)
    use_github_oauth: bool = False
    auto_index: bool = True


class ReindexRepositoryRequest(BaseModel):
    incremental: bool = True
    branch: str | None = Field(default=None, max_length=120)


class RepositoryStats(BaseModel):
    total_files: int = 0
    indexed_files: int = 0
    skipped_files: int = 0
    total_chunks: int = 0
    total_embeddings: int = 0
    total_lines: int = 0
    total_symbols: int = 0
    size_bytes: int = 0
    languages: dict[str, int] = Field(default_factory=dict)


class RepositoryResponse(BaseModel):
    id: str
    owner_id: str
    github_owner: str
    name: str
    full_name: str
    description: str | None = None
    repo_url: str
    default_branch: str
    selected_branch: str
    is_private: bool = False
    stars: int = 0
    forks: int = 0
    status: IndexingStatus = "pending"
    progress_percent: int = 0
    current_stage: str = "Ready to index"
    error_message: str | None = None
    stats: RepositoryStats = Field(default_factory=RepositoryStats)
    last_indexed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class IndexingJobResponse(BaseModel):
    id: str
    repo_id: str
    status: IndexingStatus
    mode: Literal["full", "incremental"] = "full"
    progress_percent: int = 0
    stage: str = ""
    files_discovered: int = 0
    files_processed: int = 0
    files_added: int = 0
    files_modified: int = 0
    files_deleted: int = 0
    files_skipped: int = 0
    chunks_created: int = 0
    embeddings_stored: int = 0
    error_message: str | None = None
    started_at: datetime
    finished_at: datetime | None = None
    duration_seconds: float | None = None


class SymbolItem(BaseModel):
    name: str
    kind: str
    signature: str
    start_line: int
    end_line: int
    parent: str | None = None


class RepoFileSummary(BaseModel):
    path: str
    language: str
    size_bytes: int
    line_count: int
    sha: str
    indexing_status: Literal["indexed", "skipped", "failed", "pending"]
    skip_reason: str | None = None
    chunk_count: int = 0
    symbol_count: int = 0
    imports_count: int = 0


class RepoFileDetailResponse(RepoFileSummary):
    repo_id: str
    content: str
    symbols: list[SymbolItem] = Field(default_factory=list)
    imports: list[str] = Field(default_factory=list)
    ai_summary: str | None = None


class FileTreeNode(BaseModel):
    name: str
    path: str
    type: Literal["dir", "file"]
    language: str | None = None
    indexing_status: str | None = None
    size_bytes: int | None = None
    children: list["FileTreeNode"] = Field(default_factory=list)


FileTreeNode.model_rebuild()


class GitHubOAuthStartResponse(BaseModel):
    authorization_url: str


class GitHubRepoOption(BaseModel):
    full_name: str
    name: str
    owner: str
    html_url: str
    description: str | None = None
    default_branch: str
    private: bool
    language: str | None = None
    stargazers_count: int = 0
    updated_at: str | None = None


class DependencyGraphNode(BaseModel):
    id: str
    label: str
    language: str
    directory: str
    line_count: int
    symbol_count: int
    in_degree: int
    out_degree: int


class DependencyGraphEdge(BaseModel):
    source: str
    target: str
    import_text: str


class DependencyGraphResponse(BaseModel):
    repo_id: str
    nodes: list[DependencyGraphNode]
    edges: list[DependencyGraphEdge]
    stats: dict[str, Any] = Field(default_factory=dict)
    generated_at: datetime | None = None


class GenerateSummaryRequest(BaseModel):
    target_type: Literal["repository", "file", "symbol"]
    file_path: str | None = None
    symbol_name: str | None = None
    force_refresh: bool = False


class SummaryResponse(BaseModel):
    repo_id: str
    target_type: str
    target_key: str
    summary: str
    model: str
    cached: bool
    created_at: datetime

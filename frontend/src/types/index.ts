export type UserRole = 'user' | 'admin';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  github_connected: boolean;
  github_username?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in_minutes: number;
  user: UserProfile;
}

export type IndexingStatus =
  | 'pending'
  | 'queued'
  | 'fetching'
  | 'parsing'
  | 'embedding'
  | 'storing'
  | 'completed'
  | 'failed';

export interface RepositoryStats {
  total_files: number;
  indexed_files: number;
  skipped_files: number;
  total_chunks: number;
  total_embeddings: number;
  total_lines: number;
  total_symbols: number;
  size_bytes: number;
  languages: Record<string, number>;
}

export interface Repository {
  id: string;
  owner_id: string;
  github_owner: string;
  name: string;
  full_name: string;
  description?: string | null;
  repo_url: string;
  default_branch: string;
  selected_branch: string;
  is_private: boolean;
  stars: number;
  forks: number;
  status: IndexingStatus;
  progress_percent: number;
  current_stage: string;
  error_message?: string | null;
  stats: RepositoryStats;
  last_indexed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface IndexingJob {
  id: string;
  repo_id: string;
  status: IndexingStatus;
  mode: 'full' | 'incremental';
  progress_percent: number;
  stage: string;
  files_discovered: number;
  files_processed: number;
  files_added: number;
  files_modified: number;
  files_deleted: number;
  files_skipped: number;
  chunks_created: number;
  embeddings_stored: number;
  error_message?: string | null;
  started_at: string;
  finished_at?: string | null;
  duration_seconds?: number | null;
}

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  language?: string | null;
  indexing_status?: string | null;
  size_bytes?: number | null;
  children: FileTreeNode[];
}

export interface SymbolItem {
  name: string;
  kind: string;
  signature: string;
  start_line: number;
  end_line: number;
  parent?: string | null;
}

export interface RepoFileDetail {
  repo_id: string;
  path: string;
  language: string;
  size_bytes: number;
  line_count: number;
  sha: string;
  indexing_status: 'indexed' | 'skipped' | 'failed' | 'pending';
  skip_reason?: string | null;
  chunk_count: number;
  symbol_count: number;
  imports_count: number;
  content: string;
  symbols: SymbolItem[];
  imports: string[];
  ai_summary?: string | null;
}

export interface SourceCitation {
  chunk_id: string;
  file_path: string;
  language: string;
  symbol_name?: string | null;
  symbol_kind?: string | null;
  start_line: number;
  end_line: number;
  score: number;
  retrieval_method: string;
  snippet: string;
}

export interface RetrievalMetadata {
  intent: string;
  original_query: string;
  rewritten_query?: string | null;
  keywords: string[];
  dense_candidates: number;
  lexical_candidates: number;
  fused_candidates: number;
  reranker_used: string;
  latency_ms: number;
  llm_model: string;
  total_chunks_passed: number;
}

export interface ChatSession {
  id: string;
  repo_id: string;
  title: string;
  message_count: number;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  repo_id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: SourceCitation[];
  retrieval_meta?: RetrievalMetadata | null;
  created_at: string;
}

export interface GitHubStatus {
  oauth_configured: boolean;
  connected: boolean;
  github_username?: string | null;
  scope?: string | null;
}

export interface GitHubRepoOption {
  full_name: string;
  name: string;
  owner: string;
  html_url: string;
  description?: string | null;
  default_branch: string;
  private: boolean;
  language?: string | null;
  stargazers_count: number;
  updated_at?: string | null;
}

export interface DependencyGraphNode {
  id: string;
  label: string;
  language: string;
  directory: string;
  line_count: number;
  symbol_count: number;
  in_degree: number;
  out_degree: number;
}

export interface DependencyGraphEdge {
  source: string;
  target: string;
  import_text: string;
}

export interface DependencyGraph {
  repo_id: string;
  nodes: DependencyGraphNode[];
  edges: DependencyGraphEdge[];
  stats: {
    total_nodes?: number;
    total_edges?: number;
    isolated_nodes?: number;
    top_imported_files?: { path: string; in_degree: number }[];
    hub_files?: { path: string; degree: number }[];
  };
  generated_at?: string | null;
}

export interface AnalyticsOverview {
  total_repositories: number;
  total_files_indexed: number;
  total_code_chunks: number;
  total_embeddings: number;
  language_distribution: { language: string; files: number }[];
  indexing_success_count: number;
  indexing_failure_count: number;
  indexing_in_progress_count: number;
  average_retrieval_latency_ms: number | null;
  total_queries: number;
  recent_jobs: {
    id: string;
    repo_id: string;
    repo_name: string;
    mode: string;
    status: string;
    progress_percent: number;
    files_processed: number;
    chunks_created: number;
    duration_seconds?: number | null;
    error_message?: string | null;
    started_at?: string | null;
  }[];
  recent_conversations: {
    id: string;
    repo_id: string;
    repo_name: string;
    title: string;
    message_count: number;
    updated_at?: string | null;
  }[];
  recent_activity: {
    type: 'indexing' | 'chat';
    title: string;
    status: string;
    timestamp?: string | null;
    repo_id: string;
  }[];
}

export interface HealthStatus {
  status: string;
  app: string;
  environment: string;
  services: {
    mongodb: { status: string; detail?: string; database?: string };
    qdrant: { status: string; detail?: string; mode?: string; collections?: string[] };
    groq: { configured: boolean; model: string; fast_model: string };
    embeddings: { model: string; loaded: boolean; dimension: number | null; device: string };
    github_oauth: { configured: boolean };
    jwt: { configured: boolean };
  };
}

export interface CompareResponse {
  repo_a: {
    id: string;
    full_name: string;
    description?: string | null;
    default_branch: string;
    stars: number;
    indexed_files: number;
    total_lines: number;
    total_symbols: number;
    total_chunks: number;
    languages: Record<string, number>;
    top_directories: Record<string, number>;
    graph_stats: Record<string, unknown>;
  };
  repo_b: {
    id: string;
    full_name: string;
    description?: string | null;
    default_branch: string;
    stars: number;
    indexed_files: number;
    total_lines: number;
    total_symbols: number;
    total_chunks: number;
    languages: Record<string, number>;
    top_directories: Record<string, number>;
    graph_stats: Record<string, unknown>;
  };
  structural_diff: {
    shared_languages: string[];
    unique_to_a: string[];
    unique_to_b: string[];
    files_delta: number;
    lines_delta: number;
    symbols_delta: number;
    chunks_delta: number;
    edges_delta: number;
  };
  ai_analysis?: string | null;
  ai_analysis_error?: string | null;
}

export interface EvaluationRun {
  id: string;
  repo_id: string;
  search_mode: string;
  use_reranking: boolean;
  top_k: number;
  summary_metrics: {
    total_questions: number;
    avg_context_precision: number | null;
    avg_context_recall: number | null;
    avg_mrr: number | null;
    hit_rate_at_k: number | null;
    avg_faithfulness: number | null;
    avg_latency_ms: number | null;
    faithfulness_evaluated: boolean;
  };
  per_question: {
    question: string;
    expected_files: string[];
    retrieved_files: string[];
    context_precision: number | null;
    context_recall: number | null;
    mrr: number | null;
    hit_at_k: number | null;
    faithfulness: number | null;
    latency_ms: number;
    reranker_used: string;
    answer_preview?: string | null;
  }[];
  created_at: string;
}

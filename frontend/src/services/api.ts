import axios, { AxiosError } from 'axios';
import type {
  AnalyticsOverview,
  AuthTokenResponse,
  ChatMessage,
  ChatSession,
  CompareResponse,
  DependencyGraph,
  EvaluationRun,
  FileTreeNode,
  GitHubRepoOption,
  GitHubStatus,
  HealthStatus,
  IndexingJob,
  RepoFileDetail,
  Repository,
  RetrievalMetadata,
  SourceCitation,
  UserProfile,
} from '../types';

export const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
const TOKEN_KEY = 'repopilot_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export const api = axios.create({
  baseURL: API_BASE,
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000,
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (resp) => resp,
  (error: AxiosError<{ message?: string; detail?: string }>) => {
    if (error.response?.status === 401 && getStoredToken()) {
      const reqUrl = error.config?.url || '';
      if (!reqUrl.includes('/auth/login') && !reqUrl.includes('/auth/change-password')) {
        setStoredToken(null);
        window.dispatchEvent(new CustomEvent('repopilot:unauthorized'));
      }
    }
    return Promise.reject(error);
  }
);

export function extractErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { message?: string; detail?: string; error?: string } | undefined;
    if (data?.message) return data.message;
    if (typeof data?.detail === 'string') return data.detail;
    if (err.code === 'ERR_NETWORK') {
      return 'Cannot reach the RepoPilot backend API. Make sure FastAPI is running on port 8000.';
    }
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'An unexpected error occurred.';
}

// --- System Health ---
export const healthApi = {
  check: () => api.get<HealthStatus>('/health').then((r) => r.data),
};

// --- Auth ---
export const authApi = {
  register: (payload: { full_name: string; email: string; password: string }) =>
    api.post<AuthTokenResponse>('/auth/register', payload).then((r) => r.data),
  login: (payload: { email: string; password: string }) =>
    api.post<AuthTokenResponse>('/auth/login', payload).then((r) => r.data),
  me: () => api.get<UserProfile>('/auth/me').then((r) => r.data),
  updateMe: (full_name: string) => api.patch<UserProfile>('/auth/me', { full_name }).then((r) => r.data),
  changePassword: (payload: { current_password: string; new_password: string }) =>
    api.post<{ updated: boolean }>('/auth/change-password', payload).then((r) => r.data),
};

// --- GitHub Integration ---
export const githubApi = {
  status: () => api.get<GitHubStatus>('/github/status').then((r) => r.data),
  startLogin: () => api.get<{ authorization_url: string }>('/github/oauth/login').then((r) => r.data),
  startOAuth: () => api.get<{ authorization_url: string }>('/github/oauth/start').then((r) => r.data),
  disconnect: () => api.delete<{ connected: boolean }>('/github/oauth/disconnect').then((r) => r.data),
  listRepos: () => api.get<GitHubRepoOption[]>('/github/repos').then((r) => r.data),
};

// --- Repositories ---
export const repoApi = {
  list: () => api.get<Repository[]>('/repositories').then((r) => r.data),
  get: (repoId: string) => api.get<Repository>(`/repositories/${repoId}`).then((r) => r.data),
  connect: (payload: { repo_url: string; branch?: string; use_github_oauth?: boolean; auto_index?: boolean }) =>
    api.post<Repository>('/repositories', payload).then((r) => r.data),
  branches: (repoId: string) => api.get<string[]>(`/repositories/${repoId}/branches`).then((r) => r.data),
  reindex: (repoId: string, payload: { incremental?: boolean; branch?: string }) =>
    api.post<Repository>(`/repositories/${repoId}/reindex`, payload).then((r) => r.data),
  remove: (repoId: string) => api.delete<{ deleted: boolean }>(`/repositories/${repoId}`).then((r) => r.data),
  jobs: (repoId: string) => api.get<IndexingJob[]>(`/repositories/${repoId}/jobs`).then((r) => r.data),
  tree: (repoId: string, search?: string) =>
    api.get<FileTreeNode[]>(`/repositories/${repoId}/tree`, { params: search ? { search } : {} }).then((r) => r.data),
  fileDetail: (repoId: string, path: string) =>
    api.get<RepoFileDetail>(`/repositories/${repoId}/file`, { params: { path } }).then((r) => r.data),
  graph: (repoId: string) => api.get<DependencyGraph>(`/repositories/${repoId}/graph`).then((r) => r.data),
  summarize: (
    repoId: string,
    payload: { target_type: 'repository' | 'file' | 'symbol'; file_path?: string; symbol_name?: string; force_refresh?: boolean }
  ) =>
    api
      .post<{ summary: string; model: string; cached: boolean; created_at: string }>(
        `/repositories/${repoId}/summarize`,
        payload
      )
      .then((r) => r.data),
  compare: (payload: { repo_id_a: string; repo_id_b: string; include_ai_analysis?: boolean }) =>
    api.post<CompareResponse>('/repositories/compare', payload).then((r) => r.data),
  evaluate: (
    repoId: string,
    payload: {
      repo_id: string;
      dataset: { question: string; expected_files: string[] }[];
      top_k: number;
      search_mode: 'hybrid' | 'dense' | 'lexical';
      use_reranking: boolean;
      evaluate_faithfulness: boolean;
    }
  ) => api.post<EvaluationRun>(`/repositories/${repoId}/evaluate`, payload).then((r) => r.data),
  evaluations: (repoId: string) => api.get<EvaluationRun[]>(`/repositories/${repoId}/evaluations`).then((r) => r.data),
};

// --- Chat & SSE Streaming ---
export const chatApi = {
  suggestedQuestions: () => api.get<string[]>('/chat/suggested-questions').then((r) => r.data),
  listSessions: (repoId?: string) =>
    api.get<ChatSession[]>('/chat/sessions', { params: repoId ? { repo_id: repoId } : {} }).then((r) => r.data),
  createSession: (repo_id: string, title?: string) =>
    api.post<ChatSession>('/chat/sessions', { repo_id, title }).then((r) => r.data),
  messages: (sessionId: string) => api.get<ChatMessage[]>(`/chat/sessions/${sessionId}/messages`).then((r) => r.data),
  clearMessages: (sessionId: string) => api.delete(`/chat/sessions/${sessionId}/messages`).then((r) => r.data),
  deleteSession: (sessionId: string) => api.delete(`/chat/sessions/${sessionId}`).then((r) => r.data),
};

export interface StreamCallbacks {
  onStatus?: (stage: string) => void;
  onSources?: (citations: SourceCitation[], meta: RetrievalMetadata) => void;
  onToken?: (delta: string) => void;
  onDone?: (payload: { message_id: string; citations: SourceCitation[]; retrieval_meta: RetrievalMetadata }) => void;
  onError?: (message: string) => void;
}

export async function streamChatMessage(
  sessionId: string,
  payload: {
    question: string;
    top_k?: number;
    language_filter?: string | null;
    search_mode: 'hybrid' | 'dense' | 'lexical';
    use_reranking: boolean;
  },
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const token = getStoredToken();
  const resp = await fetch(`${API_BASE}/chat/sessions/${sessionId}/messages/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!resp.ok) {
    let errText = `HTTP ${resp.status}`;
    try {
      const json = await resp.json();
      errText = json.message || json.detail || errText;
    } catch {
      // ignore
    }
    callbacks.onError?.(errText);
    return;
  }

  const reader = resp.body?.getReader();
  if (!reader) {
    callbacks.onError?.('Streaming response unavailable.');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (!dataLines.length) return;
    try {
      const data = JSON.parse(dataLines.join('\n'));
      if (eventName === 'status') callbacks.onStatus?.(data.stage || '');
      else if (eventName === 'sources') callbacks.onSources?.(data.citations || [], data.retrieval_meta);
      else if (eventName === 'token') callbacks.onToken?.(data.delta || '');
      else if (eventName === 'done') callbacks.onDone?.(data);
      else if (eventName === 'error') callbacks.onError?.(data.message || 'Streaming error');
    } catch {
      // Ignore malformed SSE chunks
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || '';
    for (const part of parts) {
      if (part.trim()) processBlock(part);
    }
  }
  if (buffer.trim()) processBlock(buffer);
}

export async function subscribeIndexingProgress(
  repoId: string,
  onProgress: (payload: {
    repo_id: string;
    status: string;
    progress_percent: number;
    stage: string;
    error_message?: string | null;
    metrics?: Record<string, number>;
    timestamp?: string;
  }) => void,
  signal: AbortSignal
): Promise<void> {
  const token = getStoredToken();
  const resp = await fetch(`${API_BASE}/repositories/${repoId}/progress/stream`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
  });
  if (!resp.ok || !resp.body) return;
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || '';
    for (const block of parts) {
      const lines = block.split(/\r?\n/);
      let event = '';
      let data = '';
      for (const ln of lines) {
        if (ln.startsWith('event:')) event = ln.slice(6).trim();
        else if (ln.startsWith('data:')) data += ln.slice(5).trim();
      }
      if (event === 'progress' && data) {
        try {
          onProgress(JSON.parse(data));
        } catch {
          // ignore
        }
      }
    }
  }
}

// --- Analytics ---
export const analyticsApi = {
  overview: () => api.get<AnalyticsOverview>('/analytics/overview').then((r) => r.data),
};

import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Highlight, themes } from 'prism-react-renderer';
import {
  Send,
  Plus,
  Trash2,
  MessageSquareCode,
  FileCode2,
  Loader2,
  AlertCircle,
  SlidersHorizontal,
  Eraser,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  History,
  X,
} from 'lucide-react';
import { chatApi, extractErrorMessage, streamChatMessage } from '../services/api';
import { useRepositories } from '../context/RepoContext';
import type { ChatMessage, ChatSession, RetrievalMetadata, SourceCitation } from '../types';
import { EmptyState } from '../components/EmptyState';

function prismLang(lang: string): string {
  const map: Record<string, string> = {
    python: 'python',
    typescript: 'tsx',
    javascript: 'jsx',
    java: 'java',
    go: 'go',
    c: 'c',
    cpp: 'cpp',
    html: 'markup',
    css: 'css',
    json: 'json',
  };
  return map[lang.toLowerCase()] || 'clike';
}

const CitationItem: React.FC<{ citation: SourceCitation; onOpen: (c: SourceCitation) => void }> = ({
  citation,
  onOpen,
}) => {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="rounded-md border border-[#E4E4DF] bg-[#F8F8F6] overflow-hidden transition-colors hover:border-[#CFCFC8]">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5">
        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2 min-w-0 text-left"
        >
          <FileCode2 className="h-3.5 w-3.5 shrink-0 stroke-[1.5] text-[#52524E]" />
          <span className="truncate font-mono text-[11px] font-medium text-[#171717]">
            {citation.file_path}
          </span>
          <span className="shrink-0 font-mono text-[10px] text-[#787872]">
            L{citation.start_line}–{citation.end_line}
          </span>
          {expanded ? (
            <ChevronUp className="h-3 w-3 shrink-0 text-[#787872]" />
          ) : (
            <ChevronDown className="h-3 w-3 shrink-0 text-[#787872]" />
          )}
        </button>
        <button
          onClick={() => onOpen(citation)}
          className="shrink-0 inline-flex items-center gap-1 font-mono text-[10px] text-[#171717] hover:underline decoration-[#C8F169] decoration-2 underline-offset-2"
        >
          Open <ArrowUpRight className="h-3 w-3 stroke-[1.5]" />
        </button>
      </div>
      {expanded && citation.snippet && (
        <div className="border-t border-[#E4E4DF] bg-white px-3 py-2.5 overflow-x-auto font-mono text-[11px]">
          <Highlight theme={themes.github} code={citation.snippet} language={prismLang(citation.language)}>
            {({ style, tokens, getLineProps, getTokenProps }) => (
              <pre style={{ ...style, background: 'transparent', margin: 0 }}>
                {tokens.map((line, i) => (
                  <div key={i} {...getLineProps({ line })}>
                    <span className="inline-block w-8 select-none text-right pr-3 text-[#BDBDB6] text-[10px]">
                      {citation.start_line + i}
                    </span>
                    {line.map((token, key) => (
                      <span key={key} {...getTokenProps({ token })} />
                    ))}
                  </div>
                ))}
              </pre>
            )}
          </Highlight>
        </div>
      )}
    </div>
  );
};

export const AssistantPage: React.FC = () => {
  const { repoId: routeRepoId } = useParams<{ repoId: string }>();
  const navigate = useNavigate();
  const { selectedRepoId, setSelectedRepoId, repositories } = useRepositories();

  const repoId = routeRepoId || selectedRepoId;
  const repo = repositories.find((r) => r.id === repoId) || null;

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [question, setQuestion] = useState('');
  const [searchMode, setSearchMode] = useState<'hybrid' | 'dense' | 'lexical'>('hybrid');
  const [useReranking, setUseReranking] = useState(true);
  const [languageFilter, setLanguageFilter] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [showSessionsMobile, setShowSessionsMobile] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [streamStage, setStreamStage] = useState<string | null>(null);
  const [streamText, setStreamText] = useState('');
  const [streamCitations, setStreamCitations] = useState<SourceCitation[]>([]);
  const [streamMeta, setStreamMeta] = useState<RetrievalMetadata | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (routeRepoId && routeRepoId !== selectedRepoId) {
      setSelectedRepoId(routeRepoId);
    }
  }, [routeRepoId, selectedRepoId, setSelectedRepoId]);

  useEffect(() => {
    chatApi.suggestedQuestions().then(setSuggested).catch(() => {});
  }, []);

  const loadSessions = async (targetRepoId: string, selectFirst = true) => {
    try {
      const list = await chatApi.listSessions(targetRepoId);
      setSessions(list);
      if (selectFirst && list.length > 0) {
        setActiveSessionId(list[0].id);
      } else if (list.length === 0) {
        setActiveSessionId(null);
        setMessages([]);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  useEffect(() => {
    if (!repoId) return;
    setError(null);
    loadSessions(repoId, true);
  }, [repoId]);

  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      return;
    }
    chatApi
      .messages(activeSessionId)
      .then(setMessages)
      .catch((err) => setError(extractErrorMessage(err)));
  }, [activeSessionId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamText]);

  const handleNewSession = async (): Promise<string | null> => {
    if (!repoId) return null;
    setError(null);
    try {
      const created = await chatApi.createSession(repoId);
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
      setMessages([]);
      setShowSessionsMobile(false);
      return created.id;
    } catch (err) {
      setError(extractErrorMessage(err));
      return null;
    }
  };

  const handleClearSession = async () => {
    if (!activeSessionId) return;
    try {
      await chatApi.clearMessages(activeSessionId);
      setMessages([]);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await chatApi.deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (activeSessionId === id) {
        setActiveSessionId(null);
        setMessages([]);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleSend = async (customQuestion?: string) => {
    const q = (customQuestion ?? question).trim();
    if (!q || !repoId || streaming) return;

    setError(null);
    let sid = activeSessionId;
    if (!sid) {
      sid = await handleNewSession();
      if (!sid) return;
    }

    setQuestion('');
    const tempUser: ChatMessage = {
      id: `temp-${Date.now()}`,
      session_id: sid,
      repo_id: repoId,
      role: 'user',
      content: q,
      citations: [],
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUser]);
    setStreaming(true);
    setStreamStage('Processing query…');
    setStreamText('');
    setStreamCitations([]);
    setStreamMeta(null);

    const controller = new AbortController();
    abortRef.current = controller;
    let accumulated = '';
    let latestCitations: SourceCitation[] = [];
    let latestMeta: RetrievalMetadata | null = null;

    await streamChatMessage(
      sid,
      {
        question: q,
        search_mode: searchMode,
        use_reranking: useReranking,
        language_filter: languageFilter || null,
      },
      {
        onStatus: (stage) => setStreamStage(stage),
        onSources: (citations, meta) => {
          latestCitations = citations;
          latestMeta = meta;
          setStreamCitations(citations);
          setStreamMeta(meta);
        },
        onToken: (delta) => {
          accumulated += delta;
          setStreamText(accumulated);
        },
        onDone: (payload) => {
          const finalMsg: ChatMessage = {
            id: payload.message_id,
            session_id: sid!,
            repo_id: repoId,
            role: 'assistant',
            content: accumulated,
            citations: payload.citations || latestCitations,
            retrieval_meta: payload.retrieval_meta || latestMeta,
            created_at: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, finalMsg]);
          setStreaming(false);
          setStreamStage(null);
          setStreamText('');
          setStreamCitations([]);
          setStreamMeta(null);
          loadSessions(repoId, false);
        },
        onError: (msg) => {
          setError(msg);
          setStreaming(false);
          setStreamStage(null);
        },
      },
      controller.signal
    );
  };

  const openCitation = (c: SourceCitation) => {
    if (!repoId) return;
    const params = new URLSearchParams({
      file: c.file_path,
      line: String(c.start_line),
      endLine: String(c.end_line),
    });
    navigate(`/explorer/${repoId}?${params.toString()}`);
  };

  const availableLanguages = Object.keys(repo?.stats.languages || {});

  if (!repoId) {
    return (
      <EmptyState
        icon={MessageSquareCode}
        title="Select a repository to ask questions"
        description="Connect and index a GitHub repository so RepoPilot AI can retrieve grounded chunks and cite exact line numbers."
        action={<Link to="/repositories" className="btn-primary text-xs">Connect Repository</Link>}
      />
    );
  }

  return (
    <div className="mono-panel overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[calc(100dvh-10.5rem)] lg:h-[calc(100vh-9.5rem)] min-h-[460px] lg:min-h-[600px] relative">
      {/* Mobile Sessions Backdrop */}
      {showSessionsMobile && (
        <div
          className="fixed inset-0 z-30 bg-[#171717]/20 backdrop-blur-[2px] lg:hidden"
          onClick={() => setShowSessionsMobile(false)}
        />
      )}

      {/* Sessions Sidebar (drawer on mobile, docked on lg+) */}
      <div
        className={`${
          showSessionsMobile
            ? 'fixed inset-y-0 left-0 z-40 w-72 max-w-[85vw] flex bg-white border-r border-[#E4E4DF] shadow-subtle'
            : 'hidden'
        } lg:static lg:z-auto lg:w-auto lg:max-w-none lg:flex lg:col-span-3 flex-col border-b lg:border-b-0 lg:border-r border-[#E4E4DF] lg:bg-[#F8F8F6]/60 overflow-hidden`}
      >
        <div className="p-3 border-b border-[#E4E4DF] flex items-center justify-between gap-2">
          <span className="section-kicker">Sessions</span>
          <div className="flex items-center gap-1.5">
            <button onClick={handleNewSession} className="btn-primary py-1 px-2.5 text-xs">
              <Plus className="h-3 w-3 stroke-[1.75]" /> New
            </button>
            <button
              onClick={() => setShowSessionsMobile(false)}
              aria-label="Close sessions drawer"
              className="rounded-md p-1 text-[#787872] hover:bg-[#EFEFEB] lg:hidden"
            >
              <X className="h-4 w-4 stroke-[1.5]" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.length === 0 ? (
            <p className="text-xs text-[#787872] text-center py-8 px-3">
              Conversations are saved per repository.
            </p>
          ) : (
            sessions.map((sess) => (
              <div
                key={sess.id}
                onClick={() => {
                  setActiveSessionId(sess.id);
                  setShowSessionsMobile(false);
                }}
                className={`group flex items-center justify-between gap-2 rounded-md px-3 py-2 cursor-pointer transition-colors ${
                  activeSessionId === sess.id
                    ? 'bg-white border border-[#E4E4DF] text-[#171717]'
                    : 'text-[#666662] hover:bg-[#EFEFEB]/70 hover:text-[#171717] border border-transparent'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{sess.title}</p>
                  <p className="font-mono text-[10px] text-[#A3A39C]">{sess.message_count} msgs</p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteSession(sess.id);
                  }}
                  className="lg:opacity-0 lg:group-hover:opacity-100 p-1 text-[#A3A39C] hover:text-[#B91C1C]"
                >
                  <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Chat Column */}
      <div className="lg:col-span-9 flex flex-col overflow-hidden bg-white">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4DF] px-3.5 sm:px-5 py-2.5 sm:py-3 bg-[#F8F8F6]/70">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setShowSessionsMobile(true)}
              aria-label="Open chat sessions"
              className="btn-secondary text-xs py-1 px-2 lg:hidden shrink-0"
            >
              <History className="h-3.5 w-3.5 stroke-[1.5]" />
            </button>
            <span className="lime-dot" />
            <h1 className="text-xs font-semibold tracking-tight text-[#171717] shrink-0">
              AI Assistant
            </h1>
            {repo && (
              <span className="hidden sm:inline truncate font-mono text-[11px] text-[#787872]">
                / {repo.full_name}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              onClick={() => setShowSettings((v) => !v)}
              className={`btn-ghost text-xs py-1 px-2 sm:px-2.5 ${showSettings ? 'bg-[#EFEFEB] text-[#171717]' : ''}`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 stroke-[1.5]" />
              <span className="hidden sm:inline">Retrieval</span>
            </button>
            {activeSessionId && messages.length > 0 && (
              <button onClick={handleClearSession} className="btn-ghost text-xs py-1 px-2 sm:px-2.5">
                <Eraser className="h-3.5 w-3.5 stroke-[1.5]" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}
          </div>
        </div>

        {showSettings && (
          <div className="flex flex-wrap items-center gap-5 border-b border-[#E4E4DF] bg-[#F8F8F6] px-5 py-2.5 text-xs">
            <label className="flex items-center gap-2 text-[#52524E]">
              Mode
              <select
                value={searchMode}
                onChange={(e) => setSearchMode(e.target.value as 'hybrid' | 'dense' | 'lexical')}
                className="rounded border border-[#E4E4DF] bg-white px-2 py-1 text-xs font-mono text-[#171717]"
              >
                <option value="hybrid">Hybrid (RRF)</option>
                <option value="dense">Dense Vector</option>
                <option value="lexical">BM25 Keyword</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-[#52524E] cursor-pointer">
              <input
                type="checkbox"
                checked={useReranking}
                onChange={(e) => setUseReranking(e.target.checked)}
                className="accent-[#171717]"
              />
              CrossEncoder Reranking
            </label>
            <label className="flex items-center gap-2 text-[#52524E]">
              Language
              <select
                value={languageFilter}
                onChange={(e) => setLanguageFilter(e.target.value)}
                className="rounded border border-[#E4E4DF] bg-white px-2 py-1 text-xs font-mono text-[#171717]"
              >
                <option value="">All</option>
                {availableLanguages.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-3.5 py-4 sm:px-8 sm:py-6 space-y-5 sm:space-y-6">
          {messages.length === 0 && !streaming && (
            <div className="max-w-xl mx-auto py-8 space-y-6">
              <div>
                <p className="section-kicker mb-2">Code-Aware RAG</p>
                <h2 className="text-2xl font-medium tracking-[-0.03em] text-[#171717]">
                  Ask anything about {repo?.name || 'this codebase'}.
                </h2>
                <p className="mt-1.5 text-xs text-[#787872] leading-relaxed">
                  Every answer retrieves semantic AST chunks via hybrid search and cites exact source files and line numbers.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {suggested.slice(0, 8).map((q) => (
                  <button
                    key={q}
                    onClick={() => handleSend(q)}
                    className="rounded-md border border-[#E4E4DF] bg-[#F8F8F6] px-3.5 py-2.5 text-left text-xs text-[#52524E] hover:border-[#171717]/40 hover:bg-white hover:text-[#171717] transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`max-w-3xl mx-auto flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.role === 'user' ? (
                <div className="max-w-[85%] rounded-md bg-[#171717] px-4 py-2.5 text-sm text-white">
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                </div>
              ) : (
                <div className="w-full space-y-4 border-l-2 border-[#C8F169] pl-5 py-1">
                  <div className="markdown-body">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                  </div>

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <p className="section-kicker mb-2">
                        References ({msg.citations.length})
                      </p>
                      <div className="space-y-1.5">
                        {msg.citations.map((c, idx) => (
                          <CitationItem
                            key={`${c.chunk_id}-${idx}`}
                            citation={c}
                            onOpen={openCitation}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {msg.retrieval_meta && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 font-mono text-[10px] text-[#787872]">
                      <span>intent: {msg.retrieval_meta.intent}</span>
                      <span>dense: {msg.retrieval_meta.dense_candidates}</span>
                      <span>bm25: {msg.retrieval_meta.lexical_candidates}</span>
                      <span>rerank: {msg.retrieval_meta.reranker_used}</span>
                      <span className="text-[#171717]">{msg.retrieval_meta.latency_ms}ms</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          {streaming && (
            <div className="max-w-3xl mx-auto border-l-2 border-[#171717] pl-5 py-1 space-y-3">
              {streamStage && (
                <p className="flex items-center gap-2 font-mono text-[11px] text-[#52524E]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#171717]" />
                  {streamStage}
                </p>
              )}
              {streamText && (
                <div className="markdown-body">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamText}</ReactMarkdown>
                </div>
              )}
              {streamMeta && streamCitations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {streamCitations.map((c, i) => (
                    <span
                      key={i}
                      className="rounded border border-[#E4E4DF] bg-[#F8F8F6] px-2 py-0.5 font-mono text-[10px] text-[#52524E]"
                    >
                      {c.file_path}:{c.start_line}–{c.end_line}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="max-w-3xl mx-auto flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 stroke-[1.5]" />
              <span>{error}</span>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="border-t border-[#E4E4DF] p-3.5 bg-[#F8F8F6]/70"
        >
          <div className="max-w-3xl mx-auto flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about architecture, endpoints, auth flow, database connections…"
              className="input-field py-2.5 text-sm"
              disabled={streaming}
            />
            <button
              type="submit"
              disabled={streaming || !question.trim()}
              className="btn-primary px-4"
              aria-label="Send message"
            >
              {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 stroke-[1.5]" />}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

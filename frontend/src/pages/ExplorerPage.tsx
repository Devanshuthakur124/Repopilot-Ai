import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { Highlight, themes } from 'prism-react-renderer';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Folder,
  FolderOpen,
  FileCode2,
  ChevronRight,
  ChevronDown,
  Search,
  Sparkles,
  Network,
  Code2,
  Loader2,
  AlertCircle,
  MessageSquareCode,
  SkipForward,
} from 'lucide-react';
import { extractErrorMessage, repoApi } from '../services/api';
import { useRepositories } from '../context/RepoContext';
import type { DependencyGraph, FileTreeNode, RepoFileDetail } from '../types';
import { DependencyGraphView } from '../components/DependencyGraphView';
import { EmptyState } from '../components/EmptyState';
import { languageColor } from '../components/StatusBadge';

function prismLanguage(lang: string): string {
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
    yaml: 'yaml',
    bash: 'bash',
    sql: 'sql',
    markdown: 'markdown',
  };
  return map[lang.toLowerCase()] || 'clike';
}

interface TreeItemProps {
  node: FileTreeNode;
  depth: number;
  expanded: Set<string>;
  selectedPath: string | null;
  onToggleDir: (path: string) => void;
  onSelectFile: (path: string) => void;
}

const TreeItem: React.FC<TreeItemProps> = ({
  node,
  depth,
  expanded,
  selectedPath,
  onToggleDir,
  onSelectFile,
}) => {
  const isOpen = expanded.has(node.path);
  const isSelected = selectedPath === node.path;

  if (node.type === 'dir') {
    return (
      <div>
        <button
          onClick={() => onToggleDir(node.path)}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className="flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-xs text-[#52524E] hover:bg-[#F1F1ED] hover:text-[#171717] transition-colors"
        >
          {isOpen ? (
            <ChevronDown className="h-3 w-3 shrink-0 text-[#A3A39C]" />
          ) : (
            <ChevronRight className="h-3 w-3 shrink-0 text-[#A3A39C]" />
          )}
          {isOpen ? (
            <FolderOpen className="h-3.5 w-3.5 shrink-0 stroke-[1.5] text-[#171717]" />
          ) : (
            <Folder className="h-3.5 w-3.5 shrink-0 stroke-[1.5] text-[#787872]" />
          )}
          <span className="truncate font-mono text-[11.5px]">{node.name}</span>
        </button>
        {isOpen &&
          node.children.map((child) => (
            <TreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              selectedPath={selectedPath}
              onToggleDir={onToggleDir}
              onSelectFile={onSelectFile}
            />
          ))}
      </div>
    );
  }

  return (
    <button
      onClick={() => onSelectFile(node.path)}
      style={{ paddingLeft: `${depth * 12 + 24}px` }}
      className={`flex w-full items-center justify-between gap-2 rounded-md py-1.5 pr-2 text-left text-xs transition-colors ${
        isSelected
          ? 'bg-[#F1F1ED] text-[#171717] font-medium'
          : 'text-[#666662] hover:bg-[#F8F8F6] hover:text-[#171717]'
      }`}
    >
      <span className="flex items-center gap-1.5 min-w-0">
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{
            backgroundColor: isSelected ? '#8CB828' : languageColor(node.language || 'text'),
          }}
        />
        <span className="truncate font-mono text-[11.5px]">{node.name}</span>
      </span>
      {node.indexing_status === 'skipped' ? (
        <SkipForward className="h-3 w-3 shrink-0 stroke-[1.5] text-[#C4C4BD]" aria-label="Skipped" />
      ) : (
        <span className="h-1 w-1 rounded-full bg-[#C8F169] shrink-0" aria-label="Indexed" />
      )}
    </button>
  );
};

export const ExplorerPage: React.FC = () => {
  const { repoId: routeRepoId } = useParams<{ repoId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { selectedRepoId, setSelectedRepoId, repositories } = useRepositories();

  const repoId = routeRepoId || selectedRepoId;
  const repo = repositories.find((r) => r.id === repoId) || null;

  const [activeTab, setActiveTab] = useState<'code' | 'graph'>('code');
  const [mobilePane, setMobilePane] = useState<'files' | 'code' | 'outline'>(() =>
    searchParams.get('file') ? 'code' : 'files'
  );
  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [fileDetail, setFileDetail] = useState<RepoFileDetail | null>(null);
  const [graph, setGraph] = useState<DependencyGraph | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryText, setSummaryText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lineRef = useRef<HTMLDivElement | null>(null);

  const citedFile = searchParams.get('file');
  const citedStart = Number(searchParams.get('line') || 0);
  const citedEnd = Number(searchParams.get('endLine') || citedStart || 0);

  useEffect(() => {
    if (routeRepoId && routeRepoId !== selectedRepoId) {
      setSelectedRepoId(routeRepoId);
    }
  }, [routeRepoId, selectedRepoId, setSelectedRepoId]);

  useEffect(() => {
    if (!repoId) return;
    const timer = setTimeout(() => {
      repoApi
        .tree(repoId, searchQuery.trim() || undefined)
        .then((nodes) => {
          setTree(nodes);
          const initial = new Set<string>();
          nodes.forEach((n) => {
            if (n.type === 'dir') initial.add(n.path);
          });
          setExpanded((prev) => (prev.size > 0 && !searchQuery ? prev : initial));
        })
        .catch((err) => setError(extractErrorMessage(err)));
    }, 180);
    return () => clearTimeout(timer);
  }, [repoId, searchQuery]);

  const openFile = async (path: string, startLine?: number, endLine?: number) => {
    if (!repoId) return;
    setActiveTab('code');
    setMobilePane('code');
    setError(null);
    setSummaryText(null);
    setLoadingFile(true);
    const params: Record<string, string> = { file: path };
    if (startLine && startLine > 0) params.line = String(startLine);
    if (endLine && endLine > 0) params.endLine = String(endLine);
    setSearchParams(params, { replace: true });

    try {
      const detail = await repoApi.fileDetail(repoId, path);
      setFileDetail(detail);
      setSummaryText(detail.ai_summary || null);
      const parts = path.split('/');
      setExpanded((prev) => {
        const next = new Set(prev);
        for (let i = 1; i < parts.length; i++) {
          next.add(parts.slice(0, i).join('/'));
        }
        return next;
      });
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoadingFile(false);
    }
  };

  useEffect(() => {
    if (repoId && citedFile) {
      if (fileDetail?.path !== citedFile) {
        openFile(citedFile, citedStart || undefined, citedEnd || undefined);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoId, citedFile]);

  useEffect(() => {
    if (fileDetail && citedStart > 0 && lineRef.current) {
      lineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [fileDetail, citedStart]);

  useEffect(() => {
    if (activeTab === 'graph' && repoId && !graph) {
      repoApi
        .graph(repoId)
        .then(setGraph)
        .catch((err) => setError(extractErrorMessage(err)));
    }
  }, [activeTab, repoId, graph]);

  const handleToggleDir = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleSummarizeFile = async (symbolName?: string) => {
    if (!repoId || !fileDetail) return;
    setSummarizing(true);
    setError(null);
    try {
      const res = await repoApi.summarize(repoId, {
        target_type: symbolName ? 'symbol' : 'file',
        file_path: fileDetail.path,
        symbol_name: symbolName,
      });
      setSummaryText(res.summary);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSummarizing(false);
    }
  };

  const highlightRange = useMemo(() => {
    if (!citedStart || citedStart <= 0) return { start: -1, end: -1 };
    return { start: citedStart, end: citedEnd >= citedStart ? citedEnd : citedStart };
  }, [citedStart, citedEnd]);

  if (!repoId) {
    return (
      <EmptyState
        icon={FileCode2}
        title="Select a repository to explore"
        description="Choose a connected repository from the header selector or connect a new GitHub repository first."
        action={<Link to="/repositories" className="btn-primary text-xs">Go to Repositories</Link>}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E4DF] pb-5">
        <div>
          <p className="section-kicker mb-1.5">Code Editor</p>
          <h1 className="text-2xl sm:text-3xl font-medium tracking-[-0.03em] text-[#171717] flex flex-wrap items-baseline gap-2.5">
            Explorer
            {repo && (
              <span className="font-mono text-xs font-normal text-[#787872]">
                {repo.full_name}
              </span>
            )}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-[#E4E4DF] bg-white p-0.5">
            <button
              onClick={() => setActiveTab('code')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'code' ? 'bg-[#171717] text-white' : 'text-[#666662] hover:text-[#171717]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5 stroke-[1.5]" /> Files
            </button>
            <button
              onClick={() => setActiveTab('graph')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'graph' ? 'bg-[#171717] text-white' : 'text-[#666662] hover:text-[#171717]'
              }`}
            >
              <Network className="h-3.5 w-3.5 stroke-[1.5]" /> Graph
            </button>
          </div>
          <Link to={`/assistant/${repoId}`} className="btn-secondary text-xs py-1.5 px-3">
            <MessageSquareCode className="h-3.5 w-3.5 stroke-[1.5]" /> Ask AI
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 stroke-[1.5]" />
          {error}
        </div>
      )}

      {activeTab === 'graph' ? (
        graph ? (
          <DependencyGraphView graph={graph} onSelectFile={(path) => openFile(path)} />
        ) : (
          <div className="mono-panel py-16 text-center text-xs text-[#787872]">
            <Loader2 className="h-4 w-4 animate-spin mx-auto mb-2 text-[#171717]" />
            Loading dependency graph…
          </div>
        )
      ) : (
        /* Unified IDE Frame (tabbed single-pane on mobile, 3-pane on lg+) */
        <div className="space-y-3">
          {/* Mobile Pane Switcher */}
          <div className="grid grid-cols-3 rounded-md border border-[#E4E4DF] bg-white p-0.5 lg:hidden">
            {([
              { id: 'files', label: 'Files' },
              { id: 'code', label: 'Code' },
              { id: 'outline', label: `Outline (${fileDetail?.symbols.length ?? 0})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setMobilePane(tab.id)}
                className={`rounded py-1.5 text-xs font-medium transition-colors ${
                  mobilePane === tab.id
                    ? 'bg-[#171717] text-white'
                    : 'text-[#666662] hover:text-[#171717]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="mono-panel overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[calc(100dvh-16rem)] min-h-[420px] lg:h-auto lg:min-h-[650px] lg:max-h-[78vh]">
            {/* File Tree */}
            <div
              className={`lg:col-span-3 flex-col border-b lg:border-b-0 lg:border-r border-[#E4E4DF] bg-[#F8F8F6]/60 overflow-hidden ${
                mobilePane === 'files' ? 'flex' : 'hidden lg:flex'
              }`}
            >
              <div className="border-b border-[#E4E4DF] p-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A3A39C]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search files…"
                    className="w-full rounded-md border border-[#E4E4DF] bg-white py-1.5 pl-8 pr-2.5 text-base sm:text-xs font-mono text-[#171717] placeholder-[#A3A39C] focus:border-[#171717] focus:outline-none"
                  />
                </div>
              </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
              {tree.length === 0 ? (
                <p className="py-8 text-center font-mono text-xs text-[#787872]">
                  No indexed files yet.
                </p>
              ) : (
                tree.map((node) => (
                  <TreeItem
                    key={node.path}
                    node={node}
                    depth={0}
                    expanded={expanded}
                    selectedPath={fileDetail?.path || null}
                    onToggleDir={handleToggleDir}
                    onSelectFile={(path) => openFile(path)}
                  />
                ))
              )}
            </div>
          </div>

          {/* Code Editor Pane */}
          <div
            className={`lg:col-span-6 flex-col overflow-hidden bg-white ${
              mobilePane === 'code' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            {loadingFile ? (
              <div className="flex-1 flex items-center justify-center font-mono text-xs text-[#787872]">
                <Loader2 className="h-4 w-4 animate-spin mr-2 text-[#171717]" /> Opening file…
              </div>
            ) : !fileDetail ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <FileCode2 className="h-8 w-8 stroke-[1.25] text-[#CFCFC8] mb-3" />
                <p className="text-sm font-medium text-[#171717]">Select a file to inspect</p>
                <p className="mt-1 text-xs text-[#787872] max-w-xs">
                  Or click any source citation inside the AI Assistant to jump straight to the referenced lines.
                </p>
              </div>
            ) : (
              <>
                {/* Editor Tab Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4DF] px-4 py-2.5 bg-[#F8F8F6]/70">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-medium text-[#171717]">
                      {fileDetail.path}
                    </p>
                    <p className="font-mono text-[10px] text-[#787872]">
                      {fileDetail.language} · {fileDetail.line_count} lines · {fileDetail.chunk_count} chunks
                    </p>
                  </div>
                  <button
                    disabled={summarizing}
                    onClick={() => handleSummarizeFile()}
                    className="btn-secondary text-xs py-1 px-2.5"
                  >
                    {summarizing ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3 stroke-[1.5]" />
                    )}
                    Summarize
                  </button>
                </div>

                {summaryText && (
                  <div className="border-b border-[#C8F169] bg-[#F2FAD8]/45 px-4 py-3 text-xs markdown-body max-h-48 overflow-y-auto">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#3C4F08] mb-1">
                      AI Summary
                    </p>
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{summaryText}</ReactMarkdown>
                  </div>
                )}

                {fileDetail.indexing_status === 'skipped' ? (
                  <div className="p-8 text-center text-xs text-[#787872]">
                    File skipped during indexing:{' '}
                    <code className="font-mono text-[#171717] bg-[#F1F1ED] px-1.5 py-0.5 rounded">
                      {fileDetail.skip_reason}
                    </code>
                  </div>
                ) : (
                  <div className="flex-1 overflow-auto bg-white px-4 py-3 font-mono text-[12px] leading-[1.65]">
                    <Highlight
                      theme={themes.github}
                      code={fileDetail.content}
                      language={prismLanguage(fileDetail.language)}
                    >
                      {({ style, tokens, getLineProps, getTokenProps }) => (
                        <pre style={{ ...style, background: 'transparent', margin: 0 }}>
                          {tokens.map((line, i) => {
                            const lineNo = i + 1;
                            const isHighlighted =
                              lineNo >= highlightRange.start && lineNo <= highlightRange.end;
                            const isFirstHighlighted = lineNo === highlightRange.start;
                            return (
                              <div
                                key={i}
                                ref={isFirstHighlighted ? lineRef : undefined}
                                {...getLineProps({ line })}
                                className={`flex px-3 -mx-3 transition-colors ${
                                  isHighlighted
                                    ? 'bg-[#C8F169]/28 border-l-2 border-[#171717]'
                                    : 'hover:bg-[#F8F8F6] border-l-2 border-transparent'
                                }`}
                              >
                                <span
                                  className={`w-10 shrink-0 select-none pr-4 text-right text-[11px] ${
                                    isHighlighted ? 'text-[#171717] font-medium' : 'text-[#BDBDB6]'
                                  }`}
                                >
                                  {lineNo}
                                </span>
                                <span className="flex-1 whitespace-pre">
                                  {line.map((token, key) => (
                                    <span key={key} {...getTokenProps({ token })} />
                                  ))}
                                </span>
                              </div>
                            );
                          })}
                        </pre>
                      )}
                    </Highlight>
                  </div>
                )}
              </>
            )}
          </div>

          {/* AST Outline Pane */}
          <div
            className={`lg:col-span-3 flex-col border-t lg:border-t-0 lg:border-l border-[#E4E4DF] bg-[#F8F8F6]/60 overflow-hidden ${
              mobilePane === 'outline' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="border-b border-[#E4E4DF] px-4 py-3 flex items-center justify-between">
              <span className="section-kicker">Outline</span>
              <span className="font-mono text-[10px] text-[#787872]">
                {fileDetail?.symbols.length ?? 0}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {!fileDetail || fileDetail.symbols.length === 0 ? (
                <p className="text-xs text-[#787872] py-6 text-center font-mono">
                  No AST symbols
                </p>
              ) : (
                fileDetail.symbols.map((sym, idx) => (
                  <div
                    key={`${sym.name}-${sym.start_line}-${idx}`}
                    className="rounded-md border border-[#E4E4DF] bg-white p-2.5 hover:border-[#171717]/40 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        onClick={() => openFile(fileDetail.path, sym.start_line, sym.end_line)}
                        className="truncate font-mono text-[11.5px] font-medium text-[#171717] hover:underline decoration-[#C8F169] decoration-2 underline-offset-2 text-left"
                      >
                        {sym.parent ? `${sym.parent}.` : ''}
                        {sym.name}
                      </button>
                      <span className="shrink-0 font-mono text-[9.5px] uppercase tracking-wider text-[#787872]">
                        {sym.kind}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[#A3A39C]">
                      <span>L{sym.start_line}–{sym.end_line}</span>
                      <button
                        disabled={summarizing}
                        onClick={() => handleSummarizeFile(sym.name)}
                        className="text-[#52524E] hover:text-[#171717] hover:underline decoration-[#C8F169] decoration-2 underline-offset-2"
                      >
                        Explain
                      </button>
                    </div>
                  </div>
                ))
              )}

              {fileDetail && fileDetail.imports.length > 0 && (
                <div className="pt-4 mt-4 border-t border-[#E4E4DF]">
                  <p className="section-kicker mb-2">Imports ({fileDetail.imports.length})</p>
                  <div className="space-y-1">
                    {fileDetail.imports.slice(0, 20).map((imp, idx) => (
                      <p
                        key={idx}
                        className="truncate rounded bg-white border border-[#E4E4DF] px-2 py-1 font-mono text-[10px] text-[#52524E]"
                      >
                        {imp}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>
        </div>
      )}
    </div>
  );
};

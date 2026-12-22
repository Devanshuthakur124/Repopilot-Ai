import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  Circle,
  Loader2,
  AlertCircle,
  RefreshCw,
  FileCode2,
  MessageSquareCode,
  ArrowLeft,
} from 'lucide-react';
import { extractErrorMessage, repoApi, subscribeIndexingProgress } from '../services/api';
import { useRepositories } from '../context/RepoContext';
import type { IndexingJob, Repository } from '../types';
import { StatusBadge, formatRelativeTime } from '../components/StatusBadge';

const STAGES = [
  { key: 'queued', num: '01', label: 'Queued', desc: 'Preparing ingestion worker' },
  { key: 'fetching', num: '02', label: 'Fetching', desc: 'GitHub archive & SHA diff' },
  { key: 'parsing', num: '03', label: 'Tree-sitter', desc: 'AST parse & chunking' },
  { key: 'embedding', num: '04', label: 'Embedding', desc: 'Sentence Transformers' },
  { key: 'storing', num: '05', label: 'Qdrant', desc: 'Vector upsert & graph' },
  { key: 'completed', num: '06', label: 'Complete', desc: 'Ready for hybrid RAG' },
];

export const IndexingProgressPage: React.FC = () => {
  const { repoId } = useParams<{ repoId: string }>();
  const { refreshRepositories } = useRepositories();

  const [repo, setRepo] = useState<Repository | null>(null);
  const [jobs, setJobs] = useState<IndexingJob[]>([]);
  const [logs, setLogs] = useState<{ ts: string; stage: string; status: string; pct: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reindexing, setReindexing] = useState(false);

  const loadSnapshot = async () => {
    if (!repoId) return;
    try {
      const [r, j] = await Promise.all([repoApi.get(repoId), repoApi.jobs(repoId)]);
      setRepo(r);
      setJobs(j);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  useEffect(() => {
    loadSnapshot();
    if (!repoId) return;

    const controller = new AbortController();
    subscribeIndexingProgress(
      repoId,
      (payload) => {
        setRepo((prev) =>
          prev
            ? {
                ...prev,
                status: payload.status as Repository['status'],
                progress_percent: payload.progress_percent,
                current_stage: payload.stage,
                error_message: payload.error_message,
              }
            : prev
        );
        setLogs((prev) => {
          const entry = {
            ts: payload.timestamp || new Date().toISOString(),
            stage: payload.stage,
            status: payload.status,
            pct: payload.progress_percent,
          };
          if (prev.length > 0 && prev[0].stage === entry.stage && prev[0].pct === entry.pct) {
            return prev;
          }
          return [entry, ...prev].slice(0, 40);
        });
        if (payload.status === 'completed' || payload.status === 'failed') {
          loadSnapshot();
          refreshRepositories();
        }
      },
      controller.signal
    );

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoId]);

  const handleReindex = async (incremental: boolean) => {
    if (!repoId) return;
    setReindexing(true);
    setError(null);
    try {
      await repoApi.reindex(repoId, { incremental });
      await loadSnapshot();
      const controller = new AbortController();
      subscribeIndexingProgress(
        repoId,
        (payload) => {
          setRepo((prev) =>
            prev
              ? {
                  ...prev,
                  status: payload.status as Repository['status'],
                  progress_percent: payload.progress_percent,
                  current_stage: payload.stage,
                  error_message: payload.error_message,
                }
              : prev
          );
          if (payload.status === 'completed' || payload.status === 'failed') {
            loadSnapshot();
            refreshRepositories();
            controller.abort();
          }
        },
        controller.signal
      );
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setReindexing(false);
    }
  };

  const activeIndex = STAGES.findIndex((s) => s.key === repo?.status);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E4E4DF] pb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            to="/repositories"
            className="font-mono text-[11px] text-[#787872] hover:text-[#171717] inline-flex items-center gap-1 mb-3"
          >
            <ArrowLeft className="h-3.5 w-3.5 stroke-[1.5]" /> Repositories
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl sm:text-3xl font-medium font-mono tracking-tight text-[#171717] break-all">
              {repo?.full_name || 'Indexing Progress'}
            </h1>
            {repo && <StatusBadge status={repo.status} />}
          </div>
          <p className="mt-1.5 text-xs text-[#666662] font-mono">
            {repo?.current_stage || 'Connecting to SSE stream…'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={reindexing}
            onClick={() => handleReindex(true)}
            className="btn-secondary text-xs py-1.5 px-3"
          >
            <RefreshCw className={`h-3.5 w-3.5 stroke-[1.5] ${reindexing ? 'animate-spin' : ''}`} />
            Incremental Sync
          </button>
          <button
            disabled={reindexing}
            onClick={() => handleReindex(false)}
            className="btn-ghost text-xs py-1.5 px-3 border border-[#E4E4DF]"
          >
            Full Rebuild
          </button>
          {repoId && (
            <>
              <Link to={`/explorer/${repoId}`} className="btn-secondary text-xs py-1.5 px-3">
                <FileCode2 className="h-3.5 w-3.5 stroke-[1.5]" /> Explore
              </Link>
              <Link to={`/assistant/${repoId}`} className="btn-primary text-xs py-1.5 px-3">
                <MessageSquareCode className="h-3.5 w-3.5 stroke-[1.5]" /> Ask AI
              </Link>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 stroke-[1.5]" />
          {error}
        </div>
      )}

      {repo?.error_message && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#7F1D1D]">
          <p className="font-mono text-[10px] uppercase tracking-wider font-semibold text-[#991B1B] mb-1">
            Indexing Error
          </p>
          <p className="font-mono leading-relaxed">{repo.error_message}</p>
        </div>
      )}

      {/* Pipeline Progress */}
      <div className="mono-panel p-6 space-y-6">
        <div>
          <div className="flex items-center justify-between text-xs mb-2.5">
            <span className="section-kicker">Pipeline Progress</span>
            <span className="font-mono font-medium text-[#171717]">
              {repo?.progress_percent ?? 0}%
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#EFEFEB]">
            <div
              className={`h-full transition-all duration-300 rounded-full ${
                repo?.status === 'failed'
                  ? 'bg-[#DC2626]'
                  : repo?.status === 'completed'
                  ? 'bg-[#8CB828]'
                  : 'bg-[#171717]'
              }`}
              style={{ width: `${repo?.progress_percent ?? 0}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 border-t border-l border-[#E4E4DF] sm:grid-cols-3 lg:grid-cols-6 rounded-md overflow-hidden">
          {STAGES.map((st, idx) => {
            const done = repo?.status === 'completed' || (activeIndex > idx && activeIndex !== -1);
            const current = activeIndex === idx && repo?.status !== 'completed' && repo?.status !== 'failed';
            return (
              <div
                key={st.key}
                className={`border-r border-b border-[#E4E4DF] p-4 transition-colors ${
                  done
                    ? 'bg-[#F2FAD8]/45'
                    : current
                    ? 'bg-[#F8F8F6]'
                    : 'bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-[10px] text-[#787872]">{st.num}</span>
                  {done ? (
                    <CheckCircle2 className="h-3.5 w-3.5 stroke-[1.75] text-[#53720D]" />
                  ) : current ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#171717]" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 stroke-[1.5] text-[#CFCFC8]" />
                  )}
                </div>
                <p className="text-xs font-semibold text-[#171717]">{st.label}</p>
                <p className="mt-1 text-[11px] text-[#787872]">{st.desc}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Stream & Job History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="mono-panel p-5">
          <p className="section-kicker mb-3">Live Event Log (SSE)</p>
          <div className="space-y-1.5 max-h-72 overflow-y-auto font-mono text-xs">
            {logs.length === 0 ? (
              <p className="text-[#787872] py-8 text-center">Waiting for progress events…</p>
            ) : (
              logs.map((ln, idx) => (
                <div
                  key={`${ln.ts}-${idx}`}
                  className="flex items-start justify-between gap-3 rounded-md bg-[#F8F8F6] border border-[#E4E4DF] px-3 py-2"
                >
                  <span className="text-[#171717]">{ln.stage}</span>
                  <span className="shrink-0 text-[#787872]">{ln.pct}%</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="mono-panel p-5">
          <p className="section-kicker mb-3">Job History</p>
          {jobs.length === 0 ? (
            <p className="text-xs text-[#787872] py-8 text-center">No jobs recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs whitespace-nowrap">
                <thead>
                  <tr className="border-b border-[#E4E4DF] text-left font-mono text-[10px] uppercase tracking-wider text-[#787872]">
                    <th className="py-2 pr-3 font-medium">Mode</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Diff</th>
                    <th className="py-2 pr-3 font-medium">Chunks</th>
                    <th className="py-2 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4DF]">
                  {jobs.map((job) => (
                    <tr key={job.id}>
                      <td className="py-2.5 pr-3 font-mono text-[#171717]">{job.mode}</td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={job.status} />
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[#787872]">
                        +{job.files_added} ~{job.files_modified} -{job.files_deleted}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[#171717]">{job.chunks_created}</td>
                      <td className="py-2.5 font-mono text-[#787872]">
                        {job.duration_seconds != null ? `${job.duration_seconds}s` : formatRelativeTime(job.started_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

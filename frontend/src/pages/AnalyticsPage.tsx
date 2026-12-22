import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  FolderGit2,
  FileCode2,
  Layers,
  Database,
  Clock,
  Play,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { analyticsApi, extractErrorMessage, repoApi } from '../services/api';
import { useRepositories } from '../context/RepoContext';
import type { AnalyticsOverview, EvaluationRun } from '../types';
import { StatusBadge, formatRelativeTime, languageColor } from '../components/StatusBadge';

const DEFAULT_EVAL_JSON = JSON.stringify(
  [
    { question: 'How does authentication work?', expected_files: ['auth'] },
    { question: 'Where is the database connection established?', expected_files: ['db', 'database', 'mongo'] },
  ],
  null,
  2
);

export const AnalyticsPage: React.FC = () => {
  const { selectedRepoId, repositories } = useRepositories();
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [evalJson, setEvalJson] = useState(DEFAULT_EVAL_JSON);
  const [evalMode, setEvalMode] = useState<'hybrid' | 'dense' | 'lexical'>('hybrid');
  const [evalRerank, setEvalRerank] = useState(true);
  const [evalFaithfulness, setEvalFaithfulness] = useState(false);
  const [runningEval, setRunningEval] = useState(false);
  const [evalRuns, setEvalRuns] = useState<EvaluationRun[]>([]);
  const [evalError, setEvalError] = useState<string | null>(null);

  useEffect(() => {
    analyticsApi
      .overview()
      .then(setData)
      .catch((err) => setError(extractErrorMessage(err)));
  }, []);

  useEffect(() => {
    if (!selectedRepoId) {
      setEvalRuns([]);
      return;
    }
    repoApi
      .evaluations(selectedRepoId)
      .then(setEvalRuns)
      .catch(() => {});
  }, [selectedRepoId]);

  const handleRunEvaluation = async () => {
    if (!selectedRepoId) return;
    setEvalError(null);
    let dataset: { question: string; expected_files: string[] }[];
    try {
      dataset = JSON.parse(evalJson);
      if (!Array.isArray(dataset) || dataset.length === 0) throw new Error('Dataset must be a non-empty array.');
    } catch (e) {
      setEvalError(`Invalid evaluation JSON: ${(e as Error).message}`);
      return;
    }
    setRunningEval(true);
    try {
      const run = await repoApi.evaluate(selectedRepoId, {
        repo_id: selectedRepoId,
        dataset,
        top_k: 8,
        search_mode: evalMode,
        use_reranking: evalRerank,
        evaluate_faithfulness: evalFaithfulness,
      });
      setEvalRuns((prev) => [run, ...prev]);
    } catch (err) {
      setEvalError(extractErrorMessage(err));
    } finally {
      setRunningEval(false);
    }
  };

  const pieData = data
    ? [
        { name: 'Completed', value: data.indexing_success_count, color: '#8CB828' },
        { name: 'Failed', value: data.indexing_failure_count, color: '#171717' },
        { name: 'Active', value: data.indexing_in_progress_count, color: '#CFCFC8' },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <div className="space-y-8">
      <div className="border-b border-[#E4E4DF] pb-6">
        <p className="section-kicker mb-2">Telemetry &amp; Benchmarks</p>
        <h1 className="text-3xl sm:text-4xl font-medium tracking-[-0.035em] text-[#171717]">
          Analytics
        </h1>
        <p className="mt-1.5 text-sm text-[#666662]">
          Real metrics computed from MongoDB records, indexing jobs, and live retrieval latency logs.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 stroke-[1.5]" />
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 border-t border-l border-[#E4E4DF] lg:grid-cols-5 bg-white rounded-lg overflow-hidden">
        {[
          { label: 'Repositories', value: data?.total_repositories ?? 0, icon: FolderGit2 },
          { label: 'Files Indexed', value: data?.total_files_indexed ?? 0, icon: FileCode2 },
          { label: 'Code Chunks', value: data?.total_code_chunks ?? 0, icon: Layers },
          { label: 'Vectors', value: data?.total_embeddings ?? 0, icon: Database },
          {
            label: 'Avg Latency',
            value:
              data?.average_retrieval_latency_ms != null
                ? `${data.average_retrieval_latency_ms}ms`
                : '—',
            icon: Clock,
          },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="border-r border-b border-[#E4E4DF] p-4 sm:p-5">
            <div className="flex items-center justify-between text-[#787872] text-[11px] sm:text-xs gap-2">
              <span className="truncate">{label}</span>
              <Icon className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />
            </div>
            <p className="mt-2.5 sm:mt-3 font-mono text-xl sm:text-2xl font-medium tracking-tight text-[#171717]">{value}</p>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="mono-panel p-6 lg:col-span-2">
          <p className="section-kicker mb-5">Language Distribution</p>
          {!data || data.language_distribution.length === 0 ? (
            <p className="py-16 text-center font-mono text-xs text-[#787872]">
              No indexed language statistics yet.
            </p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.language_distribution}>
                  <XAxis dataKey="language" stroke="#A3A39C" fontSize={11} tickLine={false} axisLine={{ stroke: '#E4E4DF' }} />
                  <YAxis stroke="#A3A39C" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ fill: '#F8F8F6' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E4E4DF',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#171717',
                      boxShadow: '0 2px 6px rgba(23,23,23,0.06)',
                    }}
                  />
                  <Bar dataKey="files" radius={[3, 3, 0, 0]}>
                    {data.language_distribution.map((entry) => (
                      <Cell key={entry.language} fill={languageColor(entry.language)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="mono-panel p-6">
          <p className="section-kicker mb-5">Indexing Outcomes</p>
          {pieData.length === 0 ? (
            <p className="py-16 text-center font-mono text-xs text-[#787872]">
              No indexing jobs recorded yet.
            </p>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center">
              <ResponsiveContainer width="100%" height={190}>
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={74}
                    paddingAngle={2}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E4E4DF',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#171717',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex flex-wrap gap-4 font-mono text-[11px] text-[#52524E] mt-2">
                {pieData.map((p) => (
                  <span key={p.name} className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
                    {p.name} {p.value}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Jobs & Conversations */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="mono-panel p-6">
          <p className="section-kicker mb-4">Recent Indexing Jobs</p>
          {!data || data.recent_jobs.length === 0 ? (
            <p className="font-mono text-xs text-[#787872] py-8 text-center">No jobs yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs whitespace-nowrap">
                <thead>
                  <tr className="border-b border-[#E4E4DF] text-left font-mono text-[10px] uppercase tracking-wider text-[#787872]">
                    <th className="py-2 pr-3 font-medium">Repository</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Chunks</th>
                    <th className="py-2 font-medium">Started</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4DF]">
                  {data.recent_jobs.map((j) => (
                    <tr key={j.id}>
                      <td className="py-2.5 pr-3 font-mono text-[#171717]">{j.repo_name}</td>
                      <td className="py-2.5 pr-3"><StatusBadge status={j.status} /></td>
                      <td className="py-2.5 pr-3 font-mono text-[#52524E]">{j.chunks_created}</td>
                      <td className="py-2.5 font-mono text-[#787872]">{formatRelativeTime(j.started_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="mono-panel p-6">
          <p className="section-kicker mb-4">Recent Conversations</p>
          {!data || data.recent_conversations.length === 0 ? (
            <p className="font-mono text-xs text-[#787872] py-8 text-center">No conversations yet.</p>
          ) : (
            <div className="divide-y divide-[#E4E4DF]">
              {data.recent_conversations.map((c) => (
                <div key={c.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#171717]">{c.title}</p>
                    <p className="font-mono text-[10px] text-[#787872]">{c.repo_name}</p>
                  </div>
                  <span className="font-mono text-[11px] text-[#787872] shrink-0 ml-3">{c.message_count} msgs</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* RAG Evaluation Lab */}
      <div className="mono-panel p-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="section-kicker mb-1">Benchmarking</p>
            <h2 className="text-base font-semibold tracking-tight text-[#171717]">
              RAG Evaluation Runner
            </h2>
            <p className="text-xs text-[#787872] mt-0.5">
              Measure Hit@K, MRR, Context Precision, Context Recall, Latency, and optional Groq Faithfulness.
            </p>
          </div>
          <span className="font-mono text-xs text-[#52524E]">
            active: {repositories.find((r) => r.id === selectedRepoId)?.full_name || 'none'}
          </span>
        </div>

        {evalError && (
          <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
            {evalError}
          </div>
        )}

        <textarea
          value={evalJson}
          onChange={(e) => setEvalJson(e.target.value)}
          rows={5}
          className="input-field font-mono text-base sm:text-xs bg-[#F8F8F6]"
        />

        <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs">
          <select
            value={evalMode}
            onChange={(e) => setEvalMode(e.target.value as 'hybrid' | 'dense' | 'lexical')}
            className="rounded-md border border-[#E4E4DF] bg-white px-2.5 py-1.5 font-mono text-[#171717]"
          >
            <option value="hybrid">Hybrid (RRF)</option>
            <option value="dense">Dense Vector</option>
            <option value="lexical">BM25 Lexical</option>
          </select>
          <label className="flex items-center gap-2 text-[#52524E] cursor-pointer">
            <input type="checkbox" checked={evalRerank} onChange={(e) => setEvalRerank(e.target.checked)} className="accent-[#171717]" />
            Reranking
          </label>
          <label className="flex items-center gap-2 text-[#52524E] cursor-pointer">
            <input type="checkbox" checked={evalFaithfulness} onChange={(e) => setEvalFaithfulness(e.target.checked)} className="accent-[#171717]" />
            LLM Faithfulness Judge
          </label>
          <button
            disabled={runningEval || !selectedRepoId}
            onClick={handleRunEvaluation}
            className="btn-primary text-xs w-full sm:w-auto sm:ml-auto py-2"
          >
            {runningEval ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 stroke-[1.5]" />}
            Run Evaluation
          </button>
        </div>

        {evalRuns.length > 0 && (
          <div className="overflow-x-auto pt-3 border-t border-[#E4E4DF]">
            <table className="w-full text-xs font-mono whitespace-nowrap">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-[#787872] border-b border-[#E4E4DF]">
                  <th className="py-2 pr-3 font-medium">Mode</th>
                  <th className="py-2 pr-3 font-medium">Hit@K</th>
                  <th className="py-2 pr-3 font-medium">MRR</th>
                  <th className="py-2 pr-3 font-medium">Precision</th>
                  <th className="py-2 pr-3 font-medium">Recall</th>
                  <th className="py-2 pr-3 font-medium">Faithfulness</th>
                  <th className="py-2 font-medium">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4DF]">
                {evalRuns.map((run) => (
                  <tr key={run.id}>
                    <td className="py-2.5 pr-3 text-[#171717] font-medium">
                      {run.search_mode}{run.use_reranking ? '+rerank' : ''}
                    </td>
                    <td className="py-2.5 pr-3">{run.summary_metrics.hit_rate_at_k ?? '—'}</td>
                    <td className="py-2.5 pr-3">{run.summary_metrics.avg_mrr ?? '—'}</td>
                    <td className="py-2.5 pr-3">{run.summary_metrics.avg_context_precision ?? '—'}</td>
                    <td className="py-2.5 pr-3">{run.summary_metrics.avg_context_recall ?? '—'}</td>
                    <td className="py-2.5 pr-3">{run.summary_metrics.avg_faithfulness ?? '—'}</td>
                    <td className="py-2.5 text-[#787872]">{run.summary_metrics.avg_latency_ms ?? '—'}ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

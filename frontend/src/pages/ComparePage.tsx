import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { GitCompare, Loader2, AlertCircle, Sparkles } from 'lucide-react';
import { extractErrorMessage, repoApi } from '../services/api';
import { useRepositories } from '../context/RepoContext';
import type { CompareResponse } from '../types';
import { EmptyState } from '../components/EmptyState';

export const ComparePage: React.FC = () => {
  const { repositories } = useRepositories();
  const [repoA, setRepoA] = useState(repositories[0]?.id || '');
  const [repoB, setRepoB] = useState(repositories[1]?.id || '');
  const [includeAI, setIncludeAI] = useState(true);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CompareResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCompare = async () => {
    if (!repoA || !repoB) return;
    setError(null);
    setLoading(true);
    try {
      const res = await repoApi.compare({
        repo_id_a: repoA,
        repo_id_b: repoB,
        include_ai_analysis: includeAI,
      });
      setResult(res);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  if (repositories.length < 2) {
    return (
      <EmptyState
        icon={GitCompare}
        title="Connect at least two repositories"
        description="Repository comparison contrasts language stacks, symbol density, dependency edges, and architectural patterns between two indexed codebases."
      />
    );
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-[#E4E4DF] pb-6">
        <p className="section-kicker mb-2">Differential Analysis</p>
        <h1 className="text-3xl sm:text-4xl font-medium tracking-[-0.035em] text-[#171717]">
          Compare
        </h1>
      </div>

      <div className="mono-panel p-5 flex flex-wrap items-end gap-4">
        <div className="flex-1 min-w-[200px]">
          <label className="section-kicker block mb-2">Repository A</label>
          <select value={repoA} onChange={(e) => setRepoA(e.target.value)} className="input-field font-mono text-xs">
            <option value="">Select repository A</option>
            {repositories.map((r) => (
              <option key={r.id} value={r.id}>{r.full_name}</option>
            ))}
          </select>
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="section-kicker block mb-2">Repository B</label>
          <select value={repoB} onChange={(e) => setRepoB(e.target.value)} className="input-field font-mono text-xs">
            <option value="">Select repository B</option>
            {repositories.map((r) => (
              <option key={r.id} value={r.id}>{r.full_name}</option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 text-xs text-[#52524E] pb-2.5 cursor-pointer">
          <input type="checkbox" checked={includeAI} onChange={(e) => setIncludeAI(e.target.checked)} className="accent-[#171717]" />
          Include AI analysis
        </label>
        <button
          disabled={loading || !repoA || !repoB || repoA === repoB}
          onClick={handleCompare}
          className="btn-primary text-xs py-2.5 px-5 w-full sm:w-auto"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitCompare className="h-3.5 w-3.5 stroke-[1.5]" />}
          Compare
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 stroke-[1.5]" />
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-6">
          <div className="mono-panel overflow-x-auto">
            <table className="w-full text-xs whitespace-nowrap">
              <thead>
                <tr className="border-b border-[#E4E4DF] bg-[#F8F8F6] text-left font-mono text-[10px] uppercase tracking-wider text-[#787872]">
                  <th className="px-5 py-3 font-medium">Metric</th>
                  <th className="px-5 py-3 font-medium text-[#171717]">{result.repo_a.full_name}</th>
                  <th className="px-5 py-3 font-medium text-[#171717]">{result.repo_b.full_name}</th>
                  <th className="px-5 py-3 font-medium">Delta (A − B)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4DF] font-mono">
                {[
                  { label: 'Indexed Files', a: result.repo_a.indexed_files, b: result.repo_b.indexed_files, d: result.structural_diff.files_delta },
                  { label: 'Total Lines', a: result.repo_a.total_lines, b: result.repo_b.total_lines, d: result.structural_diff.lines_delta },
                  { label: 'AST Symbols', a: result.repo_a.total_symbols, b: result.repo_b.total_symbols, d: result.structural_diff.symbols_delta },
                  { label: 'Semantic Chunks', a: result.repo_a.total_chunks, b: result.repo_b.total_chunks, d: result.structural_diff.chunks_delta },
                ].map((row) => (
                  <tr key={row.label}>
                    <td className="px-5 py-3 text-[#52524E] font-sans">{row.label}</td>
                    <td className="px-5 py-3 text-[#171717] font-medium">{row.a.toLocaleString()}</td>
                    <td className="px-5 py-3 text-[#171717] font-medium">{row.b.toLocaleString()}</td>
                    <td className="px-5 py-3 text-[#787872]">{row.d > 0 ? `+${row.d}` : row.d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="mono-panel p-5">
              <p className="section-kicker mb-3">Shared Languages</p>
              <div className="flex flex-wrap gap-1.5">
                {result.structural_diff.shared_languages.length === 0 ? (
                  <span className="font-mono text-xs text-[#787872]">None</span>
                ) : result.structural_diff.shared_languages.map((l) => (
                  <span key={l} className="badge font-mono border-[#C8F169] bg-[#F2FAD8] text-[#2F3F07]">{l}</span>
                ))}
              </div>
            </div>
            <div className="mono-panel p-5">
              <p className="section-kicker mb-3">Unique to A</p>
              <div className="flex flex-wrap gap-1.5">
                {result.structural_diff.unique_to_a.length === 0 ? (
                  <span className="font-mono text-xs text-[#787872]">None</span>
                ) : result.structural_diff.unique_to_a.map((l) => (
                  <span key={l} className="badge font-mono">{l}</span>
                ))}
              </div>
            </div>
            <div className="mono-panel p-5">
              <p className="section-kicker mb-3">Unique to B</p>
              <div className="flex flex-wrap gap-1.5">
                {result.structural_diff.unique_to_b.length === 0 ? (
                  <span className="font-mono text-xs text-[#787872]">None</span>
                ) : result.structural_diff.unique_to_b.map((l) => (
                  <span key={l} className="badge font-mono">{l}</span>
                ))}
              </div>
            </div>
          </div>

          {result.ai_analysis && (
            <div className="mono-panel p-7 markdown-body border-l-2 border-l-[#C8F169]">
              <p className="section-kicker flex items-center gap-1.5 mb-3 text-[#3C4F08]">
                <Sparkles className="h-3.5 w-3.5 stroke-[1.5]" /> Architectural Comparison
              </p>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{result.ai_analysis}</ReactMarkdown>
            </div>
          )}
          {result.ai_analysis_error && (
            <div className="rounded-md border border-[#E4E4DF] bg-[#F8F8F6] p-3 font-mono text-xs text-[#52524E]">
              {result.ai_analysis_error}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FolderGit2,
  Plus,
  RefreshCw,
  Trash2,
  FileCode2,
  MessageSquareCode,
  Activity,
  Lock,
  Globe,
  Github,
  Loader2,
  AlertCircle,
  ArrowUpRight,
} from 'lucide-react';
import { extractErrorMessage, githubApi, repoApi } from '../services/api';
import { useRepositories } from '../context/RepoContext';
import type { GitHubRepoOption, GitHubStatus } from '../types';
import { StatusBadge, formatRelativeTime, languageColor } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';

export const RepositoriesPage: React.FC = () => {
  const { repositories, refreshRepositories, setSelectedRepoId } = useRepositories();
  const navigate = useNavigate();

  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [ghStatus, setGhStatus] = useState<GitHubStatus | null>(null);
  const [oauthRepos, setOauthRepos] = useState<GitHubRepoOption[]>([]);
  const [loadingOAuthRepos, setLoadingOAuthRepos] = useState(false);
  const [busyRepoId, setBusyRepoId] = useState<string | null>(null);

  useEffect(() => {
    githubApi
      .status()
      .then((s) => {
        setGhStatus(s);
        if (s.connected) {
          setLoadingOAuthRepos(true);
          githubApi
            .listRepos()
            .then(setOauthRepos)
            .catch(() => {})
            .finally(() => setLoadingOAuthRepos(false));
        }
      })
      .catch(() => {});
  }, []);

  const handleConnect = async (e: React.FormEvent, overrideUrl?: string, useOAuth = false) => {
    e.preventDefault();
    const targetUrl = (overrideUrl ?? repoUrl).trim();
    if (!targetUrl) return;
    setError(null);
    setSuccess(null);
    setConnecting(true);
    try {
      const created = await repoApi.connect({
        repo_url: targetUrl,
        branch: overrideUrl ? undefined : branch.trim() || undefined,
        use_github_oauth: useOAuth,
        auto_index: true,
      });
      setRepoUrl('');
      setBranch('');
      setSelectedRepoId(created.id);
      await refreshRepositories();
      setSuccess(`Connected ${created.full_name}. Indexing started.`);
      navigate(`/repositories/${created.id}/indexing`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setConnecting(false);
    }
  };

  const handleStartOAuth = async () => {
    setError(null);
    try {
      const { authorization_url } = await githubApi.startOAuth();
      window.location.href = authorization_url;
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleReindex = async (repoId: string, incremental: boolean) => {
    setBusyRepoId(repoId);
    setError(null);
    try {
      await repoApi.reindex(repoId, { incremental });
      await refreshRepositories();
      navigate(`/repositories/${repoId}/indexing`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusyRepoId(null);
    }
  };

  const handleDelete = async (repoId: string, fullName: string) => {
    if (!window.confirm(`Delete '${fullName}' and remove all indexed files, chat history, and Qdrant vectors?`)) {
      return;
    }
    setBusyRepoId(repoId);
    setError(null);
    try {
      await repoApi.remove(repoId);
      await refreshRepositories();
      setSuccess(`Removed ${fullName} and cleaned up all associated vectors.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusyRepoId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-[#E4E4DF] pb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-kicker mb-2">Index &amp; Manage</p>
          <h1 className="text-3xl sm:text-4xl font-medium tracking-[-0.035em] text-[#171717]">
            Repositories
          </h1>
        </div>
        {ghStatus && (
          ghStatus.connected ? (
            <span className="badge font-mono border-[#C8F169] bg-[#F2FAD8] text-[#2F3F07]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#6E9416]" />
              @{ghStatus.github_username}
            </span>
          ) : (
            <button onClick={handleStartOAuth} className="btn-secondary text-xs py-2 px-3">
              <Github className="h-3.5 w-3.5 stroke-[1.5]" />
              Connect GitHub OAuth
            </button>
          )
        )}
      </div>

      {/* Connect Form */}
      <div className="mono-panel p-4 sm:p-6">
        <p className="section-kicker mb-4">Connect Repository URL</p>

        {error && (
          <div className="mb-4 flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 stroke-[1.5]" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-[#C8F169] bg-[#F2FAD8] p-3 text-xs text-[#2F3F07]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#6E9416]" />
            <span>{success}</span>
          </div>
        )}

        <form onSubmit={(e) => handleConnect(e)} className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-7">
            <input
              type="url"
              required
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repository"
              className="input-field font-mono text-base sm:text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="branch (auto)"
              className="input-field font-mono text-base sm:text-xs"
            />
          </div>
          <div className="md:col-span-3">
            <button type="submit" disabled={connecting} className="btn-primary w-full py-2.5 text-xs">
              {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5 stroke-[1.75]" />}
              Connect &amp; Index
            </button>
          </div>
        </form>

        {/* OAuth Private Repo Picker */}
        {ghStatus?.connected && oauthRepos.length > 0 && (
          <div className="mt-5 pt-5 border-t border-[#E4E4DF]">
            <p className="font-mono text-[11px] text-[#787872] mb-2.5">
              From @{ghStatus.github_username} ({oauthRepos.length}):
            </p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {oauthRepos.slice(0, 14).map((opt) => (
                <button
                  key={opt.full_name}
                  type="button"
                  disabled={connecting}
                  onClick={(e) => handleConnect(e, opt.html_url, true)}
                  className="shrink-0 flex items-center gap-1.5 rounded-md border border-[#E4E4DF] bg-[#F8F8F6] px-2.5 py-1.5 text-[11px] font-mono text-[#171717] hover:border-[#171717]/40 hover:bg-white transition-colors"
                >
                  {opt.private ? (
                    <Lock className="h-3 w-3 stroke-[1.5] text-[#52524E]" />
                  ) : (
                    <Globe className="h-3 w-3 stroke-[1.5] text-[#787872]" />
                  )}
                  {opt.full_name}
                </button>
              ))}
            </div>
          </div>
        )}
        {loadingOAuthRepos && (
          <p className="mt-3 font-mono text-xs text-[#787872] flex items-center gap-2">
            <Loader2 className="h-3 w-3 animate-spin" /> Fetching GitHub repositories…
          </p>
        )}
      </div>

      {/* Repo Cards */}
      {repositories.length === 0 ? (
        <EmptyState
          icon={FolderGit2}
          title="No connected repositories"
          description="Paste a public GitHub URL above or select from your OAuth repositories to parse AST symbols and build your vector index."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {repositories.map((repo, idx) => {
            const topLangs = Object.entries(repo.stats.languages || {}).slice(0, 5);
            const totalLangFiles = topLangs.reduce((sum, [, count]) => sum + count, 0) || 1;
            const isBusy = busyRepoId === repo.id;
            return (
              <motion.div
                key={repo.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: idx * 0.04, ease: 'easeOut' }}
                whileHover={{ y: -2 }}
                className="group mono-panel-hover p-6 flex flex-col justify-between gap-5 relative overflow-hidden"
              >
                {/* Minimal geometric accent notch */}
                <div
                  className={`absolute top-0 left-0 h-full w-[3px] transition-colors ${
                    repo.status === 'completed'
                      ? 'bg-[#C8F169]'
                      : repo.status === 'failed'
                      ? 'bg-[#DC2626]'
                      : 'bg-[#E4E4DF] group-hover:bg-[#171717]'
                  }`}
                />

                <div className="space-y-4 pl-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-[#A3A39C]">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {repo.is_private ? (
                          <Lock className="h-3.5 w-3.5 stroke-[1.5] text-[#52524E] shrink-0" />
                        ) : (
                          <Globe className="h-3.5 w-3.5 stroke-[1.5] text-[#A3A39C] shrink-0" />
                        )}
                        <h3 className="truncate font-mono text-sm font-medium text-[#171717]">
                          {repo.full_name}
                        </h3>
                        <a
                          href={repo.repo_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#A3A39C] hover:text-[#171717] transition-colors"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5 stroke-[1.5]" />
                        </a>
                      </div>
                      <p className="mt-1.5 text-xs text-[#787872] line-clamp-2 leading-relaxed">
                        {repo.description || 'No description provided.'}
                      </p>
                    </div>
                    <StatusBadge status={repo.status} />
                  </div>

                  {/* Geometric hairline stats row (2x2 on phones, 4x1 on sm+) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#E4E4DF] rounded-md bg-[#F8F8F6] overflow-hidden">
                    {[
                      { label: 'branch', value: repo.selected_branch },
                      { label: 'files', value: repo.stats.indexed_files },
                      { label: 'chunks', value: repo.stats.total_chunks },
                      { label: 'indexed', value: formatRelativeTime(repo.last_indexed_at) },
                    ].map((st, sIdx) => (
                      <div
                        key={st.label}
                        className={`px-2.5 py-2 border-[#E4E4DF] ${
                          sIdx % 2 === 1 ? 'border-l' : 'sm:border-l sm:first:border-l-0'
                        } ${sIdx >= 2 ? 'border-t sm:border-t-0' : ''}`}
                      >
                        <p className="font-mono text-[9px] uppercase tracking-wider text-[#787872]">{st.label}</p>
                        <p className="mt-0.5 truncate font-mono text-xs font-medium text-[#171717]">
                          {st.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Restrained monochrome language strip */}
                  {topLangs.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex h-1 overflow-hidden bg-[#EFEFEB] rounded-full">
                        {topLangs.map(([lang, cnt]) => (
                          <div
                            key={lang}
                            style={{
                              width: `${(cnt / totalLangFiles) * 100}%`,
                              backgroundColor: languageColor(lang),
                            }}
                            title={`${lang}: ${cnt} files`}
                          />
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-[#787872]">
                        {topLangs.map(([lang, cnt]) => (
                          <span key={lang} className="inline-flex items-center gap-1.5">
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: languageColor(lang) }}
                            />
                            {lang} {cnt}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {repo.error_message && (
                    <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 font-mono text-[11px] text-[#991B1B]">
                      {repo.error_message}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E4E4DF] pl-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/explorer/${repo.id}`}
                      onClick={() => setSelectedRepoId(repo.id)}
                      className="btn-secondary text-xs py-1.5 px-3"
                    >
                      <FileCode2 className="h-3.5 w-3.5 stroke-[1.5]" />
                      Explore
                    </Link>
                    <Link
                      to={`/assistant/${repo.id}`}
                      onClick={() => setSelectedRepoId(repo.id)}
                      className="btn-primary text-xs py-1.5 px-3"
                    >
                      <MessageSquareCode className="h-3.5 w-3.5 stroke-[1.5]" />
                      Ask AI
                    </Link>
                    <Link
                      to={`/repositories/${repo.id}/indexing`}
                      onClick={() => setSelectedRepoId(repo.id)}
                      className="btn-ghost text-xs py-1.5 px-2.5"
                    >
                      <Activity className="h-3.5 w-3.5 stroke-[1.5]" />
                      Log
                    </Link>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      disabled={isBusy}
                      onClick={() => handleReindex(repo.id, true)}
                      title="Incremental re-index"
                      className="btn-ghost p-1.5 text-[#787872] hover:text-[#171717]"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 stroke-[1.5] ${isBusy ? 'animate-spin' : ''}`} />
                    </button>
                    <button
                      disabled={isBusy}
                      onClick={() => handleDelete(repo.id, repo.full_name)}
                      title="Delete repository & vectors"
                      className="btn-ghost p-1.5 text-[#787872] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                    </button>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};

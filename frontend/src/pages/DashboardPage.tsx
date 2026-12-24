import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FolderGit2,
  FileCode2,
  Layers,
  Database,
  Plus,
  MessageSquareCode,
  ArrowUpRight,
  Clock,
} from 'lucide-react';
import { analyticsApi, healthApi } from '../services/api';
import { useRepositories } from '../context/RepoContext';
import type { AnalyticsOverview, HealthStatus } from '../types';
import { StatusBadge, formatRelativeTime } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';

export const DashboardPage: React.FC = () => {
  const { repositories, setSelectedRepoId } = useRepositories();
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    healthApi.check().then(setHealth).catch(() => {});
    analyticsApi
      .overview()
      .then(setAnalytics)
      .catch(() => setError('Unable to load analytics metrics right now.'));
  }, []);

  const kpis = [
    { label: 'Repositories', value: analytics?.total_repositories ?? repositories.length, icon: FolderGit2 },
    { label: 'Files Indexed', value: analytics?.total_files_indexed ?? 0, icon: FileCode2 },
    { label: 'Semantic Chunks', value: analytics?.total_code_chunks ?? 0, icon: Layers },
    { label: 'Qdrant Vectors', value: analytics?.total_embeddings ?? 0, icon: Database },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E4DF] pb-6">
        <div>
          <p className="section-kicker mb-2">Dashboard</p>
          <h1 className="text-3xl sm:text-4xl font-medium tracking-[-0.035em] text-[#171717]">
            Overview
          </h1>
        </div>
        <Link to="/repositories" className="btn-primary text-xs py-2.5 px-4">
          <Plus className="h-3.5 w-3.5 stroke-[1.75]" />
          Connect Repository
        </Link>
      </div>

      {/* Minimal Infrastructure Strip */}
      {health && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-[#E4E4DF] pb-5 font-mono text-[11px] text-[#52524E]">
          <span className="text-[#787872] uppercase tracking-wider">Services</span>
          {[
            { label: 'mongodb', ok: health.services.mongodb.status === 'ok', detail: health.services.mongodb.status },
            { label: 'qdrant', ok: health.services.qdrant.status === 'ok', detail: health.services.qdrant.status },
            { label: 'groq', ok: health.services.groq.configured, detail: health.services.groq.configured ? 'ready' : 'missing' },
            { label: 'oauth', ok: health.services.github_oauth.configured, detail: health.services.github_oauth.configured ? 'ready' : 'optional' },
          ].map((svc) => (
            <span key={svc.label} className="inline-flex items-center gap-2">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  svc.ok ? 'bg-[#8CB828] ring-2 ring-[#C8F169]/60' : 'bg-[#CFCFC8]'
                }`}
              />
              <span className="text-[#171717]">{svc.label}</span>
              <span className="text-[#787872]">{svc.detail}</span>
            </span>
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-[#E4E4DF] bg-white p-3 text-xs text-[#52524E]">
          {error}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 border-t border-l border-[#E4E4DF] lg:grid-cols-4 bg-white rounded-lg overflow-hidden">
        {kpis.map(({ label, value, icon: Icon }, i) => (
          <motion.div
            key={label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: i * 0.04, ease: 'easeOut' }}
            className="border-r border-b border-[#E4E4DF] p-4 sm:p-6 transition-colors hover:bg-[#F8F8F6]/70"
          >
            <div className="flex items-center justify-between text-[#787872] gap-2">
              <span className="text-[11px] sm:text-xs font-medium truncate">{label}</span>
              <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 stroke-[1.5]" />
            </div>
            <p className="mt-3 sm:mt-4 font-mono text-2xl sm:text-3xl font-medium tracking-tight text-[#171717]">
              {value.toLocaleString()}
            </p>
          </motion.div>
        ))}
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-tight text-[#171717]">
              Connected Repositories
            </h2>
            <Link
              to="/repositories"
              className="font-mono text-xs text-[#52524E] hover:text-[#171717] inline-flex items-center gap-1"
            >
              View all <ArrowUpRight className="h-3.5 w-3.5 stroke-[1.5]" />
            </Link>
          </div>

          {repositories.length === 0 ? (
            <EmptyState
              icon={FolderGit2}
              title="No repositories connected"
              description="Connect a public GitHub URL or authorize GitHub OAuth for private repositories to start Tree-sitter parsing and vector indexing."
              action={
                <Link to="/repositories" className="btn-primary text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  Connect repository
                </Link>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {repositories.slice(0, 6).map((repo, idx) => (
                <motion.div
                  key={repo.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: idx * 0.04, ease: 'easeOut' }}
                  whileHover={{ y: -2 }}
                  className="group mono-panel-hover p-5 flex flex-col justify-between gap-4 relative"
                >
                  {/* Minimal geometric corner index */}
                  <span className="absolute top-3 right-3 font-mono text-[10px] text-[#C4C4BD]">
                    0{idx + 1}
                  </span>

                  <div className="space-y-2 pr-6">
                    <Link
                      to={`/explorer/${repo.id}`}
                      onClick={() => setSelectedRepoId(repo.id)}
                      className="block font-mono text-[13px] font-medium text-[#171717] group-hover:underline decoration-[#C8F169] decoration-2 underline-offset-4 truncate"
                    >
                      {repo.full_name}
                    </Link>
                    <p className="text-xs text-[#787872] line-clamp-2 leading-relaxed">
                      {repo.description || 'No repository description.'}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-[#E4E4DF]">
                    <StatusBadge status={repo.status} />
                    <div className="flex items-center gap-3 text-[11px] font-mono text-[#787872]">
                      <span>{repo.stats.indexed_files}f</span>
                      <Link
                        to={`/assistant/${repo.id}`}
                        onClick={() => setSelectedRepoId(repo.id)}
                        className="text-[#171717] hover:underline decoration-[#C8F169] decoration-2 underline-offset-2 inline-flex items-center gap-1"
                      >
                        <MessageSquareCode className="h-3.5 w-3.5 stroke-[1.5]" />
                        Chat
                      </Link>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activity */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold tracking-tight text-[#171717]">Recent Activity</h2>
          <div className="mono-panel divide-y divide-[#E4E4DF]">
            {!analytics || analytics.recent_activity.length === 0 ? (
              <p className="text-xs text-[#787872] py-10 px-4 text-center">
                Activity appears here after indexing a repository or starting a chat.
              </p>
            ) : (
              analytics.recent_activity.map((item, idx) => (
                <Link
                  key={`${item.type}-${idx}`}
                  to={
                    item.type === 'indexing'
                      ? `/repositories/${item.repo_id}/indexing`
                      : `/assistant/${item.repo_id}`
                  }
                  className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-[#F8F8F6] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[#171717]">{item.title}</p>
                    <p className="mt-1 flex items-center gap-1.5 font-mono text-[10px] text-[#787872]">
                      <Clock className="h-3 w-3 stroke-[1.5]" />
                      {formatRelativeTime(item.timestamp)}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-[#52524E] border border-[#E4E4DF] bg-[#F8F8F6] rounded px-1.5 py-0.5">
                    {item.status}
                  </span>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

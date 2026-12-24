import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { repoApi } from '../services/api';
import type { Repository } from '../types';
import { useAuth } from './AuthContext';

interface RepoContextValue {
  repositories: Repository[];
  selectedRepoId: string | null;
  selectedRepo: Repository | null;
  loading: boolean;
  setSelectedRepoId: (id: string | null) => void;
  refreshRepositories: () => Promise<void>;
}

const SELECTED_REPO_KEY = 'repopilot_selected_repo';
const RepoContext = createContext<RepoContextValue | null>(null);

export const RepoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [selectedRepoId, setSelectedRepoIdState] = useState<string | null>(
    () => localStorage.getItem(SELECTED_REPO_KEY)
  );
  const [loading, setLoading] = useState(false);

  const setSelectedRepoId = useCallback((id: string | null) => {
    setSelectedRepoIdState(id);
    if (id) localStorage.setItem(SELECTED_REPO_KEY, id);
    else localStorage.removeItem(SELECTED_REPO_KEY);
  }, []);

  const refreshRepositories = useCallback(async () => {
    if (!user) {
      setRepositories([]);
      return;
    }
    setLoading(true);
    try {
      const list = await repoApi.list();
      setRepositories(list);
      if (list.length > 0) {
        setSelectedRepoIdState((prev) => {
          const valid = prev && list.some((r) => r.id === prev);
          const next = valid ? prev : list[0].id;
          if (next) localStorage.setItem(SELECTED_REPO_KEY, next);
          return next;
        });
      } else {
        setSelectedRepoIdState(null);
        localStorage.removeItem(SELECTED_REPO_KEY);
      }
    } catch {
      // Keep UI responsive when backend DB is offline/unconfigured
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refreshRepositories();
  }, [refreshRepositories]);

  // Keep repository statuses fresh automatically while any indexing job is running
  const hasActiveIndexing = repositories.some((r) =>
    ['queued', 'fetching', 'parsing', 'embedding', 'storing'].includes(r.status)
  );
  useEffect(() => {
    if (!user || !hasActiveIndexing) return;
    const id = window.setInterval(() => {
      repoApi
        .list()
        .then(setRepositories)
        .catch(() => {});
    }, 4000);
    return () => window.clearInterval(id);
  }, [user, hasActiveIndexing]);

  const selectedRepo = repositories.find((r) => r.id === selectedRepoId) || null;

  return (
    <RepoContext.Provider
      value={{
        repositories,
        selectedRepoId,
        selectedRepo,
        loading,
        setSelectedRepoId,
        refreshRepositories,
      }}
    >
      {children}
    </RepoContext.Provider>
  );
};

export function useRepositories(): RepoContextValue {
  const ctx = useContext(RepoContext);
  if (!ctx) throw new Error('useRepositories must be used inside RepoProvider');
  return ctx;
}

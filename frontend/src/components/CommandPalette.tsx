import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Search,
  LayoutDashboard,
  FolderGit2,
  MessageSquareCode,
  FileCode2,
  BarChart3,
  GitCompare,
  Settings,
  CornerDownLeft,
} from 'lucide-react';
import type { Repository } from '../types';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  sublabel?: string;
  icon: React.ElementType;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  repositories: Repository[];
  onSelectRepo: (repoId: string) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  repositories,
  onSelectRepo,
}) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const go = (path: string) => () => {
      navigate(path);
      onClose();
    };
    const navItems: CommandItem[] = [
      { id: 'nav-overview', group: 'Pages', label: 'Overview', sublabel: 'Dashboard & health', icon: LayoutDashboard, action: go('/dashboard') },
      { id: 'nav-repos', group: 'Pages', label: 'Repositories', sublabel: 'Connect & manage GitHub repos', icon: FolderGit2, action: go('/repositories') },
      { id: 'nav-chat', group: 'Pages', label: 'AI Assistant', sublabel: 'Ask grounded questions', icon: MessageSquareCode, action: go('/assistant') },
      { id: 'nav-explorer', group: 'Pages', label: 'Code Explorer', sublabel: 'AST symbols & dependency graph', icon: FileCode2, action: go('/explorer') },
      { id: 'nav-analytics', group: 'Pages', label: 'Analytics', sublabel: 'Metrics & RAG evaluation', icon: BarChart3, action: go('/analytics') },
      { id: 'nav-compare', group: 'Pages', label: 'Compare', sublabel: 'Side-by-side repo diff', icon: GitCompare, action: go('/compare') },
      { id: 'nav-settings', group: 'Pages', label: 'Settings', sublabel: 'Profile, OAuth & diagnostics', icon: Settings, action: go('/settings') },
    ];
    const repoItems: CommandItem[] = repositories.map((repo) => ({
      id: `repo-${repo.id}`,
      group: 'Switch Repository',
      label: repo.full_name,
      sublabel: `${repo.stats.indexed_files} files · ${repo.status}`,
      icon: FolderGit2,
      action: () => {
        onSelectRepo(repo.id);
        navigate(`/explorer/${repo.id}`);
        onClose();
      },
    }));

    const all = [...navItems, ...repoItems];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (i) => i.label.toLowerCase().includes(q) || (i.sublabel || '').toLowerCase().includes(q)
    );
  }, [navigate, onClose, onSelectRepo, query, repositories]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % Math.max(1, items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + Math.max(1, items.length)) % Math.max(1, items.length));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].action();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-[#171717]/25 px-4 pt-[12vh] backdrop-blur-[2px]"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="w-full max-w-lg rounded-lg border border-[#E4E4DF] bg-white shadow-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
          >
            <div className="flex items-center gap-2.5 border-b border-[#E4E4DF] px-4 py-3">
              <Search className="h-4 w-4 text-[#787872] stroke-[1.5]" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to page or repository…"
                className="flex-1 bg-transparent text-base sm:text-sm text-[#171717] placeholder-[#A3A39C] focus:outline-none"
              />
              <kbd className="hidden sm:inline-block rounded border border-[#E4E4DF] bg-[#F8F8F6] px-1.5 py-0.5 font-mono text-[10px] text-[#787872]">
                ESC
              </kbd>
            </div>

            <div className="max-h-72 overflow-y-auto p-2">
              {items.length === 0 ? (
                <p className="py-8 text-center font-mono text-xs text-[#787872]">
                  No matching commands
                </p>
              ) : (
                items.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === activeIndex;
                  const showGroupHeader = idx === 0 || items[idx - 1].group !== item.group;
                  return (
                    <React.Fragment key={item.id}>
                      {showGroupHeader && (
                        <p className="px-2.5 pt-2.5 pb-1 font-mono text-[10px] uppercase tracking-wider text-[#A3A39C]">
                          {item.group}
                        </p>
                      )}
                      <button
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={item.action}
                        className={`w-full flex items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors ${
                          active ? 'bg-[#F1F1ED] text-[#171717]' : 'text-[#52524E]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border ${
                              active
                                ? 'border-[#C8F169] bg-[#F2FAD8] text-[#171717]'
                                : 'border-[#E4E4DF] bg-white text-[#787872]'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 stroke-[1.5]" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-medium text-[#171717]">
                              {item.label}
                            </span>
                            {item.sublabel && (
                              <span className="block truncate font-mono text-[10px] text-[#787872]">
                                {item.sublabel}
                              </span>
                            )}
                          </span>
                        </span>
                        {active && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[#787872]" />}
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

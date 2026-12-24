import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LayoutDashboard,
  FolderGit2,
  MessageSquareCode,
  FileCode2,
  BarChart3,
  Settings,
  GitCompare,
  LogOut,
  Menu,
  X,
  ChevronDown,
  Search,
  GitBranch,
  ArrowUpRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRepositories } from '../context/RepoContext';
import { healthApi } from '../services/api';
import { StatusBadge } from './StatusBadge';
import { RepoPilotLogo } from './RepoPilotLogo';
import { SiteFooter } from './SiteFooter';
import { CommandPalette } from './CommandPalette';
import { ErrorBoundary } from './ErrorBoundary';

interface NavEntry {
  to: string;
  label: string;
  icon: React.ElementType;
  badgeKey?: 'repos';
}

const NAV_GROUPS: { title: string; items: NavEntry[] }[] = [
  {
    title: 'Workspace',
    items: [
      { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
      { to: '/repositories', label: 'Repositories', icon: FolderGit2, badgeKey: 'repos' },
      { to: '/assistant', label: 'AI Assistant', icon: MessageSquareCode },
      { to: '/explorer', label: 'Code Explorer', icon: FileCode2 },
    ],
  },
  {
    title: 'Insights',
    items: [
      { to: '/analytics', label: 'Analytics', icon: BarChart3 },
      { to: '/compare', label: 'Compare', icon: GitCompare },
    ],
  },
  {
    title: 'System',
    items: [{ to: '/settings', label: 'Settings', icon: Settings }],
  },
];

const MOBILE_TABS = [
  { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
  { to: '/repositories', label: 'Repos', icon: FolderGit2 },
  { to: '/assistant', label: 'AI Chat', icon: MessageSquareCode },
  { to: '/explorer', label: 'Code', icon: FileCode2 },
  { to: '/analytics', label: 'Stats', icon: BarChart3 },
];

export const BrandMark: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'sm' }) => (
  <RepoPilotLogo size={size} />
);

export const AppLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const { repositories, selectedRepoId, selectedRepo, setSelectedRepoId } = useRepositories();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [apiState, setApiState] = useState<'checking' | 'ok' | 'degraded' | 'offline'>('checking');
  const location = useLocation();
  const navigate = useNavigate();

  // Real live API status indicator in sidebar footer
  useEffect(() => {
    let active = true;
    const probe = () => {
      healthApi
        .check()
        .then((res) => {
          if (active) setApiState(res.status === 'ok' ? 'ok' : 'degraded');
        })
        .catch(() => {
          if (active) setApiState('offline');
        });
    };
    probe();
    const id = window.setInterval(probe, 60000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  // Global Ctrl+K / Cmd+K Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const isIndexingActive =
    selectedRepo && ['queued', 'fetching', 'parsing', 'embedding', 'storing'].includes(selectedRepo.status);

  return (
    <div className="min-h-screen flex bg-[#F8F8F6] text-[#171717]">
      {/* Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        repositories={repositories}
        onSelectRepo={(id) => setSelectedRepoId(id)}
      />

      {/* Mobile overlay */}
      <AnimatePresence>
        {sidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-30 bg-[#171717]/20 backdrop-blur-[2px] lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[252px] transform border-r border-[#E4E4DF] bg-white transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } flex flex-col`}
      >
        {/* Brand */}
        <div className="flex h-16 items-center justify-between border-b border-[#E4E4DF] px-5">
          <Link to="/dashboard" className="flex items-center gap-2.5 group">
            <span className="transition-transform duration-200 group-hover:scale-105">
              <BrandMark />
            </span>
            <div className="leading-none">
              <span className="text-sm font-semibold tracking-tight text-[#171717]">RepoPilot</span>
              <span className="ml-1 font-mono text-[10px] uppercase tracking-wider text-[#787872]">AI</span>
            </div>
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-md p-1 text-[#787872] hover:bg-[#F1F1ED] lg:hidden"
          >
            <X className="h-4 w-4 stroke-[1.5]" />
          </button>
        </div>

        {/* Quick Command Trigger */}
        <div className="px-3 pt-4 pb-1">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="w-full flex items-center justify-between gap-2 rounded-md border border-[#E4E4DF] bg-[#F8F8F6] px-3 py-2 text-xs text-[#787872] transition-all hover:border-[#171717]/35 hover:bg-white hover:text-[#171717]"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5 stroke-[1.5]" />
              <span>Quick jump…</span>
            </span>
            <kbd className="font-mono text-[10px] rounded border border-[#E4E4DF] bg-white px-1.5 py-0.5 text-[#787872]">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Grouped Animated Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-0.5">
              <p className="px-3 pb-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#A3A39C]">
                {group.title}
              </p>
              {group.items.map(({ to, label, icon: Icon, badgeKey }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => setSidebarOpen(false)}
                  className="relative block"
                >
                  {({ isActive }) => (
                    <div
                      className={`group relative flex items-center justify-between rounded-md px-3 py-2 text-[13px] font-medium transition-colors duration-150 ${
                        isActive ? 'text-[#171717]' : 'text-[#666662] hover:text-[#171717]'
                      }`}
                    >
                      {/* Smooth sliding active background pill */}
                      {isActive && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                          className="absolute inset-0 rounded-md bg-[#F1F1ED] border border-[#E4E4DF]/90"
                        />
                      )}
                      {/* Crisp left accent bar */}
                      {isActive && (
                        <motion.span
                          layoutId="sidebar-active-bar"
                          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                          className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-[#171717]"
                        />
                      )}

                      <span className="relative z-10 flex items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 stroke-[1.6] transition-transform duration-150 group-hover:scale-105 ${
                            isActive ? 'text-[#171717]' : 'text-[#787872] group-hover:text-[#171717]'
                          }`}
                        />
                        <span>{label}</span>
                      </span>

                      <span className="relative z-10 flex items-center gap-1.5">
                        {badgeKey === 'repos' && repositories.length > 0 && (
                          <span
                            className={`font-mono text-[10px] rounded px-1.5 py-0.5 leading-none ${
                              isActive
                                ? 'bg-white border border-[#E4E4DF] text-[#171717]'
                                : 'bg-[#F8F8F6] text-[#787872]'
                            }`}
                          >
                            {repositories.length}
                          </span>
                        )}
                        {isActive && (
                          <motion.span
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                            className="h-1.5 w-1.5 rounded-full bg-[#9ECA38] ring-2 ring-[#C8F169]/70"
                          />
                        )}
                      </span>
                    </div>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {/* Active Repository Context Card */}
        {selectedRepo && (
          <div className="px-3 pb-2.5">
            <Link
              to={`/repositories/${selectedRepo.id}/indexing`}
              onClick={() => setSidebarOpen(false)}
              className="group block rounded-md border border-[#E4E4DF] bg-[#F8F8F6] p-3 transition-all duration-150 hover:border-[#171717]/35 hover:bg-white"
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#787872]">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      selectedRepo.status === 'completed'
                        ? 'bg-[#8CB828] ring-2 ring-[#C8F169]/60'
                        : isIndexingActive
                        ? 'bg-[#8CB828] animate-ping'
                        : selectedRepo.status === 'failed'
                        ? 'bg-[#DC2626]'
                        : 'bg-[#A3A39C]'
                    }`}
                  />
                  {selectedRepo.status === 'completed' ? 'Active' : selectedRepo.status}
                </span>
                <ArrowUpRight className="h-3 w-3 text-[#A3A39C] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#171717]" />
              </div>
              <p className="truncate font-mono text-[11.5px] font-medium text-[#171717]">
                {selectedRepo.name}
              </p>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[#787872]">
                <span className="inline-flex items-center gap-1 truncate">
                  <GitBranch className="h-3 w-3 stroke-[1.5]" />
                  {selectedRepo.selected_branch}
                </span>
                <span>{selectedRepo.stats.indexed_files}f · {selectedRepo.stats.total_chunks}c</span>
              </div>
              {isIndexingActive && (
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#E4E4DF]">
                  <div
                    className="h-full bg-[#171717] transition-all duration-300"
                    style={{ width: `${selectedRepo.progress_percent}%` }}
                  />
                </div>
              )}
            </Link>
          </div>
        )}

        {/* User Card & Live System Status */}
        <div className="border-t border-[#E4E4DF] p-3 space-y-2">
          <div className="flex items-center justify-between px-1.5 font-mono text-[10px] text-[#787872]">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  apiState === 'ok'
                    ? 'bg-[#8CB828]'
                    : apiState === 'degraded'
                    ? 'bg-[#D97706]'
                    : apiState === 'offline'
                    ? 'bg-[#DC2626]'
                    : 'bg-[#CFCFC8] animate-pulse'
                }`}
              />
              {apiState === 'ok'
                ? 'Systems operational'
                : apiState === 'degraded'
                ? 'Service degraded'
                : apiState === 'offline'
                ? 'Backend unreachable'
                : 'Checking status…'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 rounded-md border border-[#E4E4DF] bg-[#F8F8F6] px-2.5 py-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#171717] font-mono text-[11px] font-medium text-white">
              {user?.full_name?.[0]?.toUpperCase() || 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-[#171717]">{user?.full_name}</p>
              <p className="truncate font-mono text-[10px] text-[#787872]">{user?.email}</p>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="rounded-md p-1.5 text-[#787872] hover:bg-white hover:text-[#171717] transition-colors"
            >
              <LogOut className="h-3.5 w-3.5 stroke-[1.5]" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 lg:pb-0">
        <header className="sticky top-0 z-20 flex h-14 lg:h-16 items-center justify-between gap-2 sm:gap-4 border-b border-[#E4E4DF] bg-[#F8F8F6]/95 px-3 sm:px-4 lg:px-8 backdrop-blur-sm">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="shrink-0 rounded-md p-2 text-[#52524E] hover:bg-[#EFEFEB] lg:hidden"
            >
              <Menu className="h-5 w-5 stroke-[1.5]" />
            </button>

            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
              <span className="hidden sm:inline font-mono text-[11px] uppercase tracking-wider text-[#787872]">
                repo /
              </span>
              <div className="relative min-w-0 flex-1 sm:flex-initial">
                <select
                  value={selectedRepoId || ''}
                  onChange={(e) => setSelectedRepoId(e.target.value || null)}
                  aria-label="Active repository"
                  className="w-full sm:w-auto appearance-none truncate rounded-md border border-[#E4E4DF] bg-white pl-2.5 pr-7 sm:pl-3 sm:pr-8 py-1.5 text-xs font-mono text-[#171717] transition-colors hover:border-[#171717]/40 focus:border-[#171717] focus:outline-none max-w-[200px] sm:max-w-[260px]"
                >
                  {repositories.length === 0 ? (
                    <option value="">No repositories</option>
                  ) : (
                    repositories.map((repo) => (
                      <option key={repo.id} value={repo.id}>
                        {repo.full_name}
                      </option>
                    ))
                  )}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787872]" />
              </div>
              {selectedRepo && (
                <div className="hidden md:block shrink-0">
                  <StatusBadge status={selectedRepo.status} />
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {selectedRepo && (
              <>
                <Link to={`/explorer/${selectedRepo.id}`} className="btn-secondary hidden sm:inline-flex text-xs py-1.5 px-3">
                  <FileCode2 className="h-3.5 w-3.5 stroke-[1.5]" />
                  Explorer
                </Link>
                <Link
                  to={`/assistant/${selectedRepo.id}`}
                  aria-label="Ask AI"
                  className="btn-primary text-xs py-1.5 px-2.5 sm:px-3"
                >
                  <MessageSquareCode className="h-3.5 w-3.5 stroke-[1.5]" />
                  <span className="hidden sm:inline">Ask AI</span>
                </Link>
              </>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-5 lg:px-8 lg:py-8 max-w-[1440px] w-full mx-auto min-w-0">
          <ErrorBoundary resetKey={location.pathname}>
            <AnimatePresence mode="wait">
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
              >
                <Outlet />
              </motion.div>
            </AnimatePresence>
          </ErrorBoundary>
        </main>
        <SiteFooter compact />
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#E4E4DF] bg-white/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5">
          {MOBILE_TABS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `relative flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium transition-colors ${
                  isActive ? 'text-[#171717]' : 'text-[#787872]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="mobile-active-rule"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute top-0 inset-x-5 h-[2.5px] rounded-b bg-[#C8F169]"
                    />
                  )}
                  <Icon className="h-4.5 w-4.5 stroke-[1.6]" />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
};

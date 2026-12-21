import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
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
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRepositories } from '../context/RepoContext';
import { StatusBadge } from './StatusBadge';
import { RepoPilotLogo } from './RepoPilotLogo';
import { SiteFooter } from './SiteFooter';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/repositories', label: 'Repositories', icon: FolderGit2 },
  { to: '/assistant', label: 'AI Assistant', icon: MessageSquareCode },
  { to: '/explorer', label: 'Code Explorer', icon: FileCode2 },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/compare', label: 'Compare', icon: GitCompare },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const BrandMark: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'sm' }) => (
  <RepoPilotLogo size={size} />
);

export const AppLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const { repositories, selectedRepoId, selectedRepo, setSelectedRepoId } = useRepositories();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-[#F8F8F6] text-[#171717]">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#171717]/20 backdrop-blur-[2px] lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 transform border-r border-[#E4E4DF] bg-white transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } flex flex-col`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#E4E4DF] px-5">
          <Link to="/dashboard" className="flex items-center gap-2.5">
            <BrandMark />
            <div className="leading-none">
              <span className="text-sm font-semibold tracking-tight text-[#171717]">RepoPilot</span>
              <span className="ml-1 font-mono text-[10px] uppercase tracking-wider text-[#787872]">AI</span>
            </div>
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            className="rounded-md p-1 text-[#787872] hover:bg-[#F1F1ED] lg:hidden"
          >
            <X className="h-4 w-4 stroke-[1.5]" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-0.5">
          <p className="px-3 pb-2 section-kicker">Workspace</p>
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `group flex items-center justify-between rounded-md px-3 py-2 text-[13px] font-medium transition-colors ${
                  isActive
                    ? 'bg-[#F1F1ED] text-[#171717]'
                    : 'text-[#666662] hover:bg-[#F8F8F6] hover:text-[#171717]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0 stroke-[1.5]" />
                    <span>{label}</span>
                  </span>
                  {isActive && <span className="h-1.5 w-1.5 rounded-full bg-[#C8F169] ring-1 ring-[#171717]/20" />}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-[#E4E4DF] p-3">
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
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-[#E4E4DF] bg-[#F8F8F6]/90 px-4 lg:px-8 backdrop-blur-sm">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded-md p-2 text-[#52524E] hover:bg-[#EFEFEB] lg:hidden"
            >
              <Menu className="h-4.5 w-4.5 stroke-[1.5]" />
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <span className="hidden sm:inline font-mono text-[11px] uppercase tracking-wider text-[#787872]">
                repo /
              </span>
              <div className="relative">
                <select
                  value={selectedRepoId || ''}
                  onChange={(e) => setSelectedRepoId(e.target.value || null)}
                  className="appearance-none rounded-md border border-[#E4E4DF] bg-white pl-3 pr-8 py-1.5 text-xs font-mono text-[#171717] focus:border-[#171717] focus:outline-none max-w-[260px]"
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
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787872]" />
              </div>
              {selectedRepo && (
                <div className="hidden md:block">
                  <StatusBadge status={selectedRepo.status} />
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {selectedRepo && (
              <>
                <Link to={`/explorer/${selectedRepo.id}`} className="btn-secondary hidden sm:inline-flex text-xs py-1.5 px-3">
                  <FileCode2 className="h-3.5 w-3.5 stroke-[1.5]" />
                  Explorer
                </Link>
                <Link to={`/assistant/${selectedRepo.id}`} className="btn-primary text-xs py-1.5 px-3">
                  <MessageSquareCode className="h-3.5 w-3.5 stroke-[1.5]" />
                  Ask AI
                </Link>
              </>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 lg:px-8 lg:py-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
        <SiteFooter compact />
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  User,
  Github,
  Shield,
  AlertCircle,
  Loader2,
  Activity,
} from 'lucide-react';
import { authApi, extractErrorMessage, githubApi, healthApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { GitHubStatus, HealthStatus } from '../types';

export const SettingsPage: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const [searchParams] = useSearchParams();

  const [fullName, setFullName] = useState(user?.full_name || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPass, setSavingPass] = useState(false);
  const [ghStatus, setGhStatus] = useState<GitHubStatus | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(
    searchParams.get('github_connected')
      ? `GitHub account connected (${searchParams.get('github_user') || 'OAuth'}).`
      : null
  );
  const [error, setError] = useState<string | null>(searchParams.get('github_error'));

  useEffect(() => {
    setFullName(user?.full_name || '');
    githubApi.status().then(setGhStatus).catch(() => {});
    healthApi.check().then(setHealth).catch(() => {});
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingProfile(true);
    try {
      await authApi.updateMe(fullName);
      await refreshUser();
      setNotice('Profile updated successfully.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingPass(true);
    try {
      await authApi.changePassword({ current_password: currentPassword, new_password: newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setNotice('Password changed successfully.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingPass(false);
    }
  };

  const handleConnectGitHub = async () => {
    setError(null);
    try {
      const { authorization_url } = await githubApi.startOAuth();
      window.location.href = authorization_url;
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleDisconnectGitHub = async () => {
    setError(null);
    try {
      await githubApi.disconnect();
      const st = await githubApi.status();
      setGhStatus(st);
      await refreshUser();
      setNotice('GitHub OAuth token revoked and removed.');
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="border-b border-[#E4E4DF] pb-6">
        <p className="section-kicker mb-2">Configuration</p>
        <h1 className="text-3xl sm:text-4xl font-medium tracking-[-0.035em] text-[#171717]">
          Settings
        </h1>
      </div>

      {notice && (
        <div className="rounded-md border border-[#C8F169] bg-[#F2FAD8] p-3 text-xs text-[#2F3F07] flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#6E9416]" />
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 stroke-[1.5]" />
          {error}
        </div>
      )}

      {/* Profile */}
      <form onSubmit={handleSaveProfile} className="mono-panel p-6 space-y-4">
        <h2 className="text-sm font-semibold text-[#171717] flex items-center gap-2">
          <User className="h-4 w-4 stroke-[1.5] text-[#52524E]" /> Profile
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#52524E] mb-1.5">Full Name</label>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} required className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#52524E] mb-1.5">
              Email <span className="font-mono text-[10px] text-[#787872]">({user?.role})</span>
            </label>
            <input value={user?.email || ''} disabled className="input-field bg-[#F8F8F6] text-[#787872] cursor-not-allowed" />
          </div>
        </div>
        <button type="submit" disabled={savingProfile} className="btn-primary text-xs py-2">
          {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Save Profile
        </button>
      </form>

      {/* GitHub OAuth */}
      <div className="mono-panel p-6 space-y-3">
        <h2 className="text-sm font-semibold text-[#171717] flex items-center gap-2">
          <Github className="h-4 w-4 stroke-[1.5] text-[#52524E]" /> GitHub OAuth
        </h2>
        <p className="text-xs text-[#787872] leading-relaxed">
          OAuth tokens are encrypted with Fernet on the backend and never exposed to the browser. Unlocks private repositories and 5,000 req/hr rate limits.
        </p>
        {ghStatus?.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="badge font-mono border-[#C8F169] bg-[#F2FAD8] text-[#2F3F07]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#6E9416]" />
              Connected as @{ghStatus.github_username}
            </span>
            <button onClick={handleDisconnectGitHub} className="btn-secondary text-xs py-1.5 text-[#991B1B] hover:border-[#FECACA]">
              Disconnect
            </button>
          </div>
        ) : (
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button onClick={handleConnectGitHub} className="btn-secondary text-xs py-2">
              <Github className="h-3.5 w-3.5 stroke-[1.5]" /> Authorize GitHub OAuth
            </button>
            {ghStatus && !ghStatus.oauth_configured && (
              <span className="font-mono text-[11px] text-[#787872]">
                Requires GITHUB_CLIENT_ID &amp; GITHUB_CLIENT_SECRET
              </span>
            )}
          </div>
        )}
      </div>

      {/* Password */}
      <form onSubmit={handleChangePassword} className="mono-panel p-6 space-y-4">
        <h2 className="text-sm font-semibold text-[#171717] flex items-center gap-2">
          <Shield className="h-4 w-4 stroke-[1.5] text-[#52524E]" /> Security
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#52524E] mb-1.5">Current Password</label>
            <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#52524E] mb-1.5">New Password (min 8 chars)</label>
            <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="input-field" />
          </div>
        </div>
        <button type="submit" disabled={savingPass} className="btn-secondary text-xs py-2">
          {savingPass && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Update Password
        </button>
      </form>

      {/* Diagnostics */}
      {health && (
        <div className="mono-panel p-6 space-y-3">
          <h2 className="text-sm font-semibold text-[#171717] flex items-center gap-2">
            <Activity className="h-4 w-4 stroke-[1.5] text-[#52524E]" /> Backend Diagnostics
          </h2>
          <pre className="rounded-md bg-[#F8F8F6] border border-[#E4E4DF] p-3.5 sm:p-4 font-mono text-[11px] leading-relaxed text-[#262624] overflow-x-auto max-w-full">
            {JSON.stringify(health, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
};

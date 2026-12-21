import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, AlertCircle, ShieldCheck, FileCode2, Search, ArrowRight, Github } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage, githubApi } from '../services/api';
import { BrandMark } from '../components/AppLayout';
import { MonoBlockTrail } from '../components/MonoBlockTrail';
import { SiteFooter } from '../components/SiteFooter';

interface AuthPageProps {
  mode: 'login' | 'register';
}

export const AuthPage: React.FC<AuthPageProps> = ({ mode }) => {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [githubLoading, setGithubLoading] = useState(false);
  const [error, setError] = useState<string | null>(searchParams.get('github_error'));

  const handleGitHubSignIn = async () => {
    setError(null);
    setGithubLoading(true);
    try {
      const { authorization_url } = await githubApi.startLogin();
      window.location.href = authorization_url;
    } catch (err) {
      setError(extractErrorMessage(err));
      setGithubLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register(fullName, email, password);
      } else {
        await login(email, password);
      }
      navigate('/dashboard');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[#F8F8F6]">
      {/* Left editorial panel */}
      <div className="hidden lg:flex flex-col justify-between p-12 border-r border-[#E4E4DF] bg-[#F8F8F6] bg-hairline-grid relative overflow-hidden">
        <MonoBlockTrail cellSize={48} className="z-0" />

        <Link to="/" className="flex items-center gap-2.5 relative z-10 w-fit">
          <BrandMark size="md" />
          <span className="text-sm font-semibold tracking-tight text-[#171717]">
            RepoPilot <span className="font-mono text-[11px] font-normal text-[#787872]">AI</span>
          </span>
        </Link>

        <div className="max-w-md space-y-8 relative z-10 pointer-events-none mix-blend-difference text-white">
          <h1 className="text-4xl font-medium tracking-[-0.04em] leading-[1.08]">
            Navigate Code.
            <br />
            <span className="opacity-65">Understand Everything.</span>
          </h1>
          <div className="space-y-4 border-t border-white/20 pt-6">
            {[
              { icon: FileCode2, text: 'Tree-sitter AST parsing across 9 languages' },
              { icon: Search, text: 'Hybrid dense + BM25 RRF retrieval with reranking' },
              { icon: ShieldCheck, text: 'JWT auth, RBAC & Fernet-encrypted OAuth tokens' },
            ].map(({ icon: Icon, text }) => (
              <div key={text} className="flex items-center gap-3 text-xs opacity-90">
                <Icon className="h-4 w-4 stroke-[1.5]" />
                <span>{text}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="font-mono text-[11px] text-white/60 relative z-10 pointer-events-none mix-blend-difference">
          Move cursor or click · Minimal Mono
        </p>
      </div>

      {/* Right form */}
      <div className="flex flex-col justify-between bg-white">
        <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
          <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden flex items-center gap-2.5">
            <BrandMark />
            <span className="text-sm font-semibold text-[#171717]">RepoPilot AI</span>
          </div>

          <div className="mb-7">
            <p className="section-kicker mb-2">
              {mode === 'login' ? 'Authentication' : 'New Account'}
            </p>
            <h2 className="text-2xl font-medium tracking-[-0.03em] text-[#171717]">
              {mode === 'login' ? 'Sign in to workspace' : 'Create your workspace'}
            </h2>
          </div>

          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 stroke-[1.5]" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            disabled={githubLoading || submitting}
            onClick={handleGitHubSignIn}
            className="btn-secondary w-full py-2.5 text-xs font-medium"
          >
            {githubLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Github className="h-4 w-4 stroke-[1.6]" />
            )}
            Continue with GitHub
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#E4E4DF]" />
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#A3A39C]">or</span>
            <div className="h-px flex-1 bg-[#E4E4DF]" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#52524E]">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="input-field"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#52524E]">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="input-field"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#52524E]">Password</label>
              <input
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter password'}
                className="input-field"
              />
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5 mt-2">
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  {mode === 'login' ? 'Sign In' : 'Create Account'}
                  <ArrowRight className="h-4 w-4 stroke-[1.5]" />
                </>
              )}
            </button>
          </form>

          <p className="mt-7 text-center text-xs text-[#787872]">
            {mode === 'login' ? (
              <>
                No account yet?{' '}
                <Link to="/register" className="font-medium text-[#171717] underline decoration-[#C8F169] decoration-2 underline-offset-4">
                  Create one
                </Link>
              </>
            ) : (
              <>
                Already registered?{' '}
                <Link to="/login" className="font-medium text-[#171717] underline decoration-[#C8F169] decoration-2 underline-offset-4">
                  Sign in
                </Link>
              </>
            )}
          </p>
          </div>
        </div>
        <SiteFooter compact />
      </div>
    </div>
  );
};

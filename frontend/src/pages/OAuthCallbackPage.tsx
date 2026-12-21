import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage } from '../services/api';

export const OAuthCallbackPage: React.FC = () => {
  const { completeOAuthLogin } = useAuth();
  const navigate = useNavigate();
  const handled = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;

    const rawHash = window.location.hash.replace(/^#/, '');
    const hashParams = new URLSearchParams(rawHash);
    const token = hashParams.get('token');

    // Immediately strip token fragment from browser URL bar and history
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }

    if (!token) {
      setError('Missing authentication token from GitHub callback.');
      return;
    }

    completeOAuthLogin(token)
      .then(() => {
        navigate('/dashboard', { replace: true });
      })
      .catch((err) => {
        setError(extractErrorMessage(err));
      });
  }, [completeOAuthLogin, navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8F8F6] p-6">
      <div className="mono-panel max-w-sm w-full p-8 text-center space-y-4">
        {error ? (
          <>
            <AlertCircle className="h-6 w-6 text-[#B91C1C] mx-auto stroke-[1.5]" />
            <h1 className="text-sm font-semibold text-[#171717]">GitHub sign-in failed</h1>
            <p className="text-xs text-[#787872]">{error}</p>
            <button onClick={() => navigate('/login', { replace: true })} className="btn-primary text-xs w-full">
              Back to Sign In
            </button>
          </>
        ) : (
          <>
            <Loader2 className="h-5 w-5 animate-spin text-[#171717] mx-auto" />
            <p className="font-mono text-xs text-[#52524E]">Completing GitHub sign-in…</p>
          </>
        )}
      </div>
    </div>
  );
};

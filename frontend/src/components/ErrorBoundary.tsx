import React from 'react';
import { AlertCircle, RefreshCw, Home } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode; resetKey?: string }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected rendering error occurred.' };
  }

  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mono-panel max-w-lg mx-auto my-12 p-8 text-center space-y-4">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]">
            <AlertCircle className="h-5 w-5 stroke-[1.5]" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#171717]">View failed to render</h2>
            <p className="mt-1 font-mono text-xs text-[#787872]">{this.state.message}</p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="btn-primary text-xs py-2"
            >
              <RefreshCw className="h-3.5 w-3.5 stroke-[1.5]" />
              Retry View
            </button>
            <a href="/dashboard" className="btn-secondary text-xs py-2">
              <Home className="h-3.5 w-3.5 stroke-[1.5]" />
              Overview
            </a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

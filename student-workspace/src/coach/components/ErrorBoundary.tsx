import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Application ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen fc-canvas-bg flex items-center justify-center p-6">
          <div className="fc-card max-w-md w-full p-6 text-center space-y-4">
            <div className="mx-auto w-11 h-11 rounded-xl flex items-center justify-center bg-[var(--fc-red-soft)] text-[var(--fc-red)]">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h1 className="fc-display text-2xl font-semibold">Something interrupted your session</h1>
            <p className="text-sm text-[var(--fc-text-secondary)] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="fc-btn-primary px-5 py-2.5 inline-flex items-center gap-2 text-sm"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Study Coach
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Fire Counsel Social — error boundary. A render crash inside the Social tab
// must never unmount the whole workspace to a blank screen (this is exactly
// how the thin-vs-rich bootstrap shape bug presented to students). Show a
// recoverable message instead.
import React from 'react';

export class SocialErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[Fire Counsel Social] render crashed', error, info);
  }

  private retry = () => {
    this.setState({ error: null });
    window.location.reload();
  };

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/[0.06] p-6 text-center space-y-3" role="alert">
          <h2 className="font-display text-lg font-semibold">Fire Counsel Social hit a problem</h2>
          <p className="text-sm text-neutral-500 max-w-md mx-auto">{this.state.error.message || 'Something unexpected happened while drawing the community feed.'}</p>
          <button type="button" onClick={this.retry} className="rounded-full bg-[#FF8C1A] text-[#171721] px-4 min-h-[40px] text-sm font-bold">
            Reload Fire Counsel Social
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

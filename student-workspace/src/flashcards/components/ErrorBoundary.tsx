import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: "",
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "Something went wrong while rendering the app.",
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Fire Counsel ErrorBoundary caught:", error, info);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#070708] text-[#F4F4F5] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#121215] border border-white/[0.14] rounded-2xl p-6 text-center">
            <h1 className="text-[18px] font-bold text-[#FFE6C4]">
              Fire Counsel paused unexpectedly
            </h1>
            <p className="mt-2 text-[13px] text-[#A1A1AA] break-words">
              Your local decks are safely saved. Reload to continue studying.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 fc-primary-btn h-10 px-5 text-[13.5px] cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

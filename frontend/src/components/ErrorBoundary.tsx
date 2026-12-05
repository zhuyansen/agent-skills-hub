import { Component, type ErrorInfo, type ReactNode } from "react";
import { trackEvent } from "../lib/analytics";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

/** A lazy chunk from an older deploy that no longer exists (wording differs per browser). */
const STALE_CHUNK =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

interface State {
  hasError: boolean;
  error: Error | null;
}

const ERROR_FIELD_CHARS = 180;

/** The innermost component of a React component stack ("    at Name (file:line)"), or "". */
function firstComponent(stack: string | null | undefined): string {
  const match = /^\s*at (\S+)/m.exec(stack ?? "");
  return match ? match[1].slice(0, ERROR_FIELD_CHARS) : "";
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ErrorBoundary caught:", error, info.componentStack);
    // Until 2026-12-05 this screen reported nothing: about 45 people clicked "Try Again" on it
    // in 14 days and the only trace was that click. The event says what broke and where.
    trackEvent("app_error", {
      message: `${error.name}: ${error.message}`.slice(0, ERROR_FIELD_CHARS),
      component: firstComponent(info.componentStack),
      path: window.location.pathname,
      stale_chunk: STALE_CHUNK.test(error.message),
    });
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      // React.lazy keeps the rejected import, so re-rendering cannot recover a missing chunk;
      // only a reload, which fetches the new index.html, can.
      const staleChunk = STALE_CHUNK.test(this.state.error?.message ?? "");
      return (
        <div className="min-h-[200px] flex items-center justify-center">
          <div className="text-center p-8 bg-white dark:bg-gray-900 rounded-xl border border-red-200 dark:border-red-900/60 max-w-md">
            <div className="text-red-500 text-3xl mb-3">!</div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Something went wrong</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
              {staleChunk
                ? "The site was updated since this page was opened. Reload to get the new version."
                : this.state.error?.message || "An unexpected error occurred."}
            </p>
            <button
              onClick={() =>
                staleChunk ? window.location.reload() : this.setState({ hasError: false, error: null })
              }
              className="px-4 py-2 bg-blue-500 text-white text-sm rounded-lg hover:bg-blue-600 transition-colors cursor-pointer"
            >
              {staleChunk ? "Reload" : "Try Again"}
            </button>
            {/* A way out when retrying cannot help: the guides are static pages and need none of this app. */}
            <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">
              <a href="/best/" className="text-blue-600 dark:text-blue-400 hover:underline">
                Browse the tested guides
              </a>
              {" · "}
              <a href="/" className="text-blue-600 dark:text-blue-400 hover:underline">
                Home
              </a>
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/** Lightweight fallback for section-level errors (e.g., Trending, TopRated) */
export function SectionErrorFallback({ name }: { name: string }) {
  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-6 text-center">
      <p className="text-sm text-gray-400 dark:text-gray-500">Failed to load {name}. Please refresh the page.</p>
    </div>
  );
}

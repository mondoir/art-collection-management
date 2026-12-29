import { say } from "@/lib/i18n/phrase";
import {
  Component,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from 'react';

export interface ErrorFallbackProps {
  error: Error;
  resetError: () => void;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  FallbackComponent?: ComponentType<ErrorFallbackProps>;
  /** Changing this clears a caught error. Pass the route to recover on navigation. */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }
  if (typeof value === 'string') {
    return new Error(value);
  }
  try {
    return new Error(JSON.stringify(value));
  } catch {
    return new Error(String(value));
  }
}

import { useAppRuntime } from '@/lib/settings-context';

function DefaultFallback({ error, resetError }: ErrorFallbackProps) {
  const { t } = useAppRuntime();
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background p-6">
      <div className="max-w-lg w-full border border-border bg-card p-8 text-center space-y-5 shadow-sm">
        <div className="inline-flex items-center gap-3 justify-center">
          <svg viewBox="0 0 32 32" className="h-9 w-9 shrink-0" fill="none" aria-hidden="true">
            <rect width="32" height="32" rx="5" fill="#141D2F" />
            <rect x="2" y="2" width="28" height="28" rx="3.5" stroke="#6B768B" strokeOpacity="0.7" strokeWidth="1" />
            <path d="M8.5 23V9.5L16 18L23.5 9.5V23" stroke="#D99B4E" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="16" cy="25.2" r="1.35" fill="#D99B4E" />
          </svg>
          <div className="text-start leading-none">
            <div className="font-display text-xl text-foreground">Mondoir</div>
            <div className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.18em] text-muted-foreground">{say("Collection Manager")}</div>
          </div>
        </div>
        <div className="border-t border-border pt-5 space-y-2">
          <h1 className="font-display text-2xl text-foreground">
            {t("unexpectedErrorTitle")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("unexpectedErrorBody")}
          </p>
        </div>
        {import.meta.env.DEV ? (
          <pre className="overflow-x-auto rounded bg-muted p-3 text-start text-xs text-foreground" dir="ltr">
            {error.message || String(error)}
          </pre>
        ) : null}
        <button
          type="button"
          onClick={resetError}
          className="rounded bg-primary px-5 py-2.5 text-sm text-primary-foreground hover:opacity-90"
        >
          {t("reloadPage")}
        </button>
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: toError(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(
      'ErrorBoundary caught an error:',
      toError(error),
      info.componentStack,
    );
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.error !== null &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.resetError();
    }
  }

  resetError = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }
    const Fallback = this.props.FallbackComponent ?? DefaultFallback;
    return <Fallback error={error} resetError={this.resetError} />;
  }
}

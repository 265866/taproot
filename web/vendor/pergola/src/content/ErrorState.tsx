import { Component, type ErrorInfo, type ReactElement, type ReactNode } from "react";
import { Button } from "../controls/Button";
import { IconCircleAlert } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";

export interface ErrorStateProps {
  /** What could not be done: "Could not load the queue". Defaults to the "loadFailed" label. */
  title?: string | undefined;
  /** The full message, wrapped and never cut. */
  error?: string | undefined;
  /** Writes the message in the code font. */
  mono?: boolean | undefined;
  /** Shows Retry. Leave it out when trying again cannot help, such as for a page not found. */
  onRetry?: (() => void) | undefined;
  retrying?: boolean | undefined;
  /** What happens without the reader, such as "Trying again every 3 s". */
  note?: ReactNode | undefined;
  /** "line" fits above old data or in a table. "page" is for a whole page. Defaults to "panel". */
  look?: "line" | "panel" | "page" | undefined;
  /** Another way on, such as a link back. */
  action?: ReactNode | undefined;
}

/** Something failed, in place of the content or above it. Always an alert. */
export function ErrorState({
  title,
  error,
  mono = false,
  onRetry,
  retrying = false,
  note,
  look = "panel",
  action,
}: ErrorStateProps): ReactElement {
  const text = useText();
  const labels = useLabels();
  const heading = title === undefined ? labels.loadFailed : text(title);
  return (
    <div className="pg-error" data-look={look}>
      <span className="pg-error-icon">
        <IconCircleAlert size={look === "line" ? 14 : look === "page" ? 24 : 18} />
      </span>
      <div className="pg-error-content">
        <div className="pg-error-main">
          {/* Without the note and the buttons, so a countdown in one is not read out as it runs. */}
          <div className="pg-error-text" role="alert">
            {look === "page" ? (
              <h1 className="pg-error-title" tabIndex={-1}>
                {heading}
              </h1>
            ) : (
              <p className="pg-error-title">{heading}</p>
            )}
            {error?.trim() ? (
              <p className="pg-error-message" data-mono={mono || undefined}>
                {text(error)}
              </p>
            ) : null}
          </div>
          {note ? <div className="pg-error-note">{text(note)}</div> : null}
        </div>
        {onRetry || action ? (
          <div className="pg-error-action">
            {onRetry ? (
              <Button size="sm" busy={retrying} onClick={onRetry}>
                {labels.retry}
              </Button>
            ) : null}
            {action}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface ErrorBoundaryProps {
  /** Tries again when this changes, such as the current path. */
  resetKey?: string | undefined;
  /** Replaces the page-sized `ErrorState`. */
  fallback?: ((error: Error, reset: () => void) => ReactNode) | undefined;
  onError?: ((error: Error, info: ErrorInfo) => void) | undefined;
  children?: ReactNode | undefined;
}

interface BoundaryState {
  error: Error | null;
  key: string | undefined;
}

/** Keeps a crash in one part of the page from emptying the rest. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, BoundaryState> {
  override state: BoundaryState = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(
    { resetKey }: ErrorBoundaryProps,
    { key }: BoundaryState,
  ): BoundaryState | null {
    return resetKey === key ? null : { error: null, key: resetKey };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.props.onError?.(error instanceof Error ? error : new Error(String(error)), info);
  }

  reset = (): void => this.setState({ error: null });

  override render(): ReactNode {
    const { children, fallback } = this.props;
    const { error } = this.state;
    if (error === null) return children;
    return fallback ? fallback(error, this.reset) : <Crash error={error} onRetry={this.reset} />;
  }
}

function Crash({ error, onRetry }: { error: Error; onRetry: () => void }): ReactElement {
  const { crashed } = useLabels();
  return <ErrorState look="page" title={crashed} error={error.message} mono onRetry={onRetry} />;
}
